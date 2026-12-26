import {
  DetectDocumentTextCommand,
  GetDocumentTextDetectionCommand,
  StartDocumentTextDetectionCommand,
  TextractClient,
  UnsupportedDocumentException,
  type Block,
  type DetectDocumentTextCommandOutput,
  type DocumentMetadata,
  type GetDocumentTextDetectionCommandOutput,
} from '@aws-sdk/client-textract';

const DEFAULT_REGION = 'ap-southeast-1';
const DEFAULT_TIMEOUT_MS = 45_000;
const DEFAULT_POLL_INTERVAL_MS = 1_500;

const textractClients = new Map<string, TextractClient>();

export class TextractServiceError extends Error {
  public readonly statusCode: number;
  public readonly details?: string;

  constructor(statusCode: number, message: string, details?: string) {
    super(message);
    this.name = 'TextractServiceError';
    this.statusCode = statusCode;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export interface TextractExtractionResult {
  extractedText: string;
  mode: 'sync' | 'async';
  pageCount: number;
  ocrConfidence: number;
  textractMs: number;
}

export interface ExtractDocumentTextParams {
  bucket: string;
  s3Key: string;
  region?: string;
  timeoutMs?: number;
  pollIntervalMs?: number;
  textractClient?: TextractClient;
}

function getTextractClient(region?: string): TextractClient {
  const resolvedRegion = region?.trim() || process.env.AWS_REGION?.trim() || DEFAULT_REGION;
  const existing = textractClients.get(resolvedRegion);
  if (existing) {
    return existing;
  }

  const created = new TextractClient({ region: resolvedRegion });
  textractClients.set(resolvedRegion, created);
  return created;
}

function computeElapsedMs(start: number): number {
  return Math.max(0, Math.round(performance.now() - start));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function extractErrorInfo(err: unknown): { name?: string; message?: string } {
  if (err instanceof Error) {
    return { name: err.name, message: err.message };
  }
  if (typeof err === 'object' && err !== null) {
    const record = err as Record<string, unknown>;
    return {
      name: typeof record.name === 'string' ? record.name : undefined,
      message: typeof record.message === 'string' ? record.message : undefined,
    };
  }
  return { message: typeof err === 'string' ? err : undefined };
}

function isUnsupportedDocumentException(err: unknown): boolean {
  if (err instanceof UnsupportedDocumentException) {
    return true;
  }
  return extractErrorInfo(err).name === 'UnsupportedDocumentException';
}

function mapTextractError(err: unknown, context: string): TextractServiceError {
  if (err instanceof TextractServiceError) {
    return err;
  }

  const { name, message } = extractErrorInfo(err);
  const details = [name, message].filter(Boolean).join(': ') || undefined;

  switch (name) {
    case 'InvalidParameterException':
    case 'InvalidS3ObjectException':
      return new TextractServiceError(400, `${context}: invalid S3 document reference.`, details);
    case 'AccessDeniedException':
      return new TextractServiceError(403, `${context}: access denied by Amazon Textract.`, details);
    case 'DocumentTooLargeException':
      return new TextractServiceError(413, `${context}: document exceeds Amazon Textract size limits.`, details);
    case 'BadDocumentException':
      return new TextractServiceError(422, `${context}: document could not be parsed by Amazon Textract.`, details);
    case 'ThrottlingException':
    case 'ProvisionedThroughputExceededException':
    case 'LimitExceededException':
      return new TextractServiceError(429, `${context}: Amazon Textract rate limit exceeded.`, details);
    default:
      return new TextractServiceError(502, `${context}: Amazon Textract request failed.`, details);
  }
}

function buildExtractionResult(params: {
  blocks: readonly Block[];
  documentMetadata?: DocumentMetadata;
  mode: 'sync' | 'async';
  start: number;
}): TextractExtractionResult {
  const { blocks, documentMetadata, mode, start } = params;

  const linesByPage = new Map<number, string[]>();
  const distinctPages = new Set<number>();
  let confidenceSum = 0;
  let confidenceCount = 0;

  for (const block of blocks) {
    const page =
      typeof block.Page === 'number' && Number.isFinite(block.Page) && block.Page >= 1
        ? Math.floor(block.Page)
        : 1;
    distinctPages.add(page);

    if (block.BlockType !== 'LINE') {
      continue;
    }

    const text = block.Text?.trim();
    if (!text) {
      continue;
    }

    if (typeof block.Confidence === 'number' && Number.isFinite(block.Confidence)) {
      confidenceSum += block.Confidence;
      confidenceCount += 1;
    }

    const pageLines = linesByPage.get(page);
    if (pageLines) {
      pageLines.push(text);
    } else {
      linesByPage.set(page, [text]);
    }
  }

  const sortedPages = Array.from(linesByPage.keys()).sort((a, b) => a - b);
  let extractedText = '';
  if (sortedPages.length === 1) {
    extractedText = (linesByPage.get(sortedPages[0]) ?? []).join('\n');
  } else if (sortedPages.length > 1) {
    extractedText = sortedPages
      .map((page) => `--- Page ${page} ---\n${(linesByPage.get(page) ?? []).join('\n')}`)
      .join('\n\n');
  }

  if (extractedText.trim().length === 0) {
    throw new TextractServiceError(422, 'No readable text could be extracted from the document.');
  }

  const pageCount =
    typeof documentMetadata?.Pages === 'number' &&
    Number.isFinite(documentMetadata.Pages) &&
    documentMetadata.Pages > 0
      ? Math.floor(documentMetadata.Pages)
      : Math.max(blocks.length > 0 ? 1 : 0, distinctPages.size);

  const ocrConfidence =
    confidenceCount > 0 ? Math.round((confidenceSum / confidenceCount) * 100) / 100 : 0;

  return {
    extractedText,
    mode,
    pageCount,
    ocrConfidence,
    textractMs: computeElapsedMs(start),
  };
}

async function runAsyncTextDetection(params: {
  client: TextractClient;
  bucket: string;
  s3Key: string;
  timeoutMs: number;
  pollIntervalMs: number;
  start: number;
}): Promise<TextractExtractionResult> {
  const { client, bucket, s3Key, timeoutMs, pollIntervalMs, start } = params;

  let jobId: string | undefined;
  try {
    const startResponse = await client.send(
      new StartDocumentTextDetectionCommand({
        DocumentLocation: {
          S3Object: {
            Bucket: bucket,
            Name: s3Key,
          },
        },
      })
    );
    jobId = startResponse.JobId;
  } catch (err) {
    throw mapTextractError(err, 'Failed to start asynchronous Textract job');
  }

  if (!jobId) {
    throw new TextractServiceError(
      502,
      'Amazon Textract did not return a JobId for asynchronous text detection.'
    );
  }

  let completedResponse: GetDocumentTextDetectionCommandOutput | undefined;

  while (true) {
    if (performance.now() - start > timeoutMs) {
      throw new TextractServiceError(
        504,
        `Amazon Textract asynchronous job timed out after ${timeoutMs}ms.`,
        `JobId: ${jobId}`
      );
    }

    let pollResponse: GetDocumentTextDetectionCommandOutput;
    try {
      pollResponse = await client.send(
        new GetDocumentTextDetectionCommand({
          JobId: jobId,
        })
      );
    } catch (err) {
      throw mapTextractError(err, 'Failed to poll asynchronous Textract job');
    }

    const jobStatus = pollResponse.JobStatus;
    if (jobStatus === 'SUCCEEDED' || jobStatus === 'PARTIAL_SUCCESS') {
      completedResponse = pollResponse;
      break;
    }

    if (jobStatus === 'FAILED') {
      throw new TextractServiceError(
        502,
        pollResponse.StatusMessage || 'Textract async job failed.',
        `JobId: ${jobId}`
      );
    }

    if (jobStatus !== 'IN_PROGRESS') {
      throw new TextractServiceError(
        502,
        pollResponse.StatusMessage || `Unexpected Textract async job status: ${String(jobStatus)}`,
        `JobId: ${jobId}`
      );
    }

    const remainingMs = timeoutMs - (performance.now() - start);
    if (remainingMs <= 0) {
      throw new TextractServiceError(
        504,
        `Amazon Textract asynchronous job timed out after ${timeoutMs}ms.`,
        `JobId: ${jobId}`
      );
    }

    await sleep(Math.min(Math.max(0, pollIntervalMs), remainingMs));

    if (performance.now() - start >= timeoutMs) {
      throw new TextractServiceError(
        504,
        `Amazon Textract asynchronous job timed out after ${timeoutMs}ms.`,
        `JobId: ${jobId}`
      );
    }
  }

  const allBlocks: Block[] = [];
  if (completedResponse.Blocks) {
    allBlocks.push(...completedResponse.Blocks);
  }

  let documentMetadata: DocumentMetadata | undefined = completedResponse.DocumentMetadata;
  let nextToken = completedResponse.NextToken;

  while (nextToken) {
    if (performance.now() - start > timeoutMs) {
      throw new TextractServiceError(
        504,
        `Amazon Textract result pagination timed out after ${timeoutMs}ms.`,
        `JobId: ${jobId}`
      );
    }

    let pageResponse: GetDocumentTextDetectionCommandOutput;
    try {
      pageResponse = await client.send(
        new GetDocumentTextDetectionCommand({
          JobId: jobId,
          NextToken: nextToken,
        })
      );
    } catch (err) {
      throw mapTextractError(err, 'Failed to paginate asynchronous Textract results');
    }

    if (pageResponse.Blocks) {
      allBlocks.push(...pageResponse.Blocks);
    }
    if (!documentMetadata?.Pages && pageResponse.DocumentMetadata?.Pages) {
      documentMetadata = pageResponse.DocumentMetadata;
    }

    nextToken = pageResponse.NextToken;
  }

  if (completedResponse.JobStatus === 'PARTIAL_SUCCESS' && allBlocks.length === 0) {
    throw new TextractServiceError(
      502,
      completedResponse.StatusMessage || 'Textract async job partially failed with no blocks.',
      `JobId: ${jobId}`
    );
  }

  return buildExtractionResult({
    blocks: allBlocks,
    documentMetadata,
    mode: 'async',
    start,
  });
}

export async function extractDocumentText(
  params: ExtractDocumentTextParams
): Promise<TextractExtractionResult> {
  const bucket = params.bucket.trim();
  const s3Key = params.s3Key.trim();

  if (!bucket || !s3Key) {
    throw new TextractServiceError(400, 'Bucket and S3 key are required for Textract extraction.');
  }

  const timeoutMs =
    typeof params.timeoutMs === 'number' && Number.isFinite(params.timeoutMs)
      ? Math.max(0, params.timeoutMs)
      : DEFAULT_TIMEOUT_MS;
  const pollIntervalMs =
    typeof params.pollIntervalMs === 'number' && Number.isFinite(params.pollIntervalMs)
      ? Math.max(0, params.pollIntervalMs)
      : DEFAULT_POLL_INTERVAL_MS;

  const client = params.textractClient ?? getTextractClient(params.region);
  const start = performance.now();

  let syncResponse: DetectDocumentTextCommandOutput;
  try {
    syncResponse = await client.send(
      new DetectDocumentTextCommand({
        Document: {
          S3Object: {
            Bucket: bucket,
            Name: s3Key,
          },
        },
      })
    );
  } catch (err) {
    if (isUnsupportedDocumentException(err)) {
      return runAsyncTextDetection({
        client,
        bucket,
        s3Key,
        timeoutMs,
        pollIntervalMs,
        start,
      });
    }

    throw mapTextractError(err, 'Failed to detect document text');
  }

  return buildExtractionResult({
    blocks: syncResponse.Blocks ?? [],
    documentMetadata: syncResponse.DocumentMetadata,
    mode: 'sync',
    start,
  });
}
