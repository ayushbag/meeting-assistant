import { cn } from '@repo/ui';

import { CitationChip, Citations } from '@/components/chat/Citations';
import type { ChatCitation, ChatMessage } from '@/lib/chat';

const SOURCE_PATTERN = /^\[Source (\d+(?:,\s*\d+)*)\]$/;
const ANSWER_PATTERN = /(\[Source \d+(?:,\s*\d+)*\])/g;
const SOURCE_MARKER_PATTERN = /\[Source \d+(?:,\s*\d+)*\]/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeCitations(value: unknown): ChatCitation[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((item) => {
    if (!isRecord(item)) {
      return [];
    }

    const { documentId, sourceType, meetingId, quote } = item;

    if (
      typeof documentId !== 'string' ||
      typeof sourceType !== 'string' ||
      typeof meetingId !== 'string' ||
      typeof quote !== 'string'
    ) {
      return [];
    }

    return [
      {
        documentId,
        sourceType,
        meetingId,
        quote,
      } as ChatCitation,
    ];
  });
}

function renderAnswer(message: string, citations: ChatCitation[]) {
  const parts = message.split(ANSWER_PATTERN);
  let inlineIndex = 0;

  return parts.map((part, index) => {
    const match = SOURCE_PATTERN.exec(part);

    if (!match) {
      return <span key={`${index}-${part}`}>{part}</span>;
    }

    const sourceNumbers = Array.from((match[1] ?? '').matchAll(/\d+/g), (source) => Number(source[0]));
    const chips = sourceNumbers.map((sourceNumber, chipIndex) => {
      const citation = citations[sourceNumber - 1] ?? citations[inlineIndex + chipIndex];
      inlineIndex += 1;

      return citation ? (
        <CitationChip
          key={`${index}-${sourceNumber}`}
          citation={citation}
          label={`Source ${sourceNumber}`}
        />
      ) : null;
    });

    return (
      <span key={`${index}-${part}`} className="inline-flex flex-wrap gap-1">
        {chips}
      </span>
    );
  });
}

export function Message({ message }: { message: ChatMessage }) {
  const isUser = message.role === 'USER';
  const citations = normalizeCitations(message.citations);
  const isNoAnswer =
    !isUser &&
    citations.length === 0 &&
    /couldn't find relevant information/i.test(message.message);
  const hasInlineSources = SOURCE_MARKER_PATTERN.test(message.message);

  return (
    <li className={cn('flex', isUser ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'max-w-[85%] space-y-2 rounded-md border p-3 text-sm',
          isUser
            ? 'border-primary bg-primary text-primary-foreground'
            : 'border-border bg-muted/40 text-foreground',
        )}
      >
        <p className="text-xs font-semibold opacity-80">{isUser ? 'You' : 'MeetingLens'}</p>

        {isNoAnswer ? (
          <span className="inline-flex rounded-full border border-border bg-background px-2 py-0.5 text-xs font-medium text-muted-foreground">
            Not in this meeting
          </span>
        ) : null}

        <p className="whitespace-pre-line leading-relaxed">
          {isUser ? message.message : renderAnswer(message.message, citations)}
        </p>

        {!isUser && !hasInlineSources ? <Citations citations={citations} /> : null}
      </div>
    </li>
  );
}
