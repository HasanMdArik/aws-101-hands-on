import type {
  AnalyzeRequest,
  AnalyzeResponse,
  ApiErrorResponse,
  HealthResponse,
  PresignRequest,
  PresignResponse,
} from '@/types';
import { normalizeBaseUrl } from '@/lib/config';

export type ApiStage = 'health' | 'presign' | 'upload' | 'analyze';

export interface ApiClientErrorOptions {
  stage: ApiStage;
  statusCode?: number;
  requestId?: string;
  details?: string;
  cause?: unknown;
}

export class ApiClientError extends Error {
  readonly statusCode?: number;
  readonly requestId?: string;
  readonly details?: string;
  readonly stage: ApiStage;

  constructor(message: string, options: ApiClientErrorOptions) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'ApiClientError';
    this.stage = options.stage;
    this.statusCode = options.statusCode;
    this.requestId = options.requestId;
    this.details = options.details;
    Object.setPrototypeOf(this, ApiClientError.prototype);
  }
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

function requireBaseUrl(baseUrl: string, stage: ApiStage): string {
  const normalized = normalizeBaseUrl(baseUrl);
  if (!normalized) {
    throw new ApiClientError('Lambda Function URL is not configured.', { stage });
  }
  return normalized;
}

function buildJsonHeaders(demoKey?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const trimmedKey = demoKey?.trim();
  if (trimmedKey) {
    headers['x-demo-key'] = trimmedKey;
  }
  return headers;
}

async function parseErrorResponse(
  response: Response,
  stage: ApiStage,
  fallbackMessage: string,
): Promise<ApiClientError> {
  let rawText = '';
  try {
    rawText = await response.text();
  } catch {
    // Ignore body read failures on error responses.
  }

  let parsed: Partial<ApiErrorResponse> | null = null;
  if (rawText.trim()) {
    try {
      const candidate: unknown = JSON.parse(rawText);
      if (typeof candidate === 'object' && candidate !== null && !Array.isArray(candidate)) {
        parsed = candidate as Partial<ApiErrorResponse>;
      }
    } catch {
      // Non-JSON response body (e.g., proxy HTML or S3 XML).
    }
  }

  const errorMessage =
    typeof parsed?.error === 'string' && parsed.error.trim().length > 0
      ? parsed.error.trim()
      : `${fallbackMessage} (HTTP ${response.status}).`;

  const requestId =
    typeof parsed?.requestId === 'string' && parsed.requestId.trim().length > 0
      ? parsed.requestId.trim()
      : undefined;

  const details =
    typeof parsed?.details === 'string' && parsed.details.trim().length > 0
      ? parsed.details.trim()
      : undefined;

  return new ApiClientError(errorMessage, {
    stage,
    statusCode: response.status,
    requestId,
    details,
  });
}

async function parseJsonSuccess<T>(response: Response, stage: ApiStage): Promise<T> {
  try {
    return (await response.json()) as T;
  } catch (error: unknown) {
    throw new ApiClientError(
      'Received an invalid JSON response from the backend endpoint.',
      {
        stage,
        statusCode: response.status,
        cause: error,
      },
    );
  }
}

export async function checkHealth(
  baseUrl: string,
  signal?: AbortSignal,
): Promise<HealthResponse> {
  const normalized = requireBaseUrl(baseUrl, 'health');
  const url = `${normalized}/health`;

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'GET',
      signal,
    });
  } catch (error: unknown) {
    if (isAbortError(error)) {
      throw error;
    }
    throw new ApiClientError(
      'Could not reach the Lambda endpoint. Verify the URL and Function URL CORS settings.',
      {
        stage: 'health',
        cause: error,
      },
    );
  }

  if (!response.ok) {
    throw await parseErrorResponse(response, 'health', 'Health check failed');
  }

  return parseJsonSuccess<HealthResponse>(response, 'health');
}

export async function requestPresign(
  baseUrl: string,
  req: PresignRequest,
  demoKey?: string,
  signal?: AbortSignal,
): Promise<PresignResponse> {
  const normalized = requireBaseUrl(baseUrl, 'presign');
  const url = `${normalized}/presign`;

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: buildJsonHeaders(demoKey),
      body: JSON.stringify(req),
      signal,
    });
  } catch (error: unknown) {
    if (isAbortError(error)) {
      throw error;
    }
    throw new ApiClientError(
      'Network error while requesting a presigned S3 upload URL.',
      {
        stage: 'presign',
        cause: error,
      },
    );
  }

  if (!response.ok) {
    throw await parseErrorResponse(
      response,
      'presign',
      'Failed to generate presigned S3 URL',
    );
  }

  return parseJsonSuccess<PresignResponse>(response, 'presign');
}

export async function uploadFileToS3(
  uploadUrl: string,
  file: File,
  signal?: AbortSignal,
): Promise<void> {
  if (!uploadUrl.trim()) {
    throw new ApiClientError('Presigned upload URL is missing.', {
      stage: 'upload',
    });
  }

  let response: Response;
  try {
    response = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': file.type,
      },
      body: file,
      signal,
    });
  } catch (error: unknown) {
    if (isAbortError(error)) {
      throw error;
    }
    throw new ApiClientError(
      'Direct upload to Amazon S3 failed. Verify bucket CORS allows PUT from this origin.',
      {
        stage: 'upload',
        cause: error,
      },
    );
  }

  if (!response.ok) {
    let details: string | undefined;
    try {
      const bodyText = (await response.text()).trim();
      if (bodyText) {
        details = bodyText.slice(0, 500);
      }
    } catch {
      // Ignore unreadable S3 error body.
    }

    throw new ApiClientError(
      `Amazon S3 rejected the upload (HTTP ${response.status}).`,
      {
        stage: 'upload',
        statusCode: response.status,
        details,
      },
    );
  }
}

export async function analyzeDocument(
  baseUrl: string,
  req: AnalyzeRequest,
  demoKey?: string,
  signal?: AbortSignal,
): Promise<AnalyzeResponse> {
  const normalized = requireBaseUrl(baseUrl, 'analyze');
  const url = `${normalized}/analyze`;

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: buildJsonHeaders(demoKey),
      body: JSON.stringify(req),
      signal,
    });
  } catch (error: unknown) {
    if (isAbortError(error)) {
      throw error;
    }
    throw new ApiClientError(
      'Network error while running Textract and Bedrock analysis.',
      {
        stage: 'analyze',
        cause: error,
      },
    );
  }

  if (!response.ok) {
    throw await parseErrorResponse(
      response,
      'analyze',
      'Document analysis failed',
    );
  }

  return parseJsonSuccess<AnalyzeResponse>(response, 'analyze');
}
