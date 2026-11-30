import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, LoaderCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@repo/ui';

import { ChatPanel } from '@/components/chat/ChatPanel';
import { Intelligence } from '@/components/results/Intelligence';
import { Summary } from '@/components/results/Summary';
import { Transcript } from '@/components/results/Transcript';
import { StatusTimeline } from '@/components/StatusTimeline';
import { ThemeToggle } from '@/components/ThemeToggle';
import { getApiErrorMessage } from '@/lib/api';
import {
  getMeeting,
  getMeetingStatus,
  meetingKeys,
  retryMeeting,
  type MeetingStatus,
} from '@/lib/meetings';
import {
  getIntelligence,
  getSummary,
  getTranscript,
  resultKeys,
} from '@/lib/results';

const statusStyles: Record<MeetingStatus, string> = {
  DRAFT: 'bg-muted text-muted-foreground',
  UPLOADING: 'bg-primary/10 text-primary',
  PROCESSING: 'bg-primary/10 text-primary',
  COMPLETED: 'bg-primary text-primary-foreground',
  FAILED: 'bg-destructive/10 text-destructive',
};

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export function MeetingDetailPage() {
  const { meetingId = '' } = useParams<{ meetingId: string }>();
  const queryClient = useQueryClient();
  const [isRetrying, setIsRetrying] = useState(false);
  const [awaitingRetry, setAwaitingRetry] = useState(false);

  const meetingQuery = useQuery({
    queryKey: meetingId ? meetingKeys.detail(meetingId) : ['meeting-detail', 'none'],
    queryFn: () => getMeeting(meetingId),
    enabled: meetingId.length > 0,
    retry: false,
  });

  const statusQuery = useQuery({
    queryKey: meetingId ? meetingKeys.status(meetingId) : ['meeting-status', 'none'],
    queryFn: () => getMeetingStatus(meetingId),
    enabled: meetingId.length > 0,
    refetchInterval: (query) => {
      const current = query.state.data;
      return awaitingRetry || (current && !['COMPLETED', 'FAILED'].includes(current.meetingStatus))
        ? 2000
        : false;
    },
  });

  const meeting = meetingQuery.data;
  const currentStatus = statusQuery.data?.meetingStatus ?? meeting?.status;
  const resultsReady = currentStatus === 'COMPLETED';

  useEffect(() => {
    if (awaitingRetry && statusQuery.data && statusQuery.data.meetingStatus !== 'FAILED') {
      setAwaitingRetry(false);
    }
  }, [awaitingRetry, statusQuery.data]);

  const transcriptQuery = useQuery({
    queryKey: meetingId ? resultKeys.transcript(meetingId) : ['results', 'transcript', 'none'],
    queryFn: () => getTranscript(meetingId),
    enabled: resultsReady,
    retry: false,
  });

  const summaryQuery = useQuery({
    queryKey: meetingId ? resultKeys.summary(meetingId) : ['results', 'summary', 'none'],
    queryFn: () => getSummary(meetingId),
    enabled: resultsReady,
    retry: false,
  });

  const intelligenceQuery = useQuery({
    queryKey: meetingId ? resultKeys.intelligence(meetingId) : ['results', 'intelligence', 'none'],
    queryFn: () => getIntelligence(meetingId),
    enabled: resultsReady,
    retry: false,
  });

  const handleRetry = async () => {
    if (!meetingId) {
      return;
    }

    setIsRetrying(true);

    try {
      await retryMeeting(meetingId);
      setAwaitingRetry(true);
      queryClient.invalidateQueries({ queryKey: meetingKeys.all });
      await statusQuery.refetch();
    } finally {
      setIsRetrying(false);
    }
  };

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto w-full max-w-6xl space-y-6 p-6 md:p-10">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-3">
            <Button asChild variant="ghost" size="sm">
              <Link to="/meetings">
                <ArrowLeft className="size-4" aria-hidden="true" />
                Back to meetings
              </Link>
            </Button>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-3xl font-semibold tracking-tight">
                  {meeting?.title ?? 'Meeting'}
                </h1>
                {currentStatus ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusStyles[currentStatus]}`}
                  >
                    {currentStatus}
                  </span>
                ) : null}
              </div>
              <p className="text-sm text-muted-foreground">
                {meeting
                  ? `${meeting.type ?? 'UNCLASSIFIED'} · Created ${formatDate(meeting.createdAt)}`
                  : 'Loading meeting details...'}
              </p>
            </div>
          </div>
          <ThemeToggle />
        </header>

        {meetingQuery.isLoading ? (
          <Card>
            <CardContent className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              Loading meeting...
            </CardContent>
          </Card>
        ) : null}

        {meetingQuery.error ? (
          <Card>
            <CardHeader>
              <CardTitle>Meeting unavailable</CardTitle>
              <CardDescription>
                {getApiErrorMessage(meetingQuery.error, 'Unable to load this meeting.')}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild variant="outline">
                <Link to="/meetings">Return to meetings</Link>
              </Button>
            </CardContent>
          </Card>
        ) : null}

        {meeting?.description ? (
          <Card>
            <CardContent className="p-4 text-sm text-muted-foreground">{meeting.description}</CardContent>
          </Card>
        ) : null}

        {meeting?.error ? (
          <p className="whitespace-pre-line rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            {meeting.error}
          </p>
        ) : null}

        {!resultsReady ? (
          <Card>
            <CardHeader>
              <CardTitle>Processing</CardTitle>
              <CardDescription>
                Results appear after the recording finishes processing.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <StatusTimeline
                status={statusQuery.data}
                isLoading={statusQuery.isLoading}
                queryError={
                  statusQuery.error
                    ? getApiErrorMessage(statusQuery.error, 'Unable to load processing status.')
                    : null
                }
                onRetry={
                  statusQuery.data?.meetingStatus === 'FAILED' &&
                  statusQuery.data.failureCode !== 'INVALID_MEDIA'
                    ? handleRetry
                    : undefined
                }
                isRetrying={isRetrying}
              />
            </CardContent>
          </Card>
        ) : null}

        {resultsReady ? (
          <div className="space-y-6">
            <Transcript
              data={transcriptQuery.data}
              isLoading={transcriptQuery.isLoading}
              error={
                transcriptQuery.error
                  ? getApiErrorMessage(transcriptQuery.error, 'Transcript is unavailable.')
                  : null
              }
            />
            <Summary
              data={summaryQuery.data}
              isLoading={summaryQuery.isLoading}
              error={
                summaryQuery.error
                  ? getApiErrorMessage(summaryQuery.error, 'Summary is unavailable.')
                  : null
              }
            />
            <Intelligence
              data={intelligenceQuery.data}
              isLoading={intelligenceQuery.isLoading}
              error={
                intelligenceQuery.error
                  ? getApiErrorMessage(intelligenceQuery.error, 'Intelligence is unavailable.')
                  : null
              }
            />
            <ChatPanel meetingId={meetingId} />
          </div>
        ) : null}
      </div>
    </main>
  );
}
