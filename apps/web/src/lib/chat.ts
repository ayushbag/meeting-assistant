import { apiFetch } from '@/lib/api';

export type ChatRole = 'USER' | 'ASSISTANT';

export type ChatCitation = {
  documentId: string;
  sourceType:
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
  meetingId: string;
  quote: string;
};

export type ChatMessage = {
  id: string;
  role: ChatRole;
  message: string;
  citations: ChatCitation[] | null;
  createdAt: string;
};

export type ChatAnswerState = 'answered' | 'no-answer';

export type ChatResponse = {
  no_answer: boolean;
  state: ChatAnswerState;
  answer: string;
  citations: ChatCitation[];
  messages: ChatMessage[];
};

export async function sendChatMessage(
  meetingId: string,
  message: string,
): Promise<ChatResponse> {
  return apiFetch<ChatResponse>(`/meetings/${meetingId}/chat`, {
    method: 'POST',
    body: { message },
  });
}
