'use client';

import {
  ChevronDown,
  ChevronUp,
  FileText,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import type { HealthState } from '@/types';

export interface HeaderProps {
  health: HealthState;
  lambdaUrl: string;
  configOpen: boolean;
  onToggleConfig: () => void;
  onRecheckHealth: () => void;
}

function getHealthMeta(health: HealthState): {
  dotClass: string;
  label: string;
  title: string;
} {
  switch (health.status) {
    case 'connected':
      return {
        dotClass: 'bg-[#16a34a]',
        label: 'Connected',
        title: `Region: ${health.data.region} · Model: ${health.data.modelId}`,
      };
    case 'checking':
      return {
        dotClass: 'bg-[#b45309]',
        label: 'Checking',
        title: 'Checking Lambda Function URL health',
      };
    case 'error':
      return {
        dotClass: 'bg-[#dc2626]',
        label: 'Endpoint unreachable',
        title: health.message,
      };
    case 'unconfigured':
      return {
        dotClass: 'bg-[#a3a3a3]',
        label: 'Endpoint not set',
        title: 'Configure a Lambda Function URL to connect',
      };
  }
}

export function Header({
  health,
  lambdaUrl,
  configOpen,
  onToggleConfig,
  onRecheckHealth,
}: HeaderProps) {
  const { dotClass, label, title } = getHealthMeta(health);
  const hasUrl = lambdaUrl.trim().length > 0;

  return (
    <header className="sticky top-0 z-20 h-[60px] bg-white border-b border-neutral-900/[0.08]">
      <div className="max-w-[1440px] h-full mx-auto px-6 lg:px-8 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <span
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#f4f4f5] border border-neutral-900/[0.08] text-[#171717]"
            aria-hidden="true"
          >
            <FileText size={16} strokeWidth={1.5} />
          </span>
          <div className="flex items-baseline gap-3 min-w-0">
            <span className="text-[16px] font-medium text-[#171717] truncate">
              CUET Past Question Analyzer
            </span>
            <span className="hidden sm:inline-block shrink-0 text-xs font-mono text-[#737373]">
              AWS-101 · ap-southeast-1
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div
            role="status"
            aria-live="polite"
            title={title}
            className="flex items-center gap-2 h-9 px-3 rounded-lg bg-[#fafafa] border border-neutral-900/[0.08]"
          >
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`}
              aria-hidden="true"
            />
            <span className="text-xs font-medium text-[#171717] whitespace-nowrap">
              {label}
            </span>
            {health.status === 'connected' && (
              <span className="hidden md:inline-block pl-2 border-l border-neutral-900/[0.08] text-xs font-mono text-[#737373] whitespace-nowrap">
                {health.data.region}
              </span>
            )}
          </div>

          {hasUrl && (
            <button
              type="button"
              onClick={onRecheckHealth}
              disabled={health.status === 'checking'}
              aria-label="Recheck endpoint health"
              title="Recheck endpoint health"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-neutral-900/[0.08] bg-white text-[#525252] hover:border-neutral-900/[0.16] hover:text-[#171717] hover:bg-[#f4f4f5] disabled:opacity-45 transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer disabled:cursor-not-allowed"
            >
              <RefreshCw size={16} strokeWidth={1.5} />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleConfig}
            aria-expanded={configOpen}
            aria-controls="endpoint-config-panel"
            className={`inline-flex items-center gap-2 h-9 px-3 rounded-lg border text-sm font-medium transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer ${
              configOpen
                ? 'bg-[#f4f4f5] border-neutral-900/[0.16] text-[#171717]'
                : 'bg-white border-neutral-900/[0.08] text-[#171717] hover:bg-[#f4f4f5] hover:border-neutral-900/[0.16]'
            }`}
          >
            <SlidersHorizontal
              size={16}
              strokeWidth={1.5}
              className="text-[#525252]"
            />
            <span>Connection</span>
            {configOpen ? (
              <ChevronUp
                size={16}
                strokeWidth={1.5}
                className="text-[#737373]"
              />
            ) : (
              <ChevronDown
                size={16}
                strokeWidth={1.5}
                className="text-[#737373]"
              />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
