import type { HealthResponse } from '@cuet/shared';

export {
  ALLOWED_MIME_TYPES,
  MAX_FILE_SIZE_BYTES,
  isAllowedMimeType,
} from '@cuet/shared';

export type {
  AllowedMimeType,
  AnalyzeRequest,
  AnalyzeResponse,
  ApiErrorResponse,
  HealthResponse,
  PipelineTelemetry,
  PresignRequest,
  PresignResponse,
  TopicWeight,
} from '@cuet/shared';

export type EndpointSource = 'query' | 'storage' | 'env' | 'unset';

export interface EndpointSettings {
  lambdaUrl: string;
  demoKey: string;
  source: EndpointSource;
}

export type HealthState =
  | { status: 'unconfigured' }
  | { status: 'checking' }
  | { status: 'connected'; data: HealthResponse }
  | { status: 'error'; message: string };

export type PipelineStepId = 'presign' | 'upload' | 'textract' | 'bedrock';

export type StepStatus = 'idle' | 'active' | 'done' | 'error';

export interface PipelineStepState {
  status: StepStatus;
  durationMs?: number;
  detail?: string;
}

export interface PipelineState {
  running: boolean;
  currentStep: PipelineStepId | null;
  steps: Record<PipelineStepId, PipelineStepState>;
  errorMessage: string | null;
  errorRequestId?: string;
}
