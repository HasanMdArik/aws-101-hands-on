'use client';

import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  RotateCcw,
} from 'lucide-react';
import type { EndpointSource, HealthState } from '@/types';

export interface EndpointConfigProps {
  open: boolean;
  lambdaUrl: string;
  demoKey: string;
  source: EndpointSource;
  health: HealthState;
  onSave: (lambdaUrl: string, demoKey: string) => void;
  onReset: () => void;
  onTestConnection: () => void;
}

function formatEndpointSource(source: EndpointSource): string {
  switch (source) {
    case 'query':
      return 'Source: query param';
    case 'storage':
      return 'Source: local override';
    case 'env':
      return 'Source: Amplify env';
    case 'unset':
      return 'Source: not set';
  }
}

export function EndpointConfig({
  open,
  lambdaUrl,
  demoKey,
  source,
  health,
  onSave,
  onReset,
  onTestConnection,
}: EndpointConfigProps) {
  const [draftUrl, setDraftUrl] = useState(lambdaUrl);
  const [draftKey, setDraftKey] = useState(demoKey);
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    setDraftUrl(lambdaUrl);
  }, [lambdaUrl]);

  useEffect(() => {
    setDraftKey(demoKey);
  }, [demoKey]);

  if (!open) {
    return null;
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSave(draftUrl.trim(), draftKey.trim());
  }

  const demoKeyRequired =
    health.status === 'connected' && health.data.demoKeyRequired;
  const canTest = lambdaUrl.trim().length > 0 && health.status !== 'checking';

  return (
    <section
      id="endpoint-config-panel"
      aria-label="Endpoint configuration"
      className="w-full max-w-[1440px] mx-auto px-6 lg:px-8 pt-4"
    >
      <div className="bg-white rounded-xl border border-neutral-900/[0.08] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-5">
        <form onSubmit={handleSubmit}>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7">
              <div className="flex items-center justify-between gap-2 mb-2">
                <label
                  htmlFor="lambda-url-input"
                  className="text-sm font-medium text-[#171717]"
                >
                  Lambda Function URL
                </label>
                <span className="text-xs font-mono text-[#737373]">
                  {formatEndpointSource(source)}
                </span>
              </div>
              <input
                id="lambda-url-input"
                type="url"
                value={draftUrl}
                onChange={(event) => setDraftUrl(event.target.value)}
                placeholder="https://<id>.lambda-url.ap-southeast-1.on.aws"
                autoComplete="off"
                spellCheck={false}
                className="w-full h-10 px-3 rounded-lg bg-[#fafafa] border border-neutral-900/[0.08] text-sm font-mono text-[#171717] placeholder:text-[#737373] focus:bg-white focus:border-[#b45309] focus:outline-none transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]"
              />
            </div>

            <div className="lg:col-span-5">
              <div className="flex items-center justify-between gap-2 mb-2">
                <label
                  htmlFor="demo-key-input"
                  className="text-sm font-medium text-[#171717]"
                >
                  Demo access key
                </label>
                {demoKeyRequired ? (
                  <span className="inline-flex items-center rounded bg-[#fffbeb] border border-[#b45309]/25 px-2 leading-5 text-xs font-medium text-[#9a3412]">
                    Server requires x-demo-key
                  </span>
                ) : (
                  <span className="text-xs text-[#737373]">Optional</span>
                )}
              </div>
              <div className="relative">
                <input
                  id="demo-key-input"
                  type={showKey ? 'text' : 'password'}
                  value={draftKey}
                  onChange={(event) => setDraftKey(event.target.value)}
                  placeholder="Optional x-demo-key header"
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full h-10 pl-3 pr-10 rounded-lg bg-[#fafafa] border border-neutral-900/[0.08] text-sm font-mono text-[#171717] placeholder:text-[#737373] focus:bg-white focus:border-[#b45309] focus:outline-none transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((prev) => !prev)}
                  aria-label={showKey ? 'Hide demo access key' : 'Show demo access key'}
                  className="absolute right-1 top-1 inline-flex h-8 w-8 items-center justify-center rounded-md text-[#737373] hover:text-[#171717] hover:bg-[#f4f4f5] transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer"
                >
                  {showKey ? (
                    <EyeOff size={16} strokeWidth={1.5} />
                  ) : (
                    <Eye size={16} strokeWidth={1.5} />
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-4 border-t border-neutral-900/[0.08] flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                className="h-10 px-4 rounded-lg bg-[#171717] text-white text-sm font-medium hover:bg-[#262626] transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer"
              >
                Save
              </button>
              <button
                type="button"
                onClick={onTestConnection}
                disabled={!canTest}
                className="h-10 px-4 rounded-lg bg-[#f4f4f5] text-[#171717] border border-neutral-900/[0.08] text-sm font-medium hover:bg-neutral-200/70 disabled:opacity-45 transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer disabled:cursor-not-allowed"
              >
                Test /health
              </button>
              <button
                type="button"
                onClick={onReset}
                className="inline-flex items-center gap-2 h-10 px-3 rounded-lg text-sm font-medium text-[#525252] hover:text-[#171717] hover:bg-[#f4f4f5] transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer"
              >
                <RotateCcw
                  size={16}
                  strokeWidth={1.5}
                  className="text-[#737373]"
                />
                <span>Reset</span>
              </button>
            </div>

            {health.status === 'connected' && (
              <div className="flex items-center gap-2 text-xs font-mono text-[#525252] min-w-0">
                <CheckCircle2
                  size={16}
                  strokeWidth={1.5}
                  className="shrink-0 text-[#16a34a]"
                />
                <span className="truncate">
                  Region: {health.data.region} · Model: {health.data.modelId} ·
                  S3 bucket: {health.data.bucketConfigured ? 'ready' : 'missing'}
                </span>
              </div>
            )}

            {health.status === 'error' && (
              <div
                role="alert"
                className="flex items-center gap-2 text-xs text-[#dc2626] min-w-0"
              >
                <AlertCircle
                  size={16}
                  strokeWidth={1.5}
                  className="shrink-0 text-[#dc2626]"
                />
                <span className="truncate">{health.message}</span>
              </div>
            )}

            {health.status === 'checking' && (
              <span className="text-xs font-mono text-[#9a3412]">
                Checking /health
              </span>
            )}
          </div>
        </form>
      </div>
    </section>
  );
}
