import {
  HeadObjectCommand,
  type HeadObjectCommandOutput,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  ALLOWED_MIME_TYPES,
  type AllowedMimeType,
  type AnalyzeResponse,
  MAX_FILE_SIZE_BYTES,
  type PresignRequest,
  type PresignResponse,
  isAllowedMimeType,
} from '@cuet/shared';

const DEFAULT_REGION = 'ap-southeast-1';
const DEFAULT_PRESIGN_EXPIRES_IN_SECONDS = 300;
const MAX_SANITIZED_FILE_NAME_LENGTH = 120;
const CONTROL_CHAR_PATTERN = /[\u0000-\u001F\u007F]/;

const s3ClientsByRegion = new Map<string, S3Client>();

export class S3ValidationError extends Error {
  public readonly statusCode: number;
  public readonly details?: string;

  constructor(statusCode: number, message: string, details?: string) {
    super(message);
    this.name = 'S3ValidationError';
    this.statusCode = statusCode;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export interface ValidatedS3Object {
  bucket: string;
  s3Key: string;
  contentType: AllowedMimeType;
  contentLength: number;
}

function getS3Client(region?: string, overrideClient?: S3Client): S3Client {
  if (overrideClient) {
    return overrideClient;
  }

  const resolvedRegion =
    region?.trim() || process.env.AWS_REGION?.trim() || DEFAULT_REGION;
  const existing = s3ClientsByRegion.get(resolvedRegion);
  if (existing) {
    return existing;
  }

  const client = new S3Client({
    region: resolvedRegion,
    requestChecksumCalculation: 'WHEN_REQUIRED',
  });
  s3ClientsByRegion.set(resolvedRegion, client);
  return client;
}

function assertBucketName(bucket: string): string {
  if (typeof bucket !== 'string' || bucket.trim().length === 0) {
    throw new S3ValidationError(500, 'S3 bucket name is not configured.');
  }
  return bucket.trim();
}

function isNotFoundError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }

  const candidate = error as {
    name?: unknown;
    $metadata?: { httpStatusCode?: unknown };
  };

  if (candidate.name === 'NotFound' || candidate.name === 'NoSuchKey') {
    return true;
  }

  return candidate.$metadata?.httpStatusCode === 404;
}

export function sanitizeFileName(fileName: string): string {
  if (typeof fileName !== 'string' || fileName.trim().length === 0) {
    throw new S3ValidationError(
      400,
      'File name must be a non-empty string.'
    );
  }

  const baseName = fileName.trim().replace(/^.*[/\\]/, '');
  let sanitized = baseName
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/_+/g, '_')
    .replace(/-+/g, '-')
    .replace(/^[._-]+/, '')
    .replace(/[._-]+$/, '');

  if (sanitized.length > MAX_SANITIZED_FILE_NAME_LENGTH) {
    const lastDotIndex = sanitized.lastIndexOf('.');
    if (lastDotIndex > 0 && sanitized.length - lastDotIndex <= 16) {
      const extension = sanitized.slice(lastDotIndex);
      const maxStemLength = MAX_SANITIZED_FILE_NAME_LENGTH - extension.length;
      const stem = sanitized
        .slice(0, maxStemLength)
        .replace(/[._-]+$/, '');
      sanitized =
        stem.length > 0
          ? `${stem}${extension}`
          : sanitized.slice(0, MAX_SANITIZED_FILE_NAME_LENGTH);
    } else {
      sanitized = sanitized.slice(0, MAX_SANITIZED_FILE_NAME_LENGTH);
    }

    sanitized = sanitized.replace(/^[._-]+/, '').replace(/[._-]+$/, '');
  }

  if (sanitized.length === 0) {
    throw new S3ValidationError(
      400,
      'File name is empty after sanitization.'
    );
  }

  return sanitized;
}

export function buildResultKey(s3Key: string): string {
  if (typeof s3Key !== 'string' || s3Key.trim().length === 0) {
    throw new S3ValidationError(
      400,
      'S3 object key must be a non-empty string.'
    );
  }

  const trimmed = s3Key.trim();
  const suffix = trimmed.startsWith('uploads/')
    ? trimmed.slice('uploads/'.length)
    : trimmed.replace(/^\/+/, '');

  if (suffix.length === 0) {
    throw new S3ValidationError(
      400,
      'S3 object key must include a file name.'
    );
  }

  return `results/${suffix}.json`;
}

export async function createPresignedUpload(params: {
  bucket: string;
  region?: string;
  request: PresignRequest;
  expiresInSeconds?: number;
  s3Client?: S3Client;
}): Promise<PresignResponse> {
  const bucket = assertBucketName(params.bucket);

  if (typeof params.request !== 'object' || params.request === null) {
    throw new S3ValidationError(400, 'Presign request payload is required.');
  }

  const sanitizedFileName = sanitizeFileName(params.request.fileName);

  const rawContentType: unknown = params.request.contentType;
  if (typeof rawContentType !== 'string' || !isAllowedMimeType(rawContentType)) {
    throw new S3ValidationError(
      400,
      'Unsupported file content type.',
      `Allowed MIME types: ${ALLOWED_MIME_TYPES.join(', ')}`
    );
  }

  const rawFileSize: unknown = params.request.fileSize;
  if (
    typeof rawFileSize !== 'number' ||
    !Number.isFinite(rawFileSize) ||
    rawFileSize <= 0
  ) {
    throw new S3ValidationError(
      400,
      'File size must be a positive number in bytes.'
    );
  }

  if (rawFileSize > MAX_FILE_SIZE_BYTES) {
    throw new S3ValidationError(
      413,
      `File size exceeds the maximum allowed size of ${MAX_FILE_SIZE_BYTES} bytes (10 MB).`
    );
  }

  const expiresIn =
    params.expiresInSeconds ?? DEFAULT_PRESIGN_EXPIRES_IN_SECONDS;
  if (!Number.isFinite(expiresIn) || expiresIn <= 0) {
    throw new S3ValidationError(
      400,
      'Presigned URL expiration must be a positive number of seconds.'
    );
  }

  const s3Key = `uploads/${Date.now()}-${sanitizedFileName}`;
  const client = getS3Client(params.region, params.s3Client);
  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: s3Key,
    ContentType: rawContentType,
  });

  const uploadUrl = await getSignedUrl(client, command, { expiresIn });

  return {
    uploadUrl,
    s3Key,
    expiresInSeconds: expiresIn,
  };
}

export async function validateUploadedObject(params: {
  bucket: string;
  s3Key: string;
  region?: string;
  s3Client?: S3Client;
}): Promise<ValidatedS3Object> {
  const bucket = assertBucketName(params.bucket);
  const s3Key: unknown = params.s3Key;

  if (
    typeof s3Key !== 'string' ||
    s3Key.length === 0 ||
    !s3Key.startsWith('uploads/') ||
    s3Key.slice('uploads/'.length).trim().length === 0 ||
    s3Key.includes('..') ||
    s3Key.includes('\\') ||
    CONTROL_CHAR_PATTERN.test(s3Key)
  ) {
    throw new S3ValidationError(
      400,
      'Invalid S3 object key. Key must start with "uploads/" and contain no path traversal or control characters.'
    );
  }

  const client = getS3Client(params.region, params.s3Client);

  let headResponse: HeadObjectCommandOutput;
  try {
    headResponse = await client.send(
      new HeadObjectCommand({
        Bucket: bucket,
        Key: s3Key,
      })
    );
  } catch (error: unknown) {
    if (isNotFoundError(error)) {
      throw new S3ValidationError(404, 'Uploaded file not found in S3.');
    }
    throw error;
  }

  const rawContentType = headResponse.ContentType ?? '';
  const normalizedContentType =
    rawContentType.split(';')[0]?.trim().toLowerCase() ?? '';

  if (!isAllowedMimeType(normalizedContentType)) {
    throw new S3ValidationError(
      400,
      `Uploaded file has an unsupported content type: ${normalizedContentType || 'unknown'}.`,
      `Allowed MIME types: ${ALLOWED_MIME_TYPES.join(', ')}`
    );
  }

  const contentLength = headResponse.ContentLength;
  if (
    typeof contentLength !== 'number' ||
    !Number.isFinite(contentLength) ||
    contentLength <= 0
  ) {
    throw new S3ValidationError(
      400,
      'Uploaded file is empty or has an invalid content length.'
    );
  }

  if (contentLength > MAX_FILE_SIZE_BYTES) {
    throw new S3ValidationError(
      413,
      `Uploaded file exceeds the maximum allowed size of ${MAX_FILE_SIZE_BYTES} bytes (10 MB).`
    );
  }

  return {
    bucket,
    s3Key,
    contentType: normalizedContentType,
    contentLength,
  };
}

export async function archiveAnalysisResult(params: {
  bucket: string;
  s3Key: string;
  analysis: AnalyzeResponse;
  region?: string;
  s3Client?: S3Client;
}): Promise<string> {
  const bucket = assertBucketName(params.bucket);
  const resultS3Key =
    params.analysis.telemetry?.resultS3Key?.trim() ||
    buildResultKey(params.s3Key);
  const client = getS3Client(params.region, params.s3Client);

  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: resultS3Key,
      Body: JSON.stringify(params.analysis, null, 2),
      ContentType: 'application/json',
    })
  );

  return resultS3Key;
}
