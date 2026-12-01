export type CitationSourceType =
  | 'goal'
  | 'key_topic'
  | 'important_moment'
  | 'outcome'
  | 'action_item'
  | 'decision'
  | 'discussion_point'
  | 'risk'
  | 'open_question'
  | 'meeting_detail'
  | 'transcript';

export type ChatCitation = {
  documentId: string;
  sourceType: CitationSourceType;
  meetingId: string;
  quote: string;
  segmentId?: string;
  startMs?: number;
  endMs?: number;
  speakerLabel?: string;
};

export const sourceHrefs: Record<CitationSourceType, string> = {
  goal: '#intelligence',
  key_topic: '#intelligence-key_topic',
  important_moment: '#intelligence-important_moment',
  outcome: '#intelligence-outcome',
  action_item: '#intelligence-action_item',
  decision: '#intelligence-decision',
  discussion_point: '#intelligence-discussion_point',
  risk: '#intelligence-risk',
  open_question: '#intelligence-open_question',
  meeting_detail: '#intelligence',
  transcript: '#transcript',
};

export function chatCitationHref(
  citation: Pick<ChatCitation, 'sourceType' | 'segmentId'>,
): string {
  return citation.segmentId
    ? `#transcript-${citation.segmentId}`
    : sourceHrefs[citation.sourceType] ?? '#intelligence';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function normalizeChatCitation(value: unknown): ChatCitation | null {
  if (!isRecord(value)) return null;

  const {
    documentId,
    sourceType,
    meetingId,
    quote,
    segmentId,
    startMs,
    endMs,
    speakerLabel,
  } = value;

  if (
    typeof documentId !== 'string' ||
    typeof sourceType !== 'string' ||
    !(sourceType in sourceHrefs) ||
    typeof meetingId !== 'string' ||
    typeof quote !== 'string'
  ) {
    return null;
  }

  return {
    documentId,
    sourceType: sourceType as CitationSourceType,
    meetingId,
    quote,
    ...(typeof segmentId === 'string' ? { segmentId } : {}),
    ...(typeof startMs === 'number' ? { startMs } : {}),
    ...(typeof endMs === 'number' ? { endMs } : {}),
    ...(typeof speakerLabel === 'string' ? { speakerLabel } : {}),
  };
}
