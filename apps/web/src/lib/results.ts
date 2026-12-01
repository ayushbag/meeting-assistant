import { apiFetch } from '@/lib/api';
import type { IntelligenceStatus, MeetingType } from '@/lib/meetings';

export type TranscriptSegmentResult = {
  id: string;
  ordinal: number;
  startMs: number;
  endMs: number;
  text: string;
  speakerLabel: string | null;
};

export type TranscriptResult = {
  meetingId: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  segments?: TranscriptSegmentResult[];
};

export type SummaryResult = {
  meetingId: string;
  markdown: string;
  promptVersion: string | null;
  model: string | null;
  createdAt: string;
  updatedAt: string;
};

export type Evidence = {
  sourceSegment?: number;
  quote: string;
  verified?: boolean;
};

export type Participant = {
  name: string;
  role?: string;
};

export type ImportantMoment = {
  summary: string;
  timestamp?: string;
  evidence?: Evidence;
};

export type ActionItem = {
  task: string;
  owner?: string;
  deadline?: string;
  timestamp?: string;
  importance?: 'low' | 'medium' | 'high';
  evidence?: Evidence;
};

export type Decision = {
  decision: string;
  owner?: string;
  evidence?: Evidence;
};

export type DiscussionPoint = {
  topic: string;
  summary: string;
  evidence?: Evidence;
};

export type Risk = {
  risk: string;
  impact?: string;
  evidence?: Evidence;
};

export type CommonIntelligencePayload = {
  keyTopics: string[];
  participants: Participant[];
  importantMoments: ImportantMoment[];
  openQuestions: string[];
  outcomes: string[];
  actionItems: ActionItem[];
};

export type BusinessIntelligencePayload = CommonIntelligencePayload & {
  decisions: Decision[];
  discussionPoints: DiscussionPoint[];
  risks: Risk[];
};

export type IntelligenceFinding = {
  label: string;
  detail?: string;
  evidence?: Evidence;
  severity?: 'low' | 'medium' | 'high';
  assessment?: 'positive' | 'negative' | 'neutral';
  response?: string;
  category?: string;
};

export type SpecializedIntelligenceFields = {
  learningObjectives?: string[];
  concepts?: IntelligenceFinding[];
  completedWork?: IntelligenceFinding[];
  currentWork?: IntelligenceFinding[];
  blockers?: IntelligenceFinding[];
  reviewedItems?: IntelligenceFinding[];
  findings?: IntelligenceFinding[];
  customerNeeds?: IntelligenceFinding[];
  objections?: IntelligenceFinding[];
  nextSteps?: string[];
  candidateSignals?: IntelligenceFinding[];
  roleRequirements?: string[];
  questionsAsked?: string[];
  ideas?: IntelligenceFinding[];
  evaluations?: IntelligenceFinding[];
  selectedIdeas?: string[];
};

export type IntelligencePayload = CommonIntelligencePayload &
  Partial<{
    decisions: Decision[];
    discussionPoints: DiscussionPoint[];
    risks: Risk[];
  }> &
  SpecializedIntelligenceFields;

export type IntelligenceResult = {
  meetingId: string;
  type: MeetingType | null;
  confidence: number | null;
  status: IntelligenceStatus;
  payload: IntelligencePayload | null;
  promptVersion: string | null;
  model: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
};

type TranscriptResponse = { transcript: TranscriptResult };
type SummaryResponse = { summary: SummaryResult };
type IntelligenceResponse = { intelligence: IntelligenceResult };

export const resultKeys = {
  transcript: (meetingId: string) => ['results', 'transcript', meetingId] as const,
  summary: (meetingId: string) => ['results', 'summary', meetingId] as const,
  intelligence: (meetingId: string) => ['results', 'intelligence', meetingId] as const,
};

export async function getTranscript(meetingId: string): Promise<TranscriptResult> {
  const response = await apiFetch<TranscriptResponse>(`/meetings/${meetingId}/transcript`);
  return response.transcript;
}

export async function getSummary(meetingId: string): Promise<SummaryResult> {
  const response = await apiFetch<SummaryResponse>(`/meetings/${meetingId}/summary`);
  return response.summary;
}

export async function getIntelligence(meetingId: string): Promise<IntelligenceResult> {
  const response = await apiFetch<IntelligenceResponse>(`/meetings/${meetingId}/intelligence`);
  return response.intelligence;
}
