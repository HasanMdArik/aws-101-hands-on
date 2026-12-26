'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, RotateCcw } from 'lucide-react';
import type { AnalyzeResponse, TopicWeight } from '@/types';

export interface ResultsViewProps {
  result: AnalyzeResponse;
  onReset: () => void;
}

type CopySlot = 'uploadKey' | 'archiveKey' | 'questions' | 'ocrText';

function clampPercent(value: number): number {
  return Math.max(8, Math.min(100, Math.round(value)));
}

function parseTopicWeightPercent(frequencyOrWeight: string): number {
  const raw = frequencyOrWeight.trim();
  if (!raw) {
    return 50;
  }

  const rangePercentMatch = raw.match(
    /(\d+(?:\.\d+)?)\s*(?:-|–|—|to)\s*(\d+(?:\.\d+)?)\s*%/i,
  );
  if (rangePercentMatch) {
    const low = Number.parseFloat(rangePercentMatch[1]);
    const high = Number.parseFloat(rangePercentMatch[2]);
    if (Number.isFinite(low) && Number.isFinite(high)) {
      return clampPercent((low + high) / 2);
    }
  }

  const singlePercentMatch = raw.match(/(\d+(?:\.\d+)?)\s*%/);
  if (singlePercentMatch) {
    const parsed = Number.parseFloat(singlePercentMatch[1]);
    if (Number.isFinite(parsed)) {
      return clampPercent(parsed);
    }
  }

  const ratioMatch = raw.match(/(\d+(?:\.\d+)?)\s*(?:\/|\bof\b)\s*(\d+(?:\.\d+)?)/i);
  if (ratioMatch) {
    const numerator = Number.parseFloat(ratioMatch[1]);
    const denominator = Number.parseFloat(ratioMatch[2]);
    if (Number.isFinite(numerator) && Number.isFinite(denominator) && denominator > 0) {
      return clampPercent((numerator / denominator) * 100);
    }
  }

  const normalized = raw.toLowerCase();
  if (/\b(very\s+high|dominant|primary|major|high)\b/.test(normalized)) {
    return 85;
  }
  if (/\b(moderate|medium|secondary)\b/.test(normalized)) {
    return 55;
  }
  if (/\b(minor|low|occasional)\b/.test(normalized)) {
    return 30;
  }

  return 50;
}

function formatTopicCount(count: number): string {
  return count === 1 ? '1 topic' : `${count} topics`;
}

export function ResultsView({ result, onReset }: ResultsViewProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [copiedSlot, setCopiedSlot] = useState<CopySlot | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopy = async (slot: CopySlot, text: string) => {
    if (!text) {
      return;
    }

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }

      setCopiedSlot(slot);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopiedSlot((current) => (current === slot ? null : current));
      }, 1800);
    } catch {
      // Clipboard API unavailable in restricted context
    }
  };

  const { telemetry } = result;
  const totalTokens = telemetry.inputTokens + telemetry.outputTokens;
  const formattedQuestions = result.likelyQuestions
    .map((question, index) => `${String(index + 1).padStart(2, '0')}. ${question}`)
    .join('\n');

  const telemetryRows: Array<{ label: string; value: string; fullWidth?: boolean }> = [
    { label: 'Request ID', value: telemetry.requestId, fullWidth: true },
    { label: 'AWS Region', value: telemetry.region },
    { label: 'Textract mode', value: telemetry.textractMode },
    { label: 'Page count', value: String(telemetry.pageCount) },
    { label: 'OCR confidence', value: `${telemetry.ocrConfidence.toFixed(1)}%` },
    {
      label: 'Extracted characters',
      value: telemetry.extractedCharCount.toLocaleString(),
    },
    { label: 'Bedrock model', value: telemetry.modelId },
    {
      label: 'Input / output tokens',
      value: `${telemetry.inputTokens.toLocaleString()} / ${telemetry.outputTokens.toLocaleString()}`,
    },
    {
      label: 'Textract latency',
      value: `${telemetry.textractMs.toLocaleString()} ms`,
    },
    {
      label: 'Bedrock latency',
      value: `${telemetry.bedrockMs.toLocaleString()} ms`,
    },
    {
      label: 'Total Lambda latency',
      value: `${telemetry.totalMs.toLocaleString()} ms`,
    },
    { label: 'S3 upload object', value: telemetry.s3Key, fullWidth: true },
    { label: 'S3 result archive', value: telemetry.resultS3Key, fullWidth: true },
  ];

  return (
    <div className="space-y-6">
      {/* Summary Header Card */}
      <section className="bg-white rounded-xl border border-neutral-900/[0.08] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-6">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs text-[#737373]">Exam analysis report</p>
            <h2 className="mt-1 text-[24px] leading-[1.2] font-medium text-[#171717]">
              {result.subjectGuess || 'Unclassified exam paper'}
            </h2>
          </div>

          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-[#f4f4f5] text-[#171717] text-sm font-medium border border-neutral-900/[0.08] hover:bg-neutral-200/70 hover:border-neutral-900/[0.16] transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] shrink-0 cursor-pointer"
          >
            <RotateCcw size={16} strokeWidth={1.5} className="text-[#525252]" />
            <span>Analyze another paper</span>
          </button>
        </div>

        {/* Compact 4-stat metric strip */}
        <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 rounded-lg border border-neutral-900/[0.08] overflow-hidden bg-neutral-900/[0.08] gap-px">
          <div className="bg-white px-4 py-3">
            <div className="text-xs text-[#737373]">Pages</div>
            <div className="mt-1 text-[18px] leading-[1.3] font-medium font-mono tabular-nums text-[#171717]">
              {telemetry.pageCount}
            </div>
          </div>
          <div className="bg-white px-4 py-3">
            <div className="text-xs text-[#737373]">OCR confidence</div>
            <div className="mt-1 text-[18px] leading-[1.3] font-medium font-mono tabular-nums text-[#171717]">
              {telemetry.ocrConfidence.toFixed(1)}%
            </div>
          </div>
          <div className="bg-white px-4 py-3">
            <div className="text-xs text-[#737373]">Total latency</div>
            <div className="mt-1 text-[18px] leading-[1.3] font-medium font-mono tabular-nums text-[#171717]">
              {(telemetry.totalMs / 1000).toFixed(2)} s
            </div>
          </div>
          <div className="bg-white px-4 py-3">
            <div className="text-xs text-[#737373]">Tokens</div>
            <div className="mt-1 text-[18px] leading-[1.3] font-medium font-mono tabular-nums text-[#171717]">
              {totalTokens.toLocaleString()}
            </div>
          </div>
        </div>

        {/* S3 Object Keys strip */}
        <div className="mt-4 bg-[#fafafa] rounded-lg border border-neutral-900/[0.08] p-3 space-y-2">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-xs text-[#737373] w-24 shrink-0">Upload key</span>
            <code
              className="flex-1 min-w-0 truncate font-mono text-xs text-[#525252]"
              title={telemetry.s3Key}
            >
              {telemetry.s3Key}
            </code>
            <button
              type="button"
              onClick={() => void handleCopy('uploadKey', telemetry.s3Key)}
              className="inline-flex items-center gap-1 h-8 px-2 rounded text-xs text-[#525252] hover:text-[#171717] hover:bg-neutral-200/70 transition-colors duration-150 shrink-0 cursor-pointer"
              aria-label="Copy upload key"
            >
              {copiedSlot === 'uploadKey' ? (
                <>
                  <Check size={16} strokeWidth={1.5} className="text-[#16a34a]" />
                  <span className="text-[#16a34a]">Copied</span>
                </>
              ) : (
                <>
                  <Copy size={16} strokeWidth={1.5} className="text-[#737373]" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>

          <div className="border-t border-neutral-900/[0.08] pt-2 flex items-center gap-3 min-w-0">
            <span className="text-xs text-[#737373] w-24 shrink-0">Archive key</span>
            <code
              className="flex-1 min-w-0 truncate font-mono text-xs text-[#525252]"
              title={telemetry.resultS3Key}
            >
              {telemetry.resultS3Key}
            </code>
            <button
              type="button"
              onClick={() => void handleCopy('archiveKey', telemetry.resultS3Key)}
              className="inline-flex items-center gap-1 h-8 px-2 rounded text-xs text-[#525252] hover:text-[#171717] hover:bg-neutral-200/70 transition-colors duration-150 shrink-0 cursor-pointer"
              aria-label="Copy archive key"
            >
              {copiedSlot === 'archiveKey' ? (
                <>
                  <Check size={16} strokeWidth={1.5} className="text-[#16a34a]" />
                  <span className="text-[#16a34a]">Copied</span>
                </>
              ) : (
                <>
                  <Copy size={16} strokeWidth={1.5} className="text-[#737373]" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
        </div>
      </section>

      {/* Topic Weightage Card */}
      <section className="bg-white rounded-xl border border-neutral-900/[0.08] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-6">
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-neutral-900/[0.08]">
          <h3 className="text-[15px] font-medium text-[#171717]">Topic weightage</h3>
          <span className="text-xs font-mono tabular-nums text-[#737373]">
            {formatTopicCount(result.topTopics.length)}
          </span>
        </div>

        {result.topTopics.length === 0 ? (
          <p className="pt-4 text-sm text-[#737373]">No topic weights returned for this paper</p>
        ) : (
          <ol className="divide-y divide-neutral-900/[0.08]">
            {result.topTopics.map((topic: TopicWeight, index: number) => {
              const isLead = index === 0;
              const widthPercent = parseTopicWeightPercent(topic.frequencyOrWeight);
              const rankLabel = String(index + 1).padStart(2, '0');

              return (
                <li key={`${topic.topic}-${index}`} className="py-4 last:pb-0">
                  <div className="flex items-baseline justify-between gap-4">
                    <div className="flex items-baseline gap-3 min-w-0">
                      <span
                        className={`font-mono tabular-nums text-xs shrink-0 ${
                          isLead ? 'text-[#9a3412]' : 'text-[#737373]'
                        }`}
                      >
                        {rankLabel}
                      </span>
                      <span className="text-[15px] leading-[1.4] font-medium text-[#171717]">
                        {topic.topic}
                      </span>
                    </div>

                    <span
                      className={`font-mono tabular-nums text-xs shrink-0 ${
                        isLead
                          ? 'text-[#9a3412] bg-[#fffbeb] border border-[#b45309]/20 rounded px-2 py-1 font-medium'
                          : 'text-[#525252]'
                      }`}
                    >
                      {topic.frequencyOrWeight}
                    </span>
                  </div>

                  <div
                    className="mt-3 h-1.5 w-full rounded-full bg-[#f4f4f5] overflow-hidden"
                    aria-hidden="true"
                  >
                    <div
                      className={`h-full rounded-full transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        isLead ? 'bg-[#b45309]' : 'bg-[#737373]'
                      }`}
                      style={{ width: `${widthPercent}%` }}
                    />
                  </div>

                  <p className="mt-3 text-sm leading-[1.6] text-[#525252]">{topic.summary}</p>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* Asymmetric Two-Part Study Breakdown */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Key Concepts */}
        <section className="xl:col-span-5 bg-white rounded-xl border border-neutral-900/[0.08] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-6">
          <div className="flex items-center justify-between gap-3 pb-4 border-b border-neutral-900/[0.08]">
            <h3 className="text-[15px] font-medium text-[#171717]">Key concepts</h3>
            <span className="text-xs font-mono tabular-nums text-[#737373]">
              {result.keyConcepts.length}
            </span>
          </div>

          {result.keyConcepts.length === 0 ? (
            <p className="pt-4 text-sm text-[#737373]">No key concepts listed</p>
          ) : (
            <ul className="divide-y divide-neutral-900/[0.08]">
              {result.keyConcepts.map((concept: string, index: number) => (
                <li
                  key={`${concept}-${index}`}
                  className="py-3 last:pb-0 flex items-start gap-3 text-[14px] leading-[1.5] text-[#171717]"
                >
                  <span
                    className="mt-2 h-1.5 w-1.5 rounded-full bg-[#737373] shrink-0"
                    aria-hidden="true"
                  />
                  <span>{concept}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Predicted Exam Questions */}
        <section className="xl:col-span-7 bg-white rounded-xl border border-neutral-900/[0.08] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-6">
          <div className="flex items-center justify-between gap-3 pb-4 border-b border-neutral-900/[0.08]">
            <h3 className="text-[15px] font-medium text-[#171717]">
              Predicted exam questions
            </h3>

            {result.likelyQuestions.length > 0 && (
              <button
                type="button"
                onClick={() => void handleCopy('questions', formattedQuestions)}
                className="inline-flex items-center gap-2 h-8 px-3 rounded-lg text-xs font-medium text-[#525252] bg-[#fafafa] border border-neutral-900/[0.08] hover:bg-[#f4f4f5] hover:text-[#171717] hover:border-neutral-900/[0.16] transition-colors duration-150 shrink-0 cursor-pointer"
              >
                {copiedSlot === 'questions' ? (
                  <>
                    <Check size={16} strokeWidth={1.5} className="text-[#16a34a]" />
                    <span className="text-[#16a34a]">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy size={16} strokeWidth={1.5} className="text-[#737373]" />
                    <span>Copy questions</span>
                  </>
                )}
              </button>
            )}
          </div>

          {result.likelyQuestions.length === 0 ? (
            <p className="pt-4 text-sm text-[#737373]">No predicted questions returned</p>
          ) : (
            <ol className="divide-y divide-neutral-900/[0.08]">
              {result.likelyQuestions.map((question: string, index: number) => (
                <li
                  key={`${index}-${question.slice(0, 24)}`}
                  className="py-4 last:pb-0 flex items-baseline gap-3"
                >
                  <span className="font-mono tabular-nums text-xs text-[#737373] shrink-0">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <p className="text-[14px] leading-[1.6] text-[#171717]">{question}</p>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      {/* Collapsible AWS Pipeline Telemetry & Extracted OCR Text Drawer */}
      <section className="bg-white rounded-xl border border-neutral-900/[0.08] shadow-[0_1px_2px_rgba(0,0,0,0.04)] overflow-hidden">
        <button
          type="button"
          onClick={() => setDrawerOpen((prev) => !prev)}
          aria-expanded={drawerOpen}
          className="w-full px-6 py-4 flex items-center justify-between gap-4 text-left hover:bg-[#fafafa] transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer"
        >
          <div className="min-w-0">
            <div className="text-[15px] font-medium text-[#171717]">
              AWS Pipeline Telemetry &amp; Extracted OCR Text
            </div>
            <div className="mt-1 font-mono tabular-nums text-xs text-[#737373] truncate">
              {telemetry.textractMode} · {telemetry.modelId}
            </div>
          </div>

          <ChevronDown
            size={16}
            strokeWidth={1.5}
            className={`text-[#525252] shrink-0 transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              drawerOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {drawerOpen && (
          <div className="border-t border-neutral-900/[0.08] p-6 space-y-6">
            {/* Telemetry Table */}
            <div>
              <h4 className="text-xs font-medium text-[#525252] mb-3">
                Execution telemetry
              </h4>
              <dl className="grid grid-cols-1 md:grid-cols-2 rounded-lg border border-neutral-900/[0.08] overflow-hidden bg-neutral-900/[0.08] gap-px">
                {telemetryRows.map((row) => (
                  <div
                    key={row.label}
                    className={`bg-white px-4 py-3 flex flex-col gap-1 min-w-0 ${
                      row.fullWidth ? 'md:col-span-2' : ''
                    }`}
                  >
                    <dt className="text-xs text-[#737373]">{row.label}</dt>
                    <dd
                      className={`font-mono tabular-nums text-xs break-all ${
                        row.label === 'Textract mode'
                          ? 'text-[#9a3412] font-medium'
                          : 'text-[#171717]'
                      }`}
                    >
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            {/* Raw Extracted OCR Text */}
            <div>
              <div className="flex items-center justify-between gap-4 mb-3">
                <div className="flex items-baseline gap-3">
                  <h4 className="text-xs font-medium text-[#525252]">
                    Extracted OCR text
                  </h4>
                  <span className="text-xs font-mono tabular-nums text-[#737373]">
                    {telemetry.extractedCharCount.toLocaleString()} chars
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopy('ocrText', result.extractedText)}
                  className="inline-flex items-center gap-2 h-8 px-3 rounded-lg text-xs font-medium text-[#525252] bg-[#fafafa] border border-neutral-900/[0.08] hover:bg-[#f4f4f5] hover:text-[#171717] hover:border-neutral-900/[0.16] transition-colors duration-150 shrink-0 cursor-pointer"
                >
                  {copiedSlot === 'ocrText' ? (
                    <>
                      <Check size={16} strokeWidth={1.5} className="text-[#16a34a]" />
                      <span className="text-[#16a34a]">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy size={16} strokeWidth={1.5} className="text-[#737373]" />
                      <span>Copy text</span>
                    </>
                  )}
                </button>
              </div>

              <pre className="max-h-80 overflow-auto rounded-lg bg-[#fafafa] border border-neutral-900/[0.08] p-4 text-xs font-mono leading-relaxed text-[#171717] whitespace-pre-wrap break-words">
                {result.extractedText || 'No text extracted from document'}
              </pre>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
