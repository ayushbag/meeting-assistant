import { cn } from '@repo/ui';

import { chatCitationHref, sourceHrefs } from '@/lib/citation-links';
import type { ChatCitation } from '@/lib/chat';

function formatTimestamp(ms?: number): string | null {
  if (ms === undefined) return null;
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

function sourceLabel(sourceType: ChatCitation['sourceType']): string {
  const known = sourceHrefs[sourceType];
  return known
    ? sourceType.replace(/_/g, ' ').replace(/^\w/, (character) => character.toUpperCase())
    : 'Source';
}

export function CitationChip({
  citation,
  label,
}: {
  citation: ChatCitation;
  label?: string;
}) {
  const href = chatCitationHref(citation);
  const timestamp = formatTimestamp(citation.startMs);
  const description = timestamp ? `${timestamp} — ${citation.quote}` : citation.quote;

  return (
    <a
      href={href}
      title={description}
      aria-label={`Open ${sourceLabel(citation.sourceType)} source: ${description}`}
      className={cn(
        'inline-flex items-center rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary',
        'transition-colors hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      )}
    >
      {label ?? sourceLabel(citation.sourceType)}
    </a>
  );
}

export function Citations({ citations }: { citations: ChatCitation[] }) {
  if (citations.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-wrap gap-1" aria-label="Sources">
      {citations.map((citation) => (
        <CitationChip key={citation.documentId} citation={citation} />
      ))}
    </div>
  );
}
