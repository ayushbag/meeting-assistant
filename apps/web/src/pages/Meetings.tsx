import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';

import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Select,
  cn,
} from '@repo/ui';

import { StatusTimeline } from '@/components/StatusTimeline';
import { ThemeToggle } from '@/components/ThemeToggle';
import { UploadWizard } from '@/components/UploadWizard';
import { getApiErrorMessage } from '@/lib/api';
import {
  getMeetingStatus,
  listMeetings,
  meetingKeys,
  retryMeeting,
  MEETING_STATUSES,
  MEETING_TYPES,
  type ListMeetingsParams,
  type MeetingStatus,
  type MeetingType,
} from '@/lib/meetings';

const PAGE_SIZE = 10;

const statusStyles: Record<MeetingStatus, string> = {
  DRAFT: 'bg-muted text-muted-foreground',
  UPLOADING: 'bg-primary/10 text-primary',
  PROCESSING: 'bg-primary/10 text-primary',
  COMPLETED: 'bg-primary text-primary-foreground',
  FAILED: 'bg-destructive/10 text-destructive',
};

function formatDate(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function MeetingsPage() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<MeetingStatus | ''>('');
  const [type, setType] = useState<MeetingType | ''>('');
  const [sort, setSort] = useState<ListMeetingsParams['sort']>('createdAt');
  const [order, setOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isRetryingSelected, setIsRetryingSelected] = useState(false);

  const params: ListMeetingsParams = {
    page,
    limit: PAGE_SIZE,
    status,
    type,
    sort,
    order,
  };

  const meetingsQuery = useQuery({
    queryKey: meetingKeys.list(params),
    queryFn: () => listMeetings(params),
    refetchInterval: (query) => {
      const items = query.state.data?.items ?? [];
      return items.some((item) =>
        ['DRAFT', 'UPLOADING', 'PROCESSING'].includes(item.status),
      )
        ? 3000
        : false;
    },
  });

  const selectedStatusQuery = useQuery({
    queryKey: selectedId ? meetingKeys.status(selectedId) : ['meeting-status', 'none'],
    queryFn: () => getMeetingStatus(selectedId as string),
    enabled: selectedId !== null,
    refetchInterval: (query) => {
      const current = query.state.data;
      return current && !['COMPLETED', 'FAILED'].includes(current.meetingStatus) ? 2000 : false;
    },
  });

  const handleUploadSucceeded = useCallback(
    (meetingId: string) => {
      setPage(1);
      setSelectedId(meetingId);
      queryClient.invalidateQueries({ queryKey: meetingKeys.all });
    },
    [queryClient],
  );

  const handleRetrySelected = async () => {
    if (!selectedId) {
      return;
    }

    setIsRetryingSelected(true);

    try {
      await retryMeeting(selectedId);
      await selectedStatusQuery.refetch();
      queryClient.invalidateQueries({ queryKey: meetingKeys.all });
    } finally {
      setIsRetryingSelected(false);
    }
  };

  const data = meetingsQuery.data;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto w-full max-w-6xl space-y-6 p-6 md:p-10">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
              Meeting workspace
            </p>
            <h1 className="text-3xl font-semibold tracking-tight">Your meetings</h1>
            <p className="text-sm text-muted-foreground">
              Upload a recording, follow processing, and open results when they are ready.
            </p>
          </div>
          <ThemeToggle />
        </header>

        <UploadWizard onUploadSucceeded={handleUploadSucceeded} />

        <Card>
          <CardHeader>
            <CardTitle>Meetings</CardTitle>
            <CardDescription>Filter, paginate, and inspect processing status.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="grid gap-2">
                <label className="text-sm font-medium" htmlFor="filter-status">
                  Status
                </label>
                <Select
                  id="filter-status"
                  value={status}
                  onChange={(event) => {
                    setStatus(event.target.value as MeetingStatus | '');
                    setPage(1);
                  }}
                >
                  <option value="">All statuses</option>
                  {MEETING_STATUSES.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="grid gap-2">
                <label className="text-sm font-medium" htmlFor="filter-type">
                  Type
                </label>
                <Select
                  id="filter-type"
                  value={type}
                  onChange={(event) => {
                    setType(event.target.value as MeetingType | '');
                    setPage(1);
                  }}
                >
                  <option value="">All types</option>
                  {MEETING_TYPES.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="grid gap-2">
                <label className="text-sm font-medium" htmlFor="filter-sort">
                  Sort by
                </label>
                <Select
                  id="filter-sort"
                  value={sort}
                  onChange={(event) => {
                    setSort(event.target.value as ListMeetingsParams['sort']);
                    setPage(1);
                  }}
                >
                  <option value="createdAt">Created</option>
                  <option value="updatedAt">Updated</option>
                  <option value="title">Title</option>
                  <option value="status">Status</option>
                  <option value="type">Type</option>
                </Select>
              </div>

              <div className="grid gap-2">
                <label className="text-sm font-medium" htmlFor="filter-order">
                  Order
                </label>
                <Select
                  id="filter-order"
                  value={order}
                  onChange={(event) => {
                    setOrder(event.target.value as 'asc' | 'desc');
                    setPage(1);
                  }}
                >
                  <option value="desc">Descending</option>
                  <option value="asc">Ascending</option>
                </Select>
              </div>
            </div>

            {meetingsQuery.isLoading ? (
              <p className="text-sm text-muted-foreground">Loading meetings...</p>
            ) : null}

            {meetingsQuery.error ? (
              <p
                className="whitespace-pre-line rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
                role="alert"
              >
                {getApiErrorMessage(
                  meetingsQuery.error,
                  'Unable to load meetings. Please try again.',
                )}
              </p>
            ) : null}

            {meetingsQuery.isSuccess && data && data.items.length === 0 ? (
              <div className="rounded-md border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                No meetings match these filters. Upload a recording to get started.
              </div>
            ) : null}

            <div className="space-y-3">
              {data?.items.map((meeting) => (
                <div
                  key={meeting.id}
                  className={cn(
                    'flex flex-wrap items-start justify-between gap-4 rounded-md border p-4',
                    selectedId === meeting.id ? 'border-primary' : 'border-border',
                  )}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium">{meeting.title}</p>
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-xs font-medium',
                          statusStyles[meeting.status],
                        )}
                      >
                        {meeting.status}
                      </span>
                    </div>
                    {meeting.description ? (
                      <p className="line-clamp-2 text-sm text-muted-foreground">
                        {meeting.description}
                      </p>
                    ) : null}
                    <p className="text-xs text-muted-foreground">
                      {meeting.type ?? 'UNCLASSIFIED'} · {formatDate(meeting.createdAt)}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setSelectedId(meeting.id)}
                    >
                      View timeline
                    </Button>
                    {meeting.status === 'COMPLETED' ? (
                      <Button asChild size="sm">
                        <Link to={`/meetings/${meeting.id}`}>Open results</Link>
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
          <CardFooter className="flex items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              {data ? `Page ${data.page} of ${totalPages} · ${data.total} total` : 'Loading...'}
            </p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                disabled={page <= 1}
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                disabled={page >= totalPages}
              >
                Next
                <ChevronRight className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </CardFooter>
        </Card>

        {selectedId ? (
          <Card>
            <CardHeader>
              <CardTitle>Selected meeting</CardTitle>
              <CardDescription>{selectedId}</CardDescription>
            </CardHeader>
            <CardContent>
              <StatusTimeline
                status={selectedStatusQuery.data}
                isLoading={selectedStatusQuery.isLoading}
                queryError={
                  selectedStatusQuery.error
                    ? getApiErrorMessage(
                        selectedStatusQuery.error,
                        'Unable to load meeting status.',
                      )
                    : null
                }
                onRetry={
                  selectedStatusQuery.data?.meetingStatus === 'FAILED'
                    ? handleRetrySelected
                    : undefined
                }
                isRetrying={isRetryingSelected}
              />
            </CardContent>
          </Card>
        ) : null}
      </div>
    </main>
  );
}
