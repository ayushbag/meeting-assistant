import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileUp, LoaderCircle, RotateCcw, Square } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';

import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Input,
} from '@repo/ui';

import { StatusTimeline } from '@/components/StatusTimeline';
import { getApiErrorMessage } from '@/lib/api';
import {
  createMeeting,
  getMeetingStatus,
  meetingKeys,
  retryMeeting,
} from '@/lib/meetings';
import {
  abortUpload,
  completeUpload,
  getPartCount,
  initiateUpload,
  UploadAbortedError,
  uploadRecordingFile,
  validateRecordingDuration,
  validateRecordingFile,
  type UploadController,
  type UploadProgress,
  type UploadSession,
} from '@/lib/uploads';

type Phase = 'idle' | 'uploading' | 'processing' | 'succeeded' | 'failed' | 'aborted';

type PendingUpload = {
  title: string;
  description: string;
  file: File;
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  return `${value.toFixed(1)} ${units[unitIndex]}`;
}

export function UploadWizard({
  onUploadSucceeded,
}: {
  onUploadSucceeded?: (meetingId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [meetingId, setMeetingId] = useState<string | null>(null);
  const [hasResumableSession, setHasResumableSession] = useState(false);
  const [isRetryingProcessing, setIsRetryingProcessing] = useState(false);

  const pendingRef = useRef<PendingUpload | null>(null);
  const sessionRef = useRef<UploadSession | null>(null);
  const controllerRef = useRef<UploadController | null>(null);
  const abortRequestedRef = useRef(false);

  const statusQuery = useQuery({
    queryKey: meetingId ? meetingKeys.status(meetingId) : ['meeting-status', 'none'],
    queryFn: () => getMeetingStatus(meetingId as string),
    enabled: meetingId !== null,
    refetchInterval: phase === 'processing' ? 2000 : false,
  });

  useEffect(() => {
    if (phase !== 'processing' || !statusQuery.data || !meetingId) {
      return;
    }

    if (statusQuery.data.meetingStatus === 'COMPLETED') {
      setPhase('succeeded');
      queryClient.invalidateQueries({ queryKey: meetingKeys.all });
      onUploadSucceeded?.(meetingId);
    } else if (statusQuery.data.meetingStatus === 'FAILED') {
      setPhase('failed');
      queryClient.invalidateQueries({ queryKey: meetingKeys.all });
    }
  }, [statusQuery.data, phase, meetingId, onUploadSucceeded, queryClient]);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    setFile(event.target.files?.[0] ?? null);
  };

  const handleUploadError = (uploadError: unknown) => {
    if (uploadError instanceof UploadAbortedError || abortRequestedRef.current) {
      setPhase('aborted');
      setProgress(null);
      setError(null);
      return;
    }

    setPhase('failed');
    setError(getApiErrorMessage(uploadError, 'The upload failed. Please try again.'));
  };

  const finishUpload = async (
    id: string,
    pending: PendingUpload,
    existingSession?: UploadSession,
  ) => {
    const session = existingSession ?? (await initiateUpload(id, pending.file));
    sessionRef.current = session;
    setHasResumableSession(true);
    setMeetingId(id);

    const parts = await uploadRecordingFile({
      meetingId: id,
      file: pending.file,
      session,
      onProgress: setProgress,
      onController: (controller) => {
        controllerRef.current = {
          abort: () => {
            abortRequestedRef.current = true;
            controller.abort();
          },
          isAborted: () => abortRequestedRef.current || controller.isAborted(),
        };
      },
    });

    if (abortRequestedRef.current) {
      throw new UploadAbortedError();
    }

    await completeUpload(id, session, parts);
    controllerRef.current = null;
    setPhase('processing');
    queryClient.invalidateQueries({ queryKey: meetingKeys.all });
  };

  const handleStart = async () => {
    if (!title.trim()) {
      setError('Enter a title for this meeting.');
      return;
    }

    if (!file) {
      setError('Choose an audio or video recording to upload.');
      return;
    }

    const validationError = validateRecordingFile(file);

    if (validationError) {
      setError(validationError);
      return;
    }

    const durationError = await validateRecordingDuration(file);
    if (durationError) {
      setError(durationError);
      return;
    }

    const pending: PendingUpload = {
      title: title.trim(),
      description: description.trim(),
      file,
    };

    pendingRef.current = pending;
    sessionRef.current = null;
    controllerRef.current = null;
    abortRequestedRef.current = false;
    setHasResumableSession(false);
    setError(null);
    setPhase('uploading');
    setProgress({
      uploadedBytes: 0,
      totalBytes: file.size,
      currentPart: 1,
      totalParts: getPartCount(file),
    });

    try {
      const created = await createMeeting({
        title: pending.title,
        description: pending.description || undefined,
      });
      await finishUpload(created.id, pending);
    } catch (uploadError) {
      handleUploadError(uploadError);
    }
  };

  const handleResumeUpload = async () => {
    const pending = pendingRef.current;
    const session = sessionRef.current;
    const id = meetingId;

    if (!pending || !session || !id) {
      await handleStart();
      return;
    }

    abortRequestedRef.current = false;
    setError(null);
    setPhase('uploading');

    try {
      await finishUpload(id, pending, session);
    } catch (uploadError) {
      handleUploadError(uploadError);
    }
  };

  const handleAbort = async () => {
    const session = sessionRef.current;
    const id = meetingId;

    abortRequestedRef.current = true;
    controllerRef.current?.abort();
    controllerRef.current = null;

    if (session && id) {
      try {
        await abortUpload(id, session);
      } catch {
        // Local cancellation is still authoritative even if cleanup fails.
      }
    }

    sessionRef.current = null;
    setHasResumableSession(false);
    setPhase('aborted');
    setProgress(null);
    setError(null);
  };

  const handleRetryProcessing = async () => {
    if (!meetingId) {
      return;
    }

    setIsRetryingProcessing(true);

    try {
      await retryMeeting(meetingId);
      setPhase('processing');
      await statusQuery.refetch();
    } catch (retryError) {
      setError(getApiErrorMessage(retryError, 'Unable to queue a retry.'));
    } finally {
      setIsRetryingProcessing(false);
    }
  };

  const handleReset = () => {
    pendingRef.current = null;
    sessionRef.current = null;
    controllerRef.current = null;
    abortRequestedRef.current = false;
    setTitle('');
    setDescription('');
    setFile(null);
    setMeetingId(null);
    setHasResumableSession(false);
    setProgress(null);
    setError(null);
    setPhase('idle');
  };

  const isBusy = phase === 'uploading' || phase === 'processing';
  const percent = progress
    ? Math.min(100, Math.round((progress.uploadedBytes / progress.totalBytes) * 100))
    : 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Upload a recording</CardTitle>
        <CardDescription>
          Large files are sent in parts. You can abort, resume, and retry processing from here.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? (
          <p
            className="whitespace-pre-line rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            role="alert"
          >
            {error}
          </p>
        ) : null}

        <div className="grid gap-4 md:grid-cols-2">
          <div className="grid gap-2">
            <label className="text-sm font-medium" htmlFor="upload-title">
              Title
            </label>
            <Input
              id="upload-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Weekly team sync"
              maxLength={255}
              disabled={isBusy}
            />
          </div>
          <div className="grid gap-2">
            <label className="text-sm font-medium" htmlFor="upload-file">
              Recording
            </label>
            <Input
              id="upload-file"
              type="file"
              accept="audio/*,video/*"
              onChange={handleFileChange}
              disabled={isBusy}
            />
          </div>
        </div>

        <div className="grid gap-2">
          <label className="text-sm font-medium" htmlFor="upload-description">
            Description <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <Input
            id="upload-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Context for this meeting"
            maxLength={5000}
            disabled={isBusy}
          />
        </div>

        {file ? (
          <p className="text-xs text-muted-foreground">
            {file.name} · {formatBytes(file.size)} · {getPartCount(file)} part
            {getPartCount(file) === 1 ? '' : 's'}
          </p>
        ) : null}

        {progress ? (
          <div className="space-y-3 rounded-md border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span>
                  Part {progress.currentPart} of {progress.totalParts}
                </span>
                <span>
                  {formatBytes(progress.uploadedBytes)} of {formatBytes(progress.totalBytes)}
                </span>
              </div>
              {phase === 'uploading' ? (
                <Button variant="outline" size="sm" onClick={handleAbort}>
                  <Square className="size-4" aria-hidden="true" />
                  Abort upload
                </Button>
              ) : null}
            </div>
            <div
              className="h-2 w-full overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-valuenow={percent}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div className="h-full bg-primary transition-all" style={{ width: `${percent}%` }} />
            </div>
          </div>
        ) : null}

        {phase === 'succeeded' ? (
          <p className="rounded-md border border-border bg-muted/40 p-3 text-sm text-foreground">
            Upload complete and processing finished. The meeting is ready.
          </p>
        ) : null}

        {phase === 'aborted' ? (
          <p className="rounded-md border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
            Upload aborted. No processing job was queued.
          </p>
        ) : null}

        {meetingId ? (
          <div className="border-t border-border pt-4">
            <StatusTimeline
              status={statusQuery.data}
              isLoading={statusQuery.isLoading}
              queryError={
                statusQuery.error
                  ? getApiErrorMessage(statusQuery.error, 'Unable to load meeting status.')
                  : null
              }
              onRetry={
                statusQuery.data?.meetingStatus === 'FAILED' &&
                statusQuery.data.failureCode !== 'INVALID_MEDIA'
                  ? handleRetryProcessing
                  : undefined
              }
              isRetrying={isRetryingProcessing}
            />
          </div>
        ) : null}
      </CardContent>
      <CardFooter className="flex flex-wrap gap-2">
        {phase === 'idle' || phase === 'succeeded' || phase === 'aborted' ? (
          <Button onClick={handleStart} disabled={!title.trim() || !file}>
            <FileUp className="size-4" aria-hidden="true" />
            {phase === 'idle' ? 'Upload recording' : 'Upload another'}
          </Button>
        ) : null}

        {phase === 'failed' ? (
          statusQuery.data?.failureCode === 'INVALID_MEDIA' ? (
            <Button onClick={handleReset}>
              <FileUp className="size-4" aria-hidden="true" />
              Choose a new recording
            </Button>
          ) : (
            <>
              <Button onClick={handleResumeUpload}>
                <RotateCcw className="size-4" aria-hidden="true" />
                {hasResumableSession ? 'Resume upload' : 'Start upload again'}
              </Button>
              <Button variant="ghost" onClick={handleReset}>
                Clear
              </Button>
            </>
          )
        ) : null}

        {isBusy ? (
          <span className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
            {phase === 'uploading' ? 'Uploading parts...' : 'Processing recording...'}
          </span>
        ) : null}
      </CardFooter>
    </Card>
  );
}
