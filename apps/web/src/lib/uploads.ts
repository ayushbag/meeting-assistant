import { apiFetch } from '@/lib/api';

export const UPLOAD_PART_SIZE = 8 * 1024 * 1024;

const ALLOWED_EXTENSIONS = [
  '.aac', '.aif', '.aiff', '.avi', '.flac', '.flv', '.m4a', '.m4v',
  '.mkv', '.mov', '.mp3', '.mp4', '.mpeg', '.mpg', '.oga', '.ogg',
  '.opus', '.wav', '.webm', '.wma', '.wmv', '.3gp',
];

export class UploadAbortedError extends Error {
  constructor() {
    super('Upload aborted');
    this.name = 'UploadAbortedError';
  }
}

export type UploadSession = {
  uploadId: string;
  fileKey: string;
};

export type UploadedPart = {
  partNumber: number;
  etag: string;
  size?: number;
};

export type UploadProgress = {
  uploadedBytes: number;
  totalBytes: number;
  currentPart: number;
  totalParts: number;
};

export type UploadController = {
  abort: () => void;
  isAborted: () => boolean;
};

type InitiateUploadResponse = { data: UploadSession };
type PartUrlResponse = { data: { url: string } };
type ListPartsResponse = {
  data: {
    fileKey: string;
    uploadId: string;
    parts: Array<{
      partNumber: number;
      etag: string;
      size?: number | null;
    }>;
  };
};

export function getPartCount(file: File): number {
  return Math.max(1, Math.ceil(file.size / UPLOAD_PART_SIZE));
}

export const MAX_CLIENT_MEETING_DURATION_SECONDS = 18_000;

export function validateRecordingFile(file: File): string | null {
  const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();

  if (!ALLOWED_EXTENSIONS.includes(extension)) {
    return 'Choose an audio or video file with a supported extension.';
  }

  if (!file.type.startsWith('audio/') && !file.type.startsWith('video/')) {
    return 'The browser could not identify this as an audio or video file.';
  }

  if (file.size === 0) {
    return 'Choose a file that is not empty.';
  }

  return null;
}

export async function validateRecordingDuration(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  const media = document.createElement(file.type.startsWith('video/') ? 'video' : 'audio');
  media.preload = 'metadata';
  media.src = url;

  try {
    const duration = await new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Metadata timeout')), 4_000);
      media.onloadedmetadata = () => {
        clearTimeout(timer);
        resolve(media.duration);
      };
      media.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Metadata unavailable'));
      };
    });

    if (!Number.isFinite(duration) || duration <= 0) return null;

    if (duration > MAX_CLIENT_MEETING_DURATION_SECONDS) {
      const limitMinutes = Math.round(MAX_CLIENT_MEETING_DURATION_SECONDS / 60);
      return `This recording is ${Math.round(duration / 60)} minutes long. Choose a recording under ${limitMinutes} minutes.`;
    }

    return null;
  } catch {
    // Duration cannot be read in some browsers; the worker still enforces the cap.
    return null;
  } finally {
    media.removeAttribute('src');
    URL.revokeObjectURL(url);
  }
}

function expectedPartSize(file: File, partNumber: number): number {
  const start = (partNumber - 1) * UPLOAD_PART_SIZE;
  return Math.min(UPLOAD_PART_SIZE, file.size - start);
}

export async function initiateUpload(meetingId: string, file: File): Promise<UploadSession> {
  const response = await apiFetch<InitiateUploadResponse>(
    `/meetings/${meetingId}/uploads/initiate`,
    {
      method: 'POST',
      body: {
        fileName: file.name,
        mimeType: file.type,
      },
    },
  );

  return response.data;
}

async function getPartUploadUrl(
  meetingId: string,
  session: UploadSession,
  partNumber: number,
): Promise<string> {
  const response = await apiFetch<PartUrlResponse>(`/meetings/${meetingId}/uploads/part-url`, {
    method: 'POST',
    body: {
      uploadId: session.uploadId,
      fileKey: session.fileKey,
      partNumber,
    },
  });

  return response.data.url;
}

export async function listUploadedParts(
  meetingId: string,
  session: UploadSession,
): Promise<UploadedPart[]> {
  const query = new URLSearchParams({
    uploadId: session.uploadId,
    fileKey: session.fileKey,
  });
  const response = await apiFetch<ListPartsResponse>(
    `/meetings/${meetingId}/uploads/parts?${query.toString()}`,
  );

  return response.data.parts.map((part) => ({
    partNumber: part.partNumber,
    etag: part.etag,
    size: typeof part.size === 'number' ? part.size : undefined,
  }));
}

function putPart(
  url: string,
  blob: Blob,
  callbacks: {
    onBytes: (loaded: number) => void;
    setActiveXhr: (xhr: XMLHttpRequest | null) => void;
  },
): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    callbacks.setActiveXhr(xhr);
    xhr.open('PUT', url);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        callbacks.onBytes(event.loaded);
      }
    };

    xhr.onload = () => {
      callbacks.setActiveXhr(null);

      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new Error(`Part upload failed with status ${xhr.status}`));
        return;
      }

      const etag = xhr.getResponseHeader('ETag');

      if (!etag) {
        reject(new Error('Storage did not return an ETag for the uploaded part'));
        return;
      }

      resolve(etag);
    };

    xhr.onerror = () => {
      callbacks.setActiveXhr(null);
      reject(new Error('Part upload failed. Check your connection and try again.'));
    };

    xhr.onabort = () => {
      callbacks.setActiveXhr(null);
      reject(new UploadAbortedError());
    };

    xhr.send(blob);
  });
}

export async function uploadRecordingFile({
  meetingId,
  file,
  session,
  onProgress,
  onController,
}: {
  meetingId: string;
  file: File;
  session: UploadSession;
  onProgress: (progress: UploadProgress) => void;
  onController?: (controller: UploadController) => void;
}): Promise<UploadedPart[]> {
  const totalParts = getPartCount(file);
  const existingParts = await listUploadedParts(meetingId, session);
  const completed = new Map<number, UploadedPart>();
  let uploadedBytes = 0;

  for (const part of existingParts) {
    const expected = expectedPartSize(file, part.partNumber);

    if (
      part.partNumber < 1 ||
      part.partNumber > totalParts ||
      (part.size !== undefined && part.size !== expected)
    ) {
      continue;
    }

    completed.set(part.partNumber, { ...part, size: expected });
    uploadedBytes += expected;
  }

  onProgress({
    uploadedBytes,
    totalBytes: file.size,
    currentPart: Math.min(totalParts, completed.size + 1),
    totalParts,
  });

  let aborted = false;
  let activeXhr: XMLHttpRequest | null = null;

  onController?.({
    abort: () => {
      aborted = true;
      activeXhr?.abort();
    },
    isAborted: () => aborted,
  });

  for (let partNumber = 1; partNumber <= totalParts; partNumber += 1) {
    if (aborted) {
      throw new UploadAbortedError();
    }

    if (completed.has(partNumber)) {
      continue;
    }

    const url = await getPartUploadUrl(meetingId, session, partNumber);

    if (aborted) {
      throw new UploadAbortedError();
    }

    const start = (partNumber - 1) * UPLOAD_PART_SIZE;
    const blob = file.slice(start, Math.min(start + UPLOAD_PART_SIZE, file.size));

    const etag = await putPart(url, blob, {
      onBytes: (loaded) => {
        onProgress({
          uploadedBytes: uploadedBytes + loaded,
          totalBytes: file.size,
          currentPart: partNumber,
          totalParts,
        });
      },
      setActiveXhr: (xhr) => {
        activeXhr = xhr;
      },
    });

    uploadedBytes += blob.size;
    completed.set(partNumber, { partNumber, etag, size: blob.size });
    onProgress({
      uploadedBytes,
      totalBytes: file.size,
      currentPart: partNumber,
      totalParts,
    });
  }

  return Array.from(completed.values()).sort((a, b) => a.partNumber - b.partNumber);
}

export async function completeUpload(
  meetingId: string,
  session: UploadSession,
  parts: UploadedPart[],
): Promise<void> {
  await apiFetch(`/meetings/${meetingId}/uploads/complete`, {
    method: 'POST',
    body: {
      uploadId: session.uploadId,
      fileKey: session.fileKey,
      parts: parts.map(({ partNumber, etag }) => ({ partNumber, etag })),
    },
  });
}

export async function abortUpload(meetingId: string, session: UploadSession): Promise<void> {
  await apiFetch(`/meetings/${meetingId}/uploads/abort`, {
    method: 'POST',
    body: {
      uploadId: session.uploadId,
      fileKey: session.fileKey,
    },
  });
}
