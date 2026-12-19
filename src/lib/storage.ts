import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { auth, storage } from './firebase';

export type StorageUploadKind =
  | 'avatar'
  | 'portfolio'
  | 'service'
  | 'deliverable'
  | 'attachment'
  | 'ad_banner';

export interface StorageUploadResult {
  downloadUrl: string;
  storagePath: string;
  fileName: string;
  contentType: string;
  size: number;
}

const IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const DOCUMENT_MIME_TYPES = new Set([
  'application/pdf',
  'application/zip',
  'application/x-zip-compressed',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/csv',
  'text/markdown',
]);

const BLOCKED_EXTENSIONS = new Set([
  'html',
  'htm',
  'svg',
  'js',
  'mjs',
  'cjs',
  'exe',
  'bat',
  'cmd',
  'sh',
  'php',
  'py',
  'rb',
  'msi',
  'dll',
]);

const KIND_CONFIG: Record<
  StorageUploadKind,
  { folder: string; maxBytes: number; imagesOnly: boolean; accept: string }
> = {
  avatar: {
    folder: 'avatars',
    maxBytes: 5 * 1024 * 1024,
    imagesOnly: true,
    accept: 'image/jpeg,image/png,image/webp,image/gif',
  },
  service: {
    folder: 'services',
    maxBytes: 5 * 1024 * 1024,
    imagesOnly: true,
    accept: 'image/jpeg,image/png,image/webp,image/gif',
  },
  ad_banner: {
    folder: 'ads',
    maxBytes: 5 * 1024 * 1024,
    imagesOnly: true,
    accept: 'image/jpeg,image/png,image/webp,image/gif',
  },
  portfolio: {
    folder: 'portfolios',
    maxBytes: 10 * 1024 * 1024,
    imagesOnly: false,
    accept: 'image/*,.pdf,.zip,.doc,.docx,.ppt,.pptx,.txt,.md',
  },
  deliverable: {
    folder: 'deliverables',
    maxBytes: 15 * 1024 * 1024,
    imagesOnly: false,
    accept: 'image/*,.pdf,.zip,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.md',
  },
  attachment: {
    folder: 'attachments',
    maxBytes: 15 * 1024 * 1024,
    imagesOnly: false,
    accept: 'image/*,.pdf,.zip,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.md',
  },
};

export function getAcceptForUploadKind(kind: StorageUploadKind): string {
  return KIND_CONFIG[kind].accept;
}

function sanitizeFileName(rawName: string): string {
  const dotIdx = rawName.lastIndexOf('.');
  const base = dotIdx > 0 ? rawName.slice(0, dotIdx) : rawName;
  const ext = dotIdx > 0 ? rawName.slice(dotIdx).toLowerCase().replace(/[^a-z0-9.]/g, '') : '';
  const cleanBase = base.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 28) || 'file';
  return `${cleanBase}${ext.slice(0, 10)}`;
}

function mapStorageError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  if (code === 'storage/unauthorized') {
    return 'Upload permission denied. Ensure your account is email-verified and Storage rules are deployed.';
  }
  if (code === 'storage/canceled') {
    return 'Upload cancelled.';
  }
  if (code === 'storage/quota-exceeded') {
    return 'Firebase Storage quota exceeded. Please contact support or upgrade your Storage plan.';
  }
  if (code === 'storage/retry-limit-exceeded') {
    return 'Upload timed out due to network issues. Please try again.';
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'File upload failed. Please try again.';
}

export async function uploadFileToStorage(params: {
  file: File;
  kind: StorageUploadKind;
  onProgress?: (percent: number) => void;
}): Promise<StorageUploadResult> {
  const { file, kind, onProgress } = params;
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to upload files.');
  }
  if (!user.emailVerified) {
    throw new Error('Please verify your email address before uploading files.');
  }

  const cfg = KIND_CONFIG[kind];
  if (file.size <= 0) {
    throw new Error('The selected file is empty.');
  }
  if (file.size > cfg.maxBytes) {
    const maxMb = Math.round(cfg.maxBytes / (1024 * 1024));
    throw new Error(`File exceeds the ${maxMb} MB maximum size limit.`);
  }

  const ext = file.name.includes('.') ? file.name.split('.').pop()?.toLowerCase() || '' : '';
  if (BLOCKED_EXTENSIONS.has(ext)) {
    throw new Error('Executable, HTML, and SVG files are blocked for security.');
  }

  const mime = (file.type || '').toLowerCase();
  if (cfg.imagesOnly) {
    if (!IMAGE_MIME_TYPES.has(mime)) {
      throw new Error('Please select a valid image file (JPG, PNG, WEBP, or GIF).');
    }
  } else if (mime && !IMAGE_MIME_TYPES.has(mime) && !DOCUMENT_MIME_TYPES.has(mime)) {
    throw new Error('Unsupported file format. Upload an image, PDF, Office document, CSV, TXT, or ZIP archive.');
  }

  const safeName = sanitizeFileName(file.name);
  const storagePath = `uploads/${user.uid}/${cfg.folder}/${Date.now()}_${safeName}`;
  const storageRef = ref(storage, storagePath);

  return new Promise<StorageUploadResult>((resolve, reject) => {
    const task = uploadBytesResumable(storageRef, file, {
      contentType: file.type || 'application/octet-stream',
    });

    task.on(
      'state_changed',
      (snapshot) => {
        if (snapshot.totalBytes > 0 && onProgress) {
          onProgress(Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
        }
      },
      (error) => {
        reject(new Error(mapStorageError(error)));
      },
      async () => {
        try {
          const downloadUrl = await getDownloadURL(task.snapshot.ref);
          resolve({
            downloadUrl,
            storagePath,
            fileName: file.name,
            contentType: file.type || 'application/octet-stream',
            size: file.size,
          });
        } catch (urlErr) {
          reject(new Error(mapStorageError(urlErr)));
        }
      },
    );
  });
}
