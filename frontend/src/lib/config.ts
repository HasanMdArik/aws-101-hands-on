import type { EndpointSettings, EndpointSource } from '@/types';

const LAMBDA_URL_STORAGE_KEY = 'cuet_analyzer_lambda_url';
const DEMO_KEY_STORAGE_KEY = 'cuet_analyzer_demo_key';

export function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function readStorageItem(key: string): string {
  if (typeof window === 'undefined') {
    return '';
  }
  try {
    return window.localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function writeStorageItem(key: string, value: string): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    if (value) {
      window.localStorage.setItem(key, value);
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage write errors (e.g. private browsing restrictions).
  }
}

function removeStorageItem(key: string): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage removal errors.
  }
}

function readQueryApiUrl(): string {
  if (typeof window === 'undefined') {
    return '';
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('api');
    if (!raw) {
      return '';
    }
    const normalized = normalizeBaseUrl(raw);
    return normalized && isValidHttpUrl(normalized) ? normalized : '';
  } catch {
    return '';
  }
}

function getEnvLambdaUrl(): string {
  return normalizeBaseUrl(process.env.NEXT_PUBLIC_LAMBDA_URL ?? '');
}

function getEnvDemoKey(): string {
  return (process.env.NEXT_PUBLIC_DEMO_ACCESS_KEY ?? '').trim();
}

export function loadEndpointSettings(): EndpointSettings {
  const queryUrl = readQueryApiUrl();
  const storedUrl = normalizeBaseUrl(readStorageItem(LAMBDA_URL_STORAGE_KEY));
  const envUrl = getEnvLambdaUrl();

  let lambdaUrl = '';
  let source: EndpointSource = 'unset';

  if (queryUrl) {
    lambdaUrl = queryUrl;
    source = 'query';
  } else if (storedUrl) {
    lambdaUrl = storedUrl;
    source = 'storage';
  } else if (envUrl) {
    lambdaUrl = envUrl;
    source = 'env';
  }

  const storedDemoKey = readStorageItem(DEMO_KEY_STORAGE_KEY).trim();
  const demoKey = storedDemoKey || getEnvDemoKey();

  return {
    lambdaUrl,
    demoKey,
    source,
  };
}

export function saveEndpointSettings(
  lambdaUrl: string,
  demoKey: string,
): EndpointSettings {
  const normalizedUrl = normalizeBaseUrl(lambdaUrl);
  const trimmedDemoKey = demoKey.trim();

  writeStorageItem(LAMBDA_URL_STORAGE_KEY, normalizedUrl);
  writeStorageItem(DEMO_KEY_STORAGE_KEY, trimmedDemoKey);

  if (normalizedUrl) {
    return {
      lambdaUrl: normalizedUrl,
      demoKey: trimmedDemoKey || getEnvDemoKey(),
      source: 'storage',
    };
  }

  return loadEndpointSettings();
}

export function resetEndpointSettings(): EndpointSettings {
  removeStorageItem(LAMBDA_URL_STORAGE_KEY);
  removeStorageItem(DEMO_KEY_STORAGE_KEY);
  return loadEndpointSettings();
}
