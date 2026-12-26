'use client';

import {
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import {
  AlertCircle,
  FileImage,
  FileText,
  Upload,
  X,
} from 'lucide-react';
import {
  ALLOWED_MIME_TYPES,
  MAX_FILE_SIZE_BYTES,
  isAllowedMimeType,
} from '@/types';

export interface FileUploaderProps {
  selectedFile: File | null;
  customPrompt: string;
  disabled: boolean;
  canSubmit: boolean;
  onFileSelect: (file: File | null) => void;
  onCustomPromptChange: (value: string) => void;
  onSubmit: () => void;
  onClear: () => void;
}

const PROMPT_PRESETS = [
  {
    id: 'topics',
    label: 'Top Repeated Topics',
    prompt:
      'Identify the most frequently repeated exam topics, estimate their relative weightage across questions, and summarize what students must master first.',
  },
  {
    id: 'viva',
    label: '5 Viva Questions',
    prompt:
      'Generate 5 sharp oral viva-voce questions based on this exam paper, including concise expected conceptual angles for each.',
  },
  {
    id: 'formulas',
    label: 'Key Formulas & Derivations',
    prompt:
      'Extract and highlight the core mathematical formulas, theorems, laws, and step-by-step derivations tested in this paper.',
  },
] as const;

function inferMimeFromFilename(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return '';
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatMimeTag(mime: string): string {
  switch (mime) {
    case 'application/pdf':
      return 'PDF';
    case 'image/png':
      return 'PNG';
    case 'image/jpeg':
      return 'JPEG';
    default:
      return mime || 'File';
  }
}

export function FileUploader({
  selectedFile,
  customPrompt,
  disabled,
  canSubmit,
  onFileSelect,
  onCustomPromptChange,
  onSubmit,
  onClear,
}: FileUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  function validateAndSelect(rawFile: File | null | undefined) {
    if (!rawFile) return;

    const candidateMime = rawFile.type || inferMimeFromFilename(rawFile.name);

    if (!isAllowedMimeType(candidateMime)) {
      setValidationError(
        'Unsupported file type — select a PDF, PNG, or JPEG file'
      );
      return;
    }

    if (rawFile.size <= 0) {
      setValidationError('Selected file is empty');
      return;
    }

    if (rawFile.size > MAX_FILE_SIZE_BYTES) {
      setValidationError(
        `File exceeds 10 MB limit (${formatFileSize(rawFile.size)})`
      );
      return;
    }

    const normalizedFile =
      rawFile.type === candidateMime
        ? rawFile
        : new File([rawFile], rawFile.name, {
            type: candidateMime,
            lastModified: rawFile.lastModified,
          });

    setValidationError(null);
    onFileSelect(normalizedFile);
  }

  function openFileDialog() {
    if (disabled) return;
    fileInputRef.current?.click();
  }

  function handleInputChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    validateAndSelect(file);
    event.target.value = '';
  }

  function handleDragEnter(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!disabled) {
      setIsDragging(true);
    }
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!disabled && !isDragging) {
      setIsDragging(true);
    }
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setIsDragging(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    if (disabled) return;
    const file = event.dataTransfer.files?.[0];
    validateAndSelect(file);
  }

  function handleDropzoneKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (disabled) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openFileDialog();
    }
  }

  function handleRemoveFile() {
    setValidationError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    onFileSelect(null);
  }

  function handleClearAll() {
    setValidationError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    onClear();
  }

  const hasContent = Boolean(selectedFile || customPrompt.trim().length > 0);
  const selectedMime = selectedFile
    ? selectedFile.type || inferMimeFromFilename(selectedFile.name)
    : '';

  return (
    <section
      aria-label="Question paper upload"
      className="bg-white rounded-xl border border-neutral-900/[0.08] shadow-[0_1px_2px_rgba(0,0,0,0.04)] p-5"
    >
      <div className="flex items-center justify-between gap-2 mb-4">
        <h2 className="text-[15px] font-medium text-[#171717]">
          Question paper
        </h2>
        <span className="text-xs font-mono text-[#737373]">
          PDF, PNG, JPEG · max 10 MB
        </span>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept={ALLOWED_MIME_TYPES.join(',')}
        onChange={handleInputChange}
        disabled={disabled}
        tabIndex={-1}
        className="sr-only"
      />

      <div
        role={selectedFile ? undefined : 'button'}
        tabIndex={selectedFile || disabled ? -1 : 0}
        aria-disabled={disabled}
        aria-label={
          selectedFile ? undefined : 'Select or drop a question paper file'
        }
        onClick={selectedFile ? undefined : openFileDialog}
        onKeyDown={selectedFile ? undefined : handleDropzoneKeyDown}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`rounded-lg border border-dashed transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isDragging
            ? 'border-[#b45309] bg-[#fffbeb]/60'
            : validationError
              ? 'border-[#dc2626]/50 bg-[#fafafa]'
              : 'border-neutral-900/[0.16] bg-[#fafafa] hover:border-neutral-900/[0.28]'
        } ${disabled ? 'opacity-60 cursor-not-allowed' : selectedFile ? '' : 'cursor-pointer'}`}
      >
        {selectedFile ? (
          <div className="p-4">
            <div className="flex items-center justify-between gap-3 rounded-lg bg-white border border-neutral-900/[0.08] p-4">
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#f4f4f5] border border-neutral-900/[0.08] text-[#525252]">
                  {selectedMime === 'application/pdf' ? (
                    <FileText size={18} strokeWidth={1.5} />
                  ) : (
                    <FileImage size={18} strokeWidth={1.5} />
                  )}
                </span>
                <div className="min-w-0">
                  <p
                    className="text-sm font-medium text-[#171717] truncate"
                    title={selectedFile.name}
                  >
                    {selectedFile.name}
                  </p>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="inline-flex items-center rounded bg-[#f4f4f5] border border-neutral-900/[0.08] px-2 leading-5 text-xs font-mono text-[#525252]">
                      {formatMimeTag(selectedMime)}
                    </span>
                    <span className="text-xs font-mono tabular-nums text-[#737373]">
                      {formatFileSize(selectedFile.size)}
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleRemoveFile}
                disabled={disabled}
                className="inline-flex items-center gap-1 h-8 px-3 shrink-0 rounded-lg border border-neutral-900/[0.08] bg-[#fafafa] text-xs font-medium text-[#525252] hover:bg-[#f4f4f5] hover:text-[#171717] hover:border-neutral-900/[0.16] disabled:opacity-45 transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer disabled:cursor-not-allowed"
              >
                <X size={16} strokeWidth={1.5} className="text-[#737373]" />
                <span>Remove</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="px-4 py-6 flex flex-col items-center justify-center text-center gap-2">
            <span
              className={`flex h-10 w-10 items-center justify-center rounded-lg border transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isDragging
                  ? 'bg-[#fffbeb] border-[#b45309]/30 text-[#b45309]'
                  : 'bg-white border-neutral-900/[0.08] text-[#525252]'
              }`}
              aria-hidden="true"
            >
              <Upload size={18} strokeWidth={1.5} />
            </span>
            <p className="text-sm font-medium text-[#171717]">
              Drop a question paper here or click to browse
            </p>
            <p className="text-xs text-[#737373]">
              Single or multi-page PDF, or scanned PNG / JPEG
            </p>
          </div>
        )}
      </div>

      {validationError && (
        <div
          role="alert"
          className="mt-2 flex items-center gap-2 text-xs text-[#dc2626]"
        >
          <AlertCircle size={16} strokeWidth={1.5} className="shrink-0" />
          <span>{validationError}</span>
        </div>
      )}

      <div className="mt-5">
        <div className="flex items-center justify-between gap-2 mb-2">
          <label
            htmlFor="custom-prompt-input"
            className="text-sm font-medium text-[#171717]"
          >
            Focus instructions
          </label>
          <span className="text-xs text-[#737373]">Optional</span>
        </div>

        <div className="flex flex-wrap gap-2 mb-3">
          {PROMPT_PRESETS.map((preset) => {
            const isActive = customPrompt.trim() === preset.prompt;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={disabled}
                aria-pressed={isActive}
                onClick={() => onCustomPromptChange(preset.prompt)}
                className={`h-8 px-3 rounded-lg border text-xs font-medium transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  isActive
                    ? 'border-[#b45309] text-[#9a3412] bg-[#fffbeb]'
                    : 'border-neutral-900/[0.08] text-[#525252] bg-[#fafafa] hover:border-neutral-900/[0.16] hover:text-[#171717] hover:bg-[#f4f4f5]'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <textarea
          id="custom-prompt-input"
          rows={3}
          value={customPrompt}
          onChange={(event) => onCustomPromptChange(event.target.value)}
          disabled={disabled}
          placeholder="Specify topics to prioritize, viva focus areas, or derivation constraints"
          className="w-full rounded-lg bg-[#fafafa] border border-neutral-900/[0.08] px-3 py-2 text-sm text-[#171717] placeholder:text-[#737373] focus:bg-white focus:border-[#b45309] focus:outline-none disabled:opacity-50 resize-y transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]"
        />
      </div>

      <div className="mt-5 flex items-center gap-3">
        <button
          type="button"
          onClick={onSubmit}
          disabled={disabled || !canSubmit}
          className="h-10 px-4 rounded-lg bg-[#171717] text-white text-sm font-medium hover:bg-[#262626] disabled:opacity-45 transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer disabled:cursor-not-allowed"
        >
          Analyze paper
        </button>

        {hasContent && (
          <button
            type="button"
            onClick={handleClearAll}
            disabled={disabled}
            className="h-10 px-4 rounded-lg bg-[#f4f4f5] text-[#171717] border border-neutral-900/[0.08] text-sm font-medium hover:bg-neutral-200/70 disabled:opacity-45 transition-colors duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer disabled:cursor-not-allowed"
          >
            Clear
          </button>
        )}
      </div>
    </section>
  );
}
