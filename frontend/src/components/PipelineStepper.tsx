'use client';

import {
  AlertCircle,
  Check,
  Circle,
  Database,
  Loader2,
} from 'lucide-react';
import type {
  PipelineState,
  PipelineStepId,
  StepStatus,
} from '@/types';

export interface PipelineStepperProps {
  state: PipelineState;
  s3Key?: string;
  region?: string;
}

const PIPELINE_STEPS: readonly {
  id: PipelineStepId;
  index: string;
  label: string;
  sublabel: string;
}[] = [
  {
    id: 'presign',
    index: '01',
    label: 'Requesting S3 presigned URL',
    sublabel: 'AWS Lambda · POST /presign',
  },
  {
    id: 'upload',
    index: '02',
    label: 'Uploading directly to Amazon S3',
    sublabel: 'Direct browser PUT · private bucket',
  },
  {
    id: 'textract',
    index: '03',
    label: 'Extracting text with Amazon Textract',
    sublabel: 'Serverless OCR from S3Object',
  },
  {
    id: 'bedrock',
    index: '04',
    label: 'Analyzing exam trends with Amazon Bedrock',
    sublabel: 'Converse API · structured tool calling',
  },
] as const;

function formatDuration(durationMs?: number): string {
  if (typeof durationMs !== 'number' || Number.isNaN(durationMs) || durationMs < 0) {
    return '';
  }
  if (durationMs < 1000) {
    return `${Math.round(durationMs)} ms`;
  }
  return `${(durationMs / 1000).toFixed(1)} s`;
}

function renderStatusIcon(status: StepStatus) {
  switch (status) {
    case 'active':
      return (
        <Loader2
          size={16}
          strokeWidth={1.5}
          className="shrink-0 text-[#b45309] animate-spin"
        />
      );
    case 'done':
      return (
        <Check size={16} strokeWidth={1.5} className="shrink-0 text-[#16a34a]" />
      );
    case 'error':
      return (
        <AlertCircle
          size={16}
          strokeWidth={1.5}
          className="shrink-0 text-[#dc2626]"
        />
      );
    case 'idle':
      return (
        <Circle
          size={16}
          strokeWidth={1.5}
          className="shrink-0 text-[#737373]"
        />
      );
  }
}

function getRowClasses(status: StepStatus): string {
  switch (status) {
    case 'active':
      return 'bg-[#fffbeb] border-[#b45309]/30';
    case 'done':
      return 'bg-white border-neutral-900/[0.08]';
    case 'error':
      return 'bg-[#fef2f2] border-[#dc2626]/30';
    case 'idle':
      return 'bg-[#fafafa] border-neutral-900/[0.08]';
  }
}

export function PipelineStepper({
  state,
  s3Key,
  region,
}: PipelineStepperProps) {
  return (
    <section
      aria-label="AWS pipeline progress"
      className="bg-white rounded-xl border border-neutral-900/[0.08] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-5"
    >
      <div className="flex items-center justify-between gap-2 mb-4">
        <h2 className="text-[15px] font-medium text-[#171717]">AWS pipeline</h2>
        <span className="text-xs font-mono text-[#737373]">
          {region ?? 'ap-southeast-1'}
        </span>
      </div>

      <ol className="space-y-2">
        {PIPELINE_STEPS.map((step) => {
          const stepState = state.steps[step.id];
          const status: StepStatus = stepState?.status ?? 'idle';
          const timing = formatDuration(stepState?.durationMs);
          const subtext = stepState?.detail || step.sublabel;

          return (
            <li
              key={step.id}
              aria-current={status === 'active' ? 'step' : undefined}
              className={`rounded-lg border px-3 py-3 flex items-start justify-between gap-3 transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] ${getRowClasses(status)}`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <span
                  className={`text-xs font-mono tabular-nums leading-5 shrink-0 ${
                    status === 'active'
                      ? 'text-[#9a3412]'
                      : status === 'error'
                        ? 'text-[#dc2626]'
                        : 'text-[#737373]'
                  }`}
                >
                  {step.index}
                </span>

                <span className="flex h-5 items-center shrink-0">
                  {renderStatusIcon(status)}
                </span>

                <div className="min-w-0">
                  <p
                    className={`text-sm font-medium leading-5 ${
                      status === 'idle' ? 'text-[#525252]' : 'text-[#171717]'
                    }`}
                  >
                    {step.label}
                  </p>
                  <p
                    className={`mt-1 text-xs leading-4 truncate ${
                      status === 'active'
                        ? 'text-[#9a3412]'
                        : status === 'error'
                          ? 'text-[#dc2626]'
                          : 'text-[#737373]'
                    }`}
                  >
                    {subtext}
                  </p>
                </div>
              </div>

              <div className="shrink-0 leading-5">
                {status === 'active' && (
                  <span className="text-xs font-medium text-[#9a3412]">
                    Running
                  </span>
                )}
                {status === 'done' && (
                  <span className="text-xs font-mono tabular-nums text-[#525252]">
                    {timing || 'Done'}
                  </span>
                )}
                {status === 'error' && (
                  <span className="text-xs font-medium text-[#dc2626]">
                    Failed
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {s3Key && (
        <div className="mt-4 pt-3 border-t border-neutral-900/[0.08] flex items-center gap-2 text-xs font-mono text-[#525252] min-w-0">
          <Database
            size={16}
            strokeWidth={1.5}
            className="shrink-0 text-[#737373]"
          />
          <span className="truncate" title={s3Key}>
            Object: {s3Key}
          </span>
        </div>
      )}

      {state.errorMessage && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-[#dc2626]/30 bg-[#fef2f2] p-3 flex items-start gap-2"
        >
          <span className="flex h-4 items-center shrink-0">
            <AlertCircle
              size={16}
              strokeWidth={1.5}
              className="text-[#dc2626]"
            />
          </span>
          <div className="min-w-0 space-y-1">
            <p className="text-xs leading-4 font-medium text-[#dc2626] break-words">
              {state.errorMessage}
            </p>
            {state.errorRequestId && (
              <p className="text-xs leading-4 font-mono text-[#737373] break-all">
                Request ID: {state.errorRequestId}
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
