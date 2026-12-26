'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { EndpointConfig } from '@/components/EndpointConfig';
import { FileUploader } from '@/components/FileUploader';
import { Header } from '@/components/Header';
import { PipelineStepper } from '@/components/PipelineStepper';
import { ResultsView } from '@/components/ResultsView';
import {
  ApiClientError,
  analyzeDocument,
  checkHealth,
  requestPresign,
  uploadFileToS3,
} from '@/lib/api';
import {
  loadEndpointSettings,
  resetEndpointSettings,
  saveEndpointSettings,
} from '@/lib/config';
import {
  isAllowedMimeType,
  type AllowedMimeType,
  type AnalyzeResponse,
  type EndpointSettings,
  type HealthState,
  type PipelineState,
  type PipelineStepId,
} from '@/types';

function createIdlePipelineState(): PipelineState {
  return {
    running: false,
    currentStep: null,
    steps: {
      presign: { status: 'idle' },
      upload: { status: 'idle' },
      textract: { status: 'idle' },
      bedrock: { status: 'idle' },
    },
    errorMessage: null,
    errorRequestId: undefined,
  };
}

function resolveFileContentType(file: File): AllowedMimeType | null {
  if (isAllowedMimeType(file.type)) {
    return file.type;
  }

  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.pdf')) {
    return 'application/pdf';
  }
  if (lowerName.endsWith('.png')) {
    return 'image/png';
  }
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) {
    return 'image/jpeg';
  }

  return null;
}

const READY_ARTIFACTS = [
  {
    index: '01',
    title: 'Topic weightage',
    description: 'Ranked syllabus topics with relative exam weight and study summary',
  },
  {
    index: '02',
    title: 'Key concepts',
    description: 'Core definitions, principles, and recurring themes tested across sections',
  },
  {
    index: '03',
    title: 'Predicted questions',
    description: 'Likely exam questions synthesized from the extracted paper structure',
  },
  {
    index: '04',
    title: 'Pipeline telemetry & OCR text',
    description: 'Stage latencies, Bedrock token counts, S3 archive keys, and raw OCR text',
  },
] as const;

const SERVERLESS_STAGES = [
  {
    step: '01',
    title: 'Direct S3 upload',
    detail: 'Presigned PUT to private bucket',
  },
  {
    step: '02',
    title: 'Amazon Textract OCR',
    detail: 'Sync image or async multi-page PDF',
  },
  {
    step: '03',
    title: 'Amazon Bedrock Nova Lite',
    detail: 'Structured tool calling via Converse API',
  },
] as const;

export default function HomePage() {
  const [settings, setSettings] = useState<EndpointSettings>({
    lambdaUrl: '',
    demoKey: '',
    source: 'unset',
  });
  const [configOpen, setConfigOpen] = useState(false);
  const [health, setHealth] = useState<HealthState>({ status: 'unconfigured' });

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [customPrompt, setCustomPrompt] = useState('');
  const [pipeline, setPipeline] = useState<PipelineState>(createIdlePipelineState);
  const [activeS3Key, setActiveS3Key] = useState<string | undefined>(undefined);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);

  const healthAbortRef = useRef<AbortController | null>(null);
  const pipelineAbortRef = useRef<AbortController | null>(null);

  const runHealthCheck = useCallback(async (url: string) => {
    healthAbortRef.current?.abort();
    const trimmed = url.trim();

    if (!trimmed) {
      healthAbortRef.current = null;
      setHealth({ status: 'unconfigured' });
      return;
    }

    const controller = new AbortController();
    healthAbortRef.current = controller;
    setHealth({ status: 'checking' });

    try {
      const data = await checkHealth(trimmed, controller.signal);
      if (!controller.signal.aborted) {
        setHealth({ status: 'connected', data });
      }
    } catch (err) {
      if (controller.signal.aborted) {
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Unable to reach health endpoint';
      setHealth({ status: 'error', message });
    }
  }, []);

  useEffect(() => {
    const loaded = loadEndpointSettings();
    setSettings(loaded);

    if (!loaded.lambdaUrl) {
      setConfigOpen(true);
      setHealth({ status: 'unconfigured' });
    } else {
      setConfigOpen(false);
      void runHealthCheck(loaded.lambdaUrl);
    }

    return () => {
      healthAbortRef.current?.abort();
      pipelineAbortRef.current?.abort();
    };
  }, [runHealthCheck]);

  const handleSaveSettings = useCallback(
    (lambdaUrl: string, demoKey: string) => {
      const next = saveEndpointSettings(lambdaUrl, demoKey);
      setSettings(next);
      void runHealthCheck(next.lambdaUrl);
    },
    [runHealthCheck],
  );

  const handleResetSettings = useCallback(() => {
    const next = resetEndpointSettings();
    setSettings(next);
    void runHealthCheck(next.lambdaUrl);
  }, [runHealthCheck]);

  const handleRecheckHealth = useCallback(() => {
    void runHealthCheck(settings.lambdaUrl);
  }, [runHealthCheck, settings.lambdaUrl]);

  const handleFileSelect = useCallback((file: File | null) => {
    setSelectedFile(file);
    setPipeline((prev) => {
      if (prev.running) {
        return prev;
      }
      return prev.errorMessage ? createIdlePipelineState() : prev;
    });
  }, []);

  const handleClear = useCallback(() => {
    if (pipeline.running) {
      return;
    }
    setSelectedFile(null);
    setCustomPrompt('');
    setActiveS3Key(undefined);
    setResult(null);
    setPipeline(createIdlePipelineState());
  }, [pipeline.running]);

  const handleResetAnalysis = useCallback(() => {
    if (pipeline.running) {
      return;
    }
    setResult(null);
    setSelectedFile(null);
    setActiveS3Key(undefined);
    setPipeline(createIdlePipelineState());
  }, [pipeline.running]);

  const handleSubmit = useCallback(async () => {
    if (!selectedFile || pipeline.running) {
      return;
    }

    const baseUrl = settings.lambdaUrl.trim();
    if (!baseUrl) {
      setConfigOpen(true);
      setPipeline({
        ...createIdlePipelineState(),
        errorMessage: 'Configure a Lambda Function URL before analyzing a paper',
      });
      return;
    }

    const contentType = resolveFileContentType(selectedFile);
    if (!contentType) {
      setPipeline({
        ...createIdlePipelineState(),
        errorMessage: 'Unsupported file format. Upload a PDF, PNG, or JPEG file',
      });
      return;
    }

    pipelineAbortRef.current?.abort();
    const controller = new AbortController();
    pipelineAbortRef.current = controller;

    setResult(null);
    setActiveS3Key(undefined);

    let activeStep: PipelineStepId = 'presign';
    let textractDetailTimer: ReturnType<typeof setTimeout> | null = null;
    let bedrockProgressTimer: ReturnType<typeof setTimeout> | null = null;

    setPipeline({
      running: true,
      currentStep: 'presign',
      steps: {
        presign: { status: 'active' },
        upload: { status: 'idle' },
        textract: { status: 'idle' },
        bedrock: { status: 'idle' },
      },
      errorMessage: null,
      errorRequestId: undefined,
    });

    try {
      // Step 1: Request presigned S3 PUT URL from Lambda
      const presignStart = performance.now();
      const presignRes = await requestPresign(
        baseUrl,
        {
          fileName: selectedFile.name,
          contentType,
          fileSize: selectedFile.size,
        },
        settings.demoKey,
        controller.signal,
      );
      const presignMs = Math.round(performance.now() - presignStart);

      if (controller.signal.aborted) {
        return;
      }

      setActiveS3Key(presignRes.s3Key);
      activeStep = 'upload';
      setPipeline((prev) => ({
        ...prev,
        currentStep: 'upload',
        steps: {
          ...prev.steps,
          presign: { status: 'done', durationMs: presignMs },
          upload: { status: 'active' },
        },
      }));

      // Step 2: Upload exam paper directly to Amazon S3
      const uploadStart = performance.now();
      await uploadFileToS3(presignRes.uploadUrl, selectedFile, controller.signal);
      const uploadMs = Math.round(performance.now() - uploadStart);

      if (controller.signal.aborted) {
        return;
      }

      // Steps 3 & 4: Textract OCR + Bedrock Converse analysis via Lambda /analyze
      activeStep = 'textract';
      setPipeline((prev) => ({
        ...prev,
        currentStep: 'textract',
        steps: {
          ...prev.steps,
          upload: { status: 'done', durationMs: uploadMs },
          textract: { status: 'active' },
        },
      }));

      textractDetailTimer = setTimeout(() => {
        setPipeline((prev) => {
          if (!prev.running || prev.steps.textract.status !== 'active') {
            return prev;
          }
          return {
            ...prev,
            steps: {
              ...prev.steps,
              textract: {
                ...prev.steps.textract,
                detail: 'Processing via S3Object',
              },
            },
          };
        });
      }, 2500);

      bedrockProgressTimer = setTimeout(() => {
        setPipeline((prev) => {
          if (!prev.running || prev.steps.bedrock.status !== 'idle') {
            return prev;
          }
          return {
            ...prev,
            currentStep: 'bedrock',
            steps: {
              ...prev.steps,
              bedrock: {
                status: 'active',
                detail: 'Analyzing extracted text',
              },
            },
          };
        });
      }, 5000);

      const trimmedPrompt = customPrompt.trim();
      const response = await analyzeDocument(
        baseUrl,
        {
          s3Key: presignRes.s3Key,
          customPrompt: trimmedPrompt ? trimmedPrompt : undefined,
        },
        settings.demoKey,
        controller.signal,
      );

      if (textractDetailTimer) {
        clearTimeout(textractDetailTimer);
        textractDetailTimer = null;
      }
      if (bedrockProgressTimer) {
        clearTimeout(bedrockProgressTimer);
        bedrockProgressTimer = null;
      }

      if (controller.signal.aborted) {
        return;
      }

      const pageSuffix = response.telemetry.pageCount === 1 ? 'page' : 'pages';
      const tokenTotal =
        response.telemetry.inputTokens + response.telemetry.outputTokens;

      setPipeline((prev) => ({
        running: false,
        currentStep: null,
        steps: {
          ...prev.steps,
          textract: {
            status: 'done',
            durationMs: response.telemetry.textractMs,
            detail: `${response.telemetry.textractMode} · ${response.telemetry.pageCount} ${pageSuffix}`,
          },
          bedrock: {
            status: 'done',
            durationMs: response.telemetry.bedrockMs,
            detail: `${tokenTotal.toLocaleString()} tokens`,
          },
        },
        errorMessage: null,
        errorRequestId: undefined,
      }));
      setResult(response);
    } catch (err) {
      if (textractDetailTimer) {
        clearTimeout(textractDetailTimer);
      }
      if (bedrockProgressTimer) {
        clearTimeout(bedrockProgressTimer);
      }

      if (controller.signal.aborted) {
        return;
      }

      const failedStep: PipelineStepId =
        err instanceof ApiClientError && err.stage === 'presign'
          ? 'presign'
          : err instanceof ApiClientError && err.stage === 'upload'
            ? 'upload'
            : activeStep;

      const errorMessage =
        err instanceof Error ? err.message : 'Analysis request failed';
      const errorRequestId =
        err instanceof ApiClientError ? err.requestId : undefined;

      setPipeline((prev) => ({
        running: false,
        currentStep: failedStep,
        steps: {
          ...prev.steps,
          [failedStep]: {
            ...prev.steps[failedStep],
            status: 'error',
          },
          ...(failedStep === 'textract' && prev.steps.bedrock.status === 'active'
            ? { bedrock: { status: 'idle' } }
            : {}),
        },
        errorMessage,
        errorRequestId,
      }));
    } finally {
      if (textractDetailTimer) {
        clearTimeout(textractDetailTimer);
      }
      if (bedrockProgressTimer) {
        clearTimeout(bedrockProgressTimer);
      }
    }
  }, [customPrompt, pipeline.running, selectedFile, settings.demoKey, settings.lambdaUrl]);

  const activeRegion =
    result?.telemetry.region ??
    (health.status === 'connected' ? health.data.region : undefined);

  const canSubmit = Boolean(
    selectedFile && settings.lambdaUrl.trim() && !pipeline.running,
  );

  return (
    <div className="min-h-screen bg-[#fafafa] flex flex-col">
      <Header
        health={health}
        lambdaUrl={settings.lambdaUrl}
        configOpen={configOpen}
        onToggleConfig={() => setConfigOpen((prev) => !prev)}
        onRecheckHealth={handleRecheckHealth}
      />

      <EndpointConfig
        open={configOpen}
        lambdaUrl={settings.lambdaUrl}
        demoKey={settings.demoKey}
        source={settings.source}
        health={health}
        onSave={handleSaveSettings}
        onReset={handleResetSettings}
        onTestConnection={handleRecheckHealth}
      />

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-6 lg:px-8 py-6">
        <div className="mb-6">
          <h1 className="text-[20px] leading-[1.3] font-medium text-[#171717]">
            Past question analyzer
          </h1>
          <p className="mt-1 text-sm text-[#525252]">
            Upload a CUET exam paper to extract text with Amazon Textract and surface topic weights, key concepts, and likely questions with Amazon Bedrock
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left column: Uploader + Pipeline Stepper */}
          <div className="lg:col-span-5 space-y-6">
            <FileUploader
              selectedFile={selectedFile}
              customPrompt={customPrompt}
              disabled={pipeline.running}
              canSubmit={canSubmit}
              onFileSelect={handleFileSelect}
              onCustomPromptChange={setCustomPrompt}
              onSubmit={() => void handleSubmit()}
              onClear={handleClear}
            />

            <PipelineStepper
              state={pipeline}
              s3Key={activeS3Key}
              region={activeRegion}
            />
          </div>

          {/* Right column: Structured Results or Ready Workspace */}
          <div className="lg:col-span-7">
            {result ? (
              <ResultsView result={result} onReset={handleResetAnalysis} />
            ) : (
              <section className="bg-white rounded-xl border border-neutral-900/[0.08] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-6">
                <div className="flex items-baseline justify-between gap-4 pb-4 border-b border-neutral-900/[0.08]">
                  <h2 className="text-[15px] font-medium text-[#171717]">
                    Analysis workspace
                  </h2>
                  <span className="text-xs font-mono text-[#737373]">
                    {pipeline.running ? 'Pipeline active' : 'Ready for input'}
                  </span>
                </div>

                <p className="mt-4 text-sm leading-[1.6] text-[#525252]">
                  Select a PDF, PNG, or JPEG exam paper to generate a structured study breakdown and full AWS pipeline telemetry
                </p>

                <div className="mt-6">
                  <h3 className="text-xs font-medium text-[#737373] mb-3">
                    Report artifacts
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 rounded-lg border border-neutral-900/[0.08] overflow-hidden bg-neutral-900/[0.08] gap-px">
                    {READY_ARTIFACTS.map((item) => (
                      <div key={item.index} className="bg-white p-4">
                        <div className="flex items-baseline gap-2">
                          <span className="font-mono tabular-nums text-xs text-[#737373]">
                            {item.index}
                          </span>
                          <span className="text-sm font-medium text-[#171717]">
                            {item.title}
                          </span>
                        </div>
                        <p className="mt-2 text-xs leading-[1.5] text-[#525252]">
                          {item.description}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-6">
                  <h3 className="text-xs font-medium text-[#737373] mb-3">
                    Serverless data path
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {SERVERLESS_STAGES.map((stage) => (
                      <div
                        key={stage.step}
                        className="rounded-lg bg-[#fafafa] border border-neutral-900/[0.08] p-4"
                      >
                        <div className="font-mono tabular-nums text-xs text-[#9a3412]">
                          {stage.step}
                        </div>
                        <div className="mt-2 text-sm font-medium text-[#171717]">
                          {stage.title}
                        </div>
                        <div className="mt-1 text-xs leading-[1.5] text-[#525252]">
                          {stage.detail}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
