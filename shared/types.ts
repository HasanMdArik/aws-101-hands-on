export type AllowedMimeType = 'application/pdf' | 'image/png' | 'image/jpeg';

export const ALLOWED_MIME_TYPES: readonly AllowedMimeType[] = [
  'application/pdf',
  'image/png',
  'image/jpeg',
] as const;

export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export function isAllowedMimeType(value: string): value is AllowedMimeType {
  return (ALLOWED_MIME_TYPES as readonly string[]).includes(value);
}

export interface PresignRequest {
  fileName: string;
  contentType: AllowedMimeType;
  fileSize: number;
}

export interface PresignResponse {
  uploadUrl: string;
  s3Key: string;
  expiresInSeconds: number;
}

export interface AnalyzeRequest {
  s3Key: string;
  customPrompt?: string;
}

export interface TopicWeight {
  topic: string;
  frequencyOrWeight: string;
  summary: string;
}

export interface PipelineTelemetry {
  requestId: string;
  region: string;
  s3Key: string;
  resultS3Key: string;
  textractMode: 'sync' | 'async';
  pageCount: number;
  ocrConfidence: number;
  extractedCharCount: number;
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  textractMs: number;
  bedrockMs: number;
  totalMs: number;
}

export interface AnalyzeResponse {
  subjectGuess: string;
  topTopics: TopicWeight[];
  keyConcepts: string[];
  likelyQuestions: string[];
  extractedText: string;
  telemetry: PipelineTelemetry;
}

export interface HealthResponse {
  status: 'ok';
  region: string;
  modelId: string;
  bucketConfigured: boolean;
  demoKeyRequired: boolean;
  timestamp: string;
}

export interface ApiErrorResponse {
  error: string;
  requestId?: string;
  details?: string;
}
