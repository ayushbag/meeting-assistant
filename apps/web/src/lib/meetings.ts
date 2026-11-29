import { apiFetch } from '@/lib/api';

export const MEETING_STATUSES = [
  'DRAFT',
  'UPLOADING',
  'PROCESSING',
  'COMPLETED',
  'FAILED',
] as const;

export const MEETING_TYPES = [
  'BUSINESS',
  'LECTURE',
  'SALES',
  'INTERVIEW',
  'STANDUP',
  'BRAINSTORM',
  'REVIEW',
  'OTHER',
] as const;

export type MeetingStatus = (typeof MEETING_STATUSES)[number];
export type MeetingType = (typeof MEETING_TYPES)[number];

export type RecordingStatus =
  | 'UPLOADING'
  | 'UPLOADED'
  | 'EXTRACTING_AUDIO'
  | 'TRANSCRIBING'
  | 'SUMMARIZING'
  | 'COMPLETED'
  | 'FAILED';

export type IntelligenceStatus =
  | 'PENDING'
  | 'CLASSIFYING'
  | 'EXTRACTING'
  | 'MERGING'
  | 'READY'
  | 'FAILED';

export type MeetingListItem = {
  id: string;
  title: string;
  description: string | null;
  status: MeetingStatus;
  type: MeetingType | null;
  createdAt: string;
  updatedAt: string;
};

export type MeetingRecord = MeetingListItem & {
  error: string | null;
  createdById: string;
};

export type MeetingsPage = {
  items: MeetingListItem[];
  total: number;
  page: number;
  limit: number;
};

export type MeetingStatusPayload = {
  meetingStatus: MeetingStatus;
  recordingStatus: RecordingStatus | null;
  intelligenceStatus: IntelligenceStatus | null;
  error: string | null;
  meetingError: string | null;
  recordingError: string | null;
  intelligenceError: string | null;
  processingStage: string | null;
  failureCode: string | null;
  attempt: number | null;
  maxAttempts: number | null;
  nextRetryAt: string | null;
  provider: string | null;
  requestId: string | null;
};

export type CreatedMeeting = {
  id: string;
  title: string;
  description: string | null;
  status: MeetingStatus;
  createdAt: string;
};

export type ListMeetingsParams = {
  page: number;
  limit: number;
  status: MeetingStatus | '';
  type: MeetingType | '';
  sort: 'createdAt' | 'updatedAt' | 'title' | 'status' | 'type';
  order: 'asc' | 'desc';
};

type MeetingsResponse = { data: MeetingsPage };
type CreateMeetingResponse = { meeting: CreatedMeeting };
type MeetingResponse = { meeting: MeetingRecord };
type MeetingStatusResponse = { status: MeetingStatusPayload };

export const meetingKeys = {
  all: ['meetings'] as const,
  list: (params: ListMeetingsParams) => ['meetings', 'list', params] as const,
  detail: (meetingId: string) => ['meetings', 'detail', meetingId] as const,
  status: (meetingId: string) => ['meetings', 'status', meetingId] as const,
};

function buildListQuery(params: ListMeetingsParams): string {
  const search = new URLSearchParams({
    page: String(params.page),
    limit: String(params.limit),
    sort: params.sort,
    order: params.order,
  });

  if (params.status) {
    search.set('status', params.status);
  }

  if (params.type) {
    search.set('type', params.type);
  }

  return search.toString();
}

export async function listMeetings(params: ListMeetingsParams): Promise<MeetingsPage> {
  const response = await apiFetch<MeetingsResponse>(`/meetings?${buildListQuery(params)}`);
  return response.data;
}

export async function createMeeting(input: {
  title: string;
  description?: string;
}): Promise<CreatedMeeting> {
  const response = await apiFetch<CreateMeetingResponse>('/meetings', {
    method: 'POST',
    body: input,
  });

  return response.meeting;
}

export async function getMeeting(meetingId: string): Promise<MeetingRecord> {
  const response = await apiFetch<MeetingResponse>(`/meetings/${meetingId}`);
  return response.meeting;
}

export async function getMeetingStatus(meetingId: string): Promise<MeetingStatusPayload> {
  const response = await apiFetch<MeetingStatusResponse>(`/meetings/${meetingId}/status`);
  return response.status;
}

export async function retryMeeting(meetingId: string): Promise<void> {
  await apiFetch(`/meetings/${meetingId}/retry`, { method: 'POST' });
}
