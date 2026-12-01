import { apiFetch } from '@/lib/api';

import type { ChatCitation } from './citation-links';

export type { ChatCitation, CitationSourceType } from './citation-links';

export type ChatRole = 'USER' | 'ASSISTANT';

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
