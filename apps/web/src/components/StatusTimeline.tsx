import { AlertTriangle, Check, Circle, LoaderCircle } from 'lucide-react';

import { Button, cn } from '@repo/ui';

import type { MeetingStatusPayload } from '@/lib/meetings';

const stages = [
  { key: 'created', label: 'Meeting created' },
  { key: 'uploaded', label: 'Recording uploaded' },
  { key: 'extract', label: 'Audio extraction' },
  { key: 'transcribe', label: 'Transcription' },
  { key: 'summarize', label: 'Summary generation' },
  { key: 'classify', label: 'Meeting classification' },
  { key: 'insights', label: 'Insight extraction' },
  { key: 'merge', label: 'Result merge' },
  { key: 'ready', label: 'Ready' },
] as const;

type StageKey = (typeof stages)[number]['key'];

type StatusTimelineProps = {
  status?: MeetingStatusPayload;
  isLoading?: boolean;
  queryError?: string | null;
  onRetry?: () => void;
  isRetrying?: boolean;
};

type TimelineState = {
  lastDoneIndex: number;
  failureIndex: number | null;
  failed: boolean;
};

const stageIndex = (key: StageKey): number => stages.findIndex((stage) => stage.key === key);
const stageCodeMap: Record<string, StageKey> = {
  INVALID_MEDIA: 'extract',
  MEDIA_EXTRACTION_FAILED: 'extract',
  TRANSCRIPTION_FAILED: 'transcribe',
  TRANSCRIPTION_EMPTY: 'transcribe',
};

const stageNameMap: Record<string, StageKey> = {
  'audio-extraction': 'extract',
  'media-validation': 'extract',
  transcription: 'transcribe',
  summary: 'summarize',
  intelligence: 'insights',
};

const failureStageKey = (status: MeetingStatusPayload): StageKey | null => {
  if (status.failureCode && stageCodeMap[status.failureCode]) {
    return stageCodeMap[status.failureCode] ?? null;
  }
  if (status.processingStage && stageNameMap[status.processingStage]) {
    return stageNameMap[status.processingStage] ?? null;
  }

  const message = [status.error, status.recordingError, status.intelligenceError]
    .filter((value): value is string => Boolean(value?.trim()))
    .join(' ')
    .toLowerCase();

  if (!message) {
    if (status.intelligenceStatus === 'FAILED') return 'insights';
    if (status.recordingStatus === 'FAILED') return 'extract';
    return null;
  }

  if (/(no audio stream|audio extraction|extract audio|extracted audio|ffprobe|ffmpeg|failed to download|download.*recording)/.test(message)) return 'extract';
  if (/(transcription|transcribe|gemini|quota|rate.?limit|resource_exhausted|usable transcript|stored transcript)/.test(message)) return 'transcribe';
  if (/(summary|summarize)/.test(message)) return 'summarize';
  if (/classif/.test(message)) return 'classify';
  if (/(insight|intelligence)/.test(message)) return 'insights';
  if (/(rag|index|embedding|chat.?index)/.test(message)) return 'merge';
  return null;
};

const getTimelineState = (status?: MeetingStatusPayload): TimelineState => {
  if (!status) {
    return { lastDoneIndex: 0, failureIndex: null, failed: false };
  }

  const recording = status.recordingStatus;
  const intelligence = status.intelligenceStatus;
  const failed =
    status.meetingStatus === 'FAILED' ||
    recording === 'FAILED' ||
    intelligence === 'FAILED';

  let lastDoneIndex = 0;
  if (recording && recording !== 'UPLOADING') {
    lastDoneIndex = 1;
  }

  if (recording === 'TRANSCRIBING' || recording === 'SUMMARIZING' || recording === 'COMPLETED') {
    lastDoneIndex = 2;
  }

  if (recording === 'SUMMARIZING' || recording === 'COMPLETED') {
    lastDoneIndex = 3;

    // Intelligence state is only trustworthy after transcription has completed.
    if (intelligence === 'CLASSIFYING') lastDoneIndex = 4;
    if (intelligence === 'EXTRACTING') lastDoneIndex = 5;
    if (intelligence === 'MERGING') lastDoneIndex = 6;
    if (intelligence === 'READY') lastDoneIndex = 7;
  }

  if (
    status.meetingStatus === 'COMPLETED' &&
    recording === 'COMPLETED' &&
    intelligence === 'READY'
  ) {
    lastDoneIndex = 8;
  }

  if (failed) {
    const stageKey = failureStageKey(status);
    const rawIndex = stageKey ? stageIndex(stageKey) : lastDoneIndex + 1;
    const failureIndex = Math.max(1, Math.min(rawIndex, stages.length - 1));

    if (stageKey) {
      lastDoneIndex = failureIndex - 1;
    } else {
      lastDoneIndex = Math.min(lastDoneIndex, failureIndex - 1);
    }

    return { lastDoneIndex, failureIndex, failed };
  }

  return { lastDoneIndex, failureIndex: null, failed };
};

export function StatusTimeline({
  status,
  isLoading = false,
  queryError,
  onRetry,
  isRetrying = false,
}: StatusTimelineProps) {
  const state = getTimelineState(status);
  const currentIndex = state.failureIndex ?? Math.min(state.lastDoneIndex + 1, stages.length - 1);
  const errorMessage =
    status?.error ??
    status?.meetingError ??
    status?.recordingError ??
    status?.intelligenceError ??
    queryError;
  const requiresReupload = status?.failureCode === 'INVALID_MEDIA';

  if (isLoading && !status) {
    return (
      <div className="rounded-md border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
        Loading processing status...
      </div>
    );
  }

  return (
    <section className="space-y-4" aria-label="Processing timeline">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold text-foreground">Processing timeline</h3>
        <p className="text-xs text-muted-foreground">
          Stages follow the recorded backend status and stop at the first failure.
        </p>
      </div>

      <ol className="space-y-3">
        {stages.map((stage, index) => {
          const isDone = index <= state.lastDoneIndex;
          const isFailed = state.failed && index === state.failureIndex;
          const isCurrent = !state.failed && !isDone && index === currentIndex;

          return (
            <li key={stage.key} className="flex items-start gap-3">
              <span
                className={cn(
                  'mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border text-xs',
                  isDone && 'border-primary bg-primary text-primary-foreground',
                  isFailed && 'border-destructive bg-destructive/10 text-destructive',
                  isCurrent && 'border-primary text-primary',
                  !isDone && !isFailed && !isCurrent && 'border-border text-muted-foreground',
                )}
              >
                {isDone ? (
                  <Check className="size-3.5" aria-hidden="true" />
                ) : isFailed ? (
                  <AlertTriangle className="size-3.5" aria-hidden="true" />
                ) : isCurrent ? (
                  <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Circle className="size-2 fill-current" aria-hidden="true" />
                )}
              </span>
              <div className="space-y-0.5">
                <p
                  className={cn(
                    'text-sm',
                    isDone || isCurrent || isFailed ? 'text-foreground' : 'text-muted-foreground',
                  )}
                >
                  {stage.label}
                </p>
                {isCurrent ? <p className="text-xs text-muted-foreground">In progress...</p> : null}
                {isFailed ? <p className="text-xs text-destructive">Failed</p> : null}
              </div>
            </li>
          );
        })}
      </ol>

      {state.failed ? (
        <div className="space-y-3 rounded-md border border-destructive/30 bg-destructive/10 p-3">
          <p className="whitespace-pre-line text-sm text-destructive">
            {errorMessage ?? 'Processing failed without a reported error.'}
          </p>
          {requiresReupload ? (
            <p className="text-sm text-foreground">
              This file is not decodable media. Retry is unavailable. Choose a new recording to
              continue.
            </p>
          ) : null}
          {onRetry && !requiresReupload ? (
            <Button variant="outline" size="sm" onClick={onRetry} disabled={isRetrying}>
              {isRetrying ? 'Queueing retry...' : 'Retry processing'}
            </Button>
          ) : null}
        </div>
      ) : status?.nextRetryAt ? (
        <div className="rounded-md border border-primary/30 bg-primary/5 p-3 text-sm">
          <p className="font-medium">Waiting for provider capacity</p>
          <p className="text-muted-foreground">
            {status.attempt && status.maxAttempts
              ? `Attempt ${status.attempt} of ${status.maxAttempts}. `
              : ''}
            {`Next retry at ${new Date(status.nextRetryAt).toLocaleTimeString()}.`}
          </p>
        </div>
      ) : null}
    </section>
  );
}