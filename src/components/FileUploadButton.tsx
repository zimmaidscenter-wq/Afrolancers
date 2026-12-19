import React, { useRef, useState } from 'react';
import { Loader2, Upload } from 'lucide-react';
import {
  getAcceptForUploadKind,
  uploadFileToStorage,
  type StorageUploadKind,
  type StorageUploadResult,
} from '../lib/storage';

interface FileUploadButtonProps {
  kind: StorageUploadKind;
  label?: string;
  onUploaded: (result: StorageUploadResult) => void | Promise<void>;
  onError?: (message: string) => void;
  className?: string;
  disabled?: boolean;
}

export const FileUploadButton: React.FC<FileUploadButtonProps> = ({
  kind,
  label = 'Upload File',
  onUploaded,
  onError,
  className = '',
  disabled = false,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [localError, setLocalError] = useState('');

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setLocalError('');
    setUploading(true);
    setProgress(0);
    try {
      const result = await uploadFileToStorage({
        file,
        kind,
        onProgress: setProgress,
      });
      await onUploaded(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed.';
      setLocalError(msg);
      onError?.(msg);
    } finally {
      setUploading(false);
      setProgress(0);
    }
  };

  return (
    <div className="inline-flex flex-col gap-1">
      <input
        ref={inputRef}
        type="file"
        accept={getAcceptForUploadKind(kind)}
        onChange={handleFileChange}
        className="hidden"
      />
      <button
        type="button"
        disabled={disabled || uploading}
        onClick={() => inputRef.current?.click()}
        className={
          className ||
          'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-[#111111] dark:text-white rounded-lg hover:border-[#111111] dark:hover:border-white disabled:opacity-50 whitespace-nowrap'
        }
      >
        {uploading ? (
          <>
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--brand-accent)]" />
            <span>{progress}%</span>
          </>
        ) : (
          <>
            <Upload className="w-3.5 h-3.5 text-[var(--brand-accent)]" />
            <span>{label}</span>
          </>
        )}
      </button>
      {localError && !onError && (
        <span className="text-[11px] text-red-600 dark:text-red-400">{localError}</span>
      )}
    </div>
  );
};
