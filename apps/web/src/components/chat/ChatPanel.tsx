import { useMutation } from '@tanstack/react-query';
import { LoaderCircle, Send } from 'lucide-react';
import { useState, type FormEvent } from 'react';

import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from '@repo/ui';

import { Message } from '@/components/chat/Message';
import { getApiErrorMessage } from '@/lib/api';
import { sendChatMessage, type ChatMessage } from '@/lib/chat';

export function ChatPanel({ meetingId }: { meetingId: string }) {
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const chatMutation = useMutation({
    mutationFn: (message: string) => sendChatMessage(meetingId, message),
    onSuccess: (result) => {
      setMessages(result.messages);
      setQuestion('');
    },
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const trimmed = question.trim();

    if (!trimmed || chatMutation.isPending) {
      return;
    }

    chatMutation.mutate(trimmed);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Ask this meeting</CardTitle>
        <CardDescription>
          Answers are grounded in stored meeting artifacts. Open a source chip to inspect the
          transcript or intelligence entry behind a claim.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div
          className="min-h-32 space-y-3 rounded-md border border-border bg-muted/20 p-3"
          role="log"
          aria-live="polite"
          aria-label="Chat messages"
        >
          {messages.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Ask a question such as “What was decided?” or “Who owns the checklist?”
            </p>
          ) : (
            <ol className="space-y-3">
              {messages.map((message) => (
                <Message key={message.id} message={message} />
              ))}
            </ol>
          )}

          {chatMutation.isPending ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              Waiting for answer...
            </p>
          ) : null}
        </div>

        {chatMutation.error ? (
          <p
            className="whitespace-pre-line rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            role="alert"
          >
            No answer is available right now.{' '}
            {getApiErrorMessage(chatMutation.error, 'Please try again.')}
          </p>
        ) : null}

        <form onSubmit={handleSubmit} className="flex flex-wrap gap-2">
          <Input
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Ask about this meeting"
            aria-label="Your question"
            className="flex-1"
            maxLength={4000}
            disabled={chatMutation.isPending}
          />
          <Button type="submit" disabled={chatMutation.isPending || question.trim().length === 0}>
            {chatMutation.isPending ? (
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="size-4" aria-hidden="true" />
            )}
            Ask
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
