import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
} from 'aws-lambda';
import {
  isAllowedMimeType,
  type AnalyzeRequest,
  type AnalyzeResponse,
  type ApiErrorResponse,
  type HealthResponse,
  type PipelineTelemetry,
  type PresignRequest,
  type PresignResponse,
} from '@cuet/shared';
import {
  BedrockServiceError,
  DEFAULT_MODEL_ID,
  analyzeExamText,
} from './bedrock';
import {
  S3ValidationError,
  archiveAnalysisResult,
  buildResultKey,
  createPresignedUpload,
  validateUploadedObject,
} from './s3';
import { TextractServiceError, extractDocumentText } from './textract';

const DEFAULT_REGION = 'ap-southeast-1';

const ROUTE_ALLOWED_METHODS: Readonly<Record<string, string>> = {
  '/health': 'GET',
  '/presign': 'POST',
  '/analyze': 'POST',
};

interface RuntimeConfig {
  bucketName: string;
  modelId: string;
  demoAccessKey: string;
  region: string;
}

class HttpError extends Error {
  public readonly statusCode: number;
  public readonly details?: string;

  constructor(statusCode: number, message: string, details?: string) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.details = details;
  }
}

function getRuntimeConfig(): RuntimeConfig {
  return {
    bucketName: process.env.BUCKET_NAME?.trim() ?? '',
    modelId: process.env.MODEL_ID?.trim() || DEFAULT_MODEL_ID,
    demoAccessKey: process.env.DEMO_ACCESS_KEY?.trim() ?? '',
    region: process.env.AWS_REGION?.trim() || DEFAULT_REGION,
  };
}

function logStructured(
  level: 'info' | 'warn' | 'error',
  event: string,
  requestId: string,
  fields: Record<string, unknown> = {},
): void {
  console.log(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level,
      event,
      requestId,
      ...fields,
    }),
  );
}

/**
 * Returns a JSON HTTP response.
 * CORS headers are intentionally omitted because CORS is configured solely on
 * the AWS Lambda Function URL to prevent duplicate Access-Control-* headers.
 */
function jsonResponse(
  statusCode: number,
  body: unknown,
): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode,
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  };
}

function errorResponse(
  statusCode: number,
  error: string,
  requestId: string,
  details?: string,
): APIGatewayProxyStructuredResultV2 {
  const payload: ApiErrorResponse = details
    ? { error, requestId, details }
    : { error, requestId };
  return jsonResponse(statusCode, payload);
}

function normalizePath(rawPath: string | undefined): string {
  const pathOnly = (rawPath ?? '/').split('?')[0] || '/';
  if (pathOnly === '/') {
    return '/';
  }
  const trimmed = pathOnly.replace(/\/+$/, '');
  return trimmed.length > 0 ? trimmed : '/';
}

function getHeaderCaseInsensitive(
  headers: Record<string, string | undefined> | undefined,
  headerName: string,
): string | undefined {
  if (!headers) {
    return undefined;
  }
  const target = headerName.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) {
      return value;
    }
  }
  return undefined;
}

function verifyDemoAccessKey(
  headers: Record<string, string | undefined> | undefined,
  expectedKey: string,
): boolean {
  if (!expectedKey) {
    return true;
  }
  const providedKey = getHeaderCaseInsensitive(headers, 'x-demo-key');
  if (!providedKey) {
    return false;
  }
  const providedDigest = createHash('sha256').update(providedKey, 'utf8').digest();
  const expectedDigest = createHash('sha256').update(expectedKey, 'utf8').digest();
  return timingSafeEqual(providedDigest, expectedDigest);
}

function parseJsonBody(event: APIGatewayProxyEventV2): Record<string, unknown> {
  if (!event.body) {
    throw new HttpError(400, 'Request body is required.');
  }

  const rawText = event.isBase64Encoded
    ? Buffer.from(event.body, 'base64').toString('utf8')
    : event.body;

  if (rawText.trim().length === 0) {
    throw new HttpError(400, 'Request body must not be empty.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new HttpError(400, 'Request body must be valid JSON.');
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new HttpError(400, 'Request body must be a JSON object.');
  }

  return parsed as Record<string, unknown>;
}

function parsePresignRequest(body: Record<string, unknown>): PresignRequest {
  const { fileName, contentType, fileSize } = body;

  if (typeof fileName !== 'string' || fileName.trim().length === 0) {
    throw new HttpError(400, 'fileName must be a non-empty string.');
  }

  if (typeof contentType !== 'string' || !isAllowedMimeType(contentType)) {
    throw new HttpError(
      400,
      'Unsupported contentType. Allowed types: application/pdf, image/png, image/jpeg.',
    );
  }

  if (typeof fileSize !== 'number' || !Number.isFinite(fileSize)) {
    throw new HttpError(400, 'fileSize must be a finite number.');
  }

  return {
    fileName,
    contentType,
    fileSize,
  };
}

function parseAnalyzeRequest(body: Record<string, unknown>): AnalyzeRequest {
  const { s3Key, customPrompt } = body;

  if (typeof s3Key !== 'string' || s3Key.trim().length === 0) {
    throw new HttpError(400, 's3Key must be a non-empty string.');
  }

  if (customPrompt !== undefined && typeof customPrompt !== 'string') {
    throw new HttpError(400, 'customPrompt must be a string when provided.');
  }

  return customPrompt !== undefined
    ? { s3Key: s3Key.trim(), customPrompt }
    : { s3Key: s3Key.trim() };
}

function extractMappedError(
  err: unknown,
): { statusCode: number; message: string; details?: string } | null {
  if (
    err instanceof HttpError ||
    err instanceof S3ValidationError ||
    err instanceof TextractServiceError ||
    err instanceof BedrockServiceError
  ) {
    return {
      statusCode: err.statusCode,
      message: err.message,
      details: err.details,
    };
  }

  if (typeof err === 'object' && err !== null && 'statusCode' in err) {
    const candidate = err as {
      statusCode?: unknown;
      message?: unknown;
      details?: unknown;
    };
    if (
      typeof candidate.statusCode === 'number' &&
      Number.isInteger(candidate.statusCode) &&
      candidate.statusCode >= 400 &&
      candidate.statusCode <= 599
    ) {
      return {
        statusCode: candidate.statusCode,
        message:
          typeof candidate.message === 'string' && candidate.message.length > 0
            ? candidate.message
            : 'Request failed.',
        details: typeof candidate.details === 'string' ? candidate.details : undefined,
      };
    }
  }

  return null;
}

function requireBucketConfigured(config: RuntimeConfig): string {
  if (!config.bucketName) {
    throw new HttpError(500, 'BUCKET_NAME environment variable is not configured.');
  }
  return config.bucketName;
}

function handleHealth(config: RuntimeConfig): APIGatewayProxyStructuredResultV2 {
  const payload: HealthResponse = {
    status: 'ok',
    region: config.region,
    modelId: config.modelId,
    bucketConfigured: Boolean(config.bucketName),
    demoKeyRequired: Boolean(config.demoAccessKey),
    timestamp: new Date().toISOString(),
  };
  return jsonResponse(200, payload);
}

async function handlePresign(
  event: APIGatewayProxyEventV2,
  config: RuntimeConfig,
  requestId: string,
): Promise<APIGatewayProxyStructuredResultV2> {
  if (!verifyDemoAccessKey(event.headers, config.demoAccessKey)) {
    throw new HttpError(401, 'Unauthorized: invalid or missing x-demo-key header.');
  }

  const bucket = requireBucketConfigured(config);
  const request = parsePresignRequest(parseJsonBody(event));

  const presignResult: PresignResponse = await createPresignedUpload({
    bucket,
    region: config.region,
    request,
  });

  logStructured('info', 'presign_created', requestId, {
    s3Key: presignResult.s3Key,
    contentType: request.contentType,
    fileSize: request.fileSize,
    expiresInSeconds: presignResult.expiresInSeconds,
  });

  return jsonResponse(200, presignResult);
}

async function handleAnalyze(
  event: APIGatewayProxyEventV2,
  config: RuntimeConfig,
  requestId: string,
  startTime: number,
): Promise<APIGatewayProxyStructuredResultV2> {
  if (!verifyDemoAccessKey(event.headers, config.demoAccessKey)) {
    throw new HttpError(401, 'Unauthorized: invalid or missing x-demo-key header.');
  }

  const bucket = requireBucketConfigured(config);
  const request = parseAnalyzeRequest(parseJsonBody(event));

  const validated = await validateUploadedObject({
    bucket,
    s3Key: request.s3Key,
    region: config.region,
  });

  logStructured('info', 's3_validated', requestId, {
    s3Key: validated.s3Key,
    contentType: validated.contentType,
    contentLength: validated.contentLength,
  });

  const ocr = await extractDocumentText({
    bucket,
    s3Key: validated.s3Key,
    region: config.region,
  });

  logStructured('info', 'textract_complete', requestId, {
    s3Key: validated.s3Key,
    textractMode: ocr.mode,
    pageCount: ocr.pageCount,
    ocrConfidence: ocr.ocrConfidence,
    extractedCharCount: ocr.extractedText.length,
    textractMs: ocr.textractMs,
  });

  const analysis = await analyzeExamText({
    extractedText: ocr.extractedText,
    customPrompt: request.customPrompt,
    modelId: config.modelId,
    region: config.region,
  });

  logStructured('info', 'bedrock_complete', requestId, {
    modelId: analysis.modelId,
    inputTokens: analysis.inputTokens,
    outputTokens: analysis.outputTokens,
    bedrockMs: analysis.bedrockMs,
  });

  const resultS3Key = buildResultKey(validated.s3Key);
  const totalMs = Math.max(0, Math.round(performance.now() - startTime));

  const telemetry: PipelineTelemetry = {
    requestId,
    region: config.region,
    s3Key: validated.s3Key,
    resultS3Key,
    textractMode: ocr.mode,
    pageCount: ocr.pageCount,
    ocrConfidence: ocr.ocrConfidence,
    extractedCharCount: ocr.extractedText.length,
    modelId: analysis.modelId,
    inputTokens: analysis.inputTokens,
    outputTokens: analysis.outputTokens,
    textractMs: ocr.textractMs,
    bedrockMs: analysis.bedrockMs,
    totalMs,
  };

  const responsePayload: AnalyzeResponse = {
    subjectGuess: analysis.subjectGuess,
    topTopics: analysis.topTopics,
    keyConcepts: analysis.keyConcepts,
    likelyQuestions: analysis.likelyQuestions,
    extractedText: ocr.extractedText,
    telemetry,
  };

  const archivedKey = await archiveAnalysisResult({
    bucket,
    s3Key: validated.s3Key,
    analysis: responsePayload,
    region: config.region,
  });

  logStructured('info', 's3_archived', requestId, {
    resultS3Key: archivedKey,
  });

  return jsonResponse(200, responsePayload);
}

export async function handler(
  event: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyStructuredResultV2> {
  const startTime = performance.now();
  const requestId = event.requestContext?.requestId || randomUUID();
  const path = normalizePath(event.rawPath ?? event.requestContext?.http?.path);
  const method = (event.requestContext?.http?.method ?? 'GET').toUpperCase();
  const config = getRuntimeConfig();

  logStructured('info', 'request_start', requestId, {
    method,
    path,
    region: config.region,
  });

  try {
    const allowedMethod = ROUTE_ALLOWED_METHODS[path];
    if (!allowedMethod) {
      const totalMs = Math.max(0, Math.round(performance.now() - startTime));
      logStructured('warn', 'route_not_found', requestId, {
        method,
        path,
        statusCode: 404,
        totalMs,
      });
      return errorResponse(404, `Route not found: ${method} ${path}`, requestId);
    }

    if (method !== allowedMethod) {
      const totalMs = Math.max(0, Math.round(performance.now() - startTime));
      logStructured('warn', 'method_not_allowed', requestId, {
        method,
        path,
        allowedMethod,
        statusCode: 405,
        totalMs,
      });
      return errorResponse(
        405,
        `Method ${method} not allowed for ${path}. Expected ${allowedMethod}.`,
        requestId,
      );
    }

    let response: APIGatewayProxyStructuredResultV2;
    if (path === '/health') {
      response = handleHealth(config);
    } else if (path === '/presign') {
      response = await handlePresign(event, config, requestId);
    } else {
      response = await handleAnalyze(event, config, requestId, startTime);
    }

    const totalMs = Math.max(0, Math.round(performance.now() - startTime));
    logStructured('info', 'request_complete', requestId, {
      method,
      path,
      statusCode: response.statusCode ?? 200,
      totalMs,
    });

    return response;
  } catch (err: unknown) {
    const totalMs = Math.max(0, Math.round(performance.now() - startTime));
    const mapped = extractMappedError(err);

    if (mapped) {
      logStructured(mapped.statusCode >= 500 ? 'error' : 'warn', 'request_error', requestId, {
        method,
        path,
        statusCode: mapped.statusCode,
        errorName: err instanceof Error ? err.name : 'Error',
        message: mapped.message,
        totalMs,
      });
      return errorResponse(mapped.statusCode, mapped.message, requestId, mapped.details);
    }

    const errorName = err instanceof Error ? err.name : 'UnknownError';
    const message = err instanceof Error ? err.message : String(err);
    logStructured('error', 'request_error', requestId, {
      method,
      path,
      statusCode: 500,
      errorName,
      message,
      totalMs,
    });

    return errorResponse(500, 'Internal server error.', requestId);
  }
}
