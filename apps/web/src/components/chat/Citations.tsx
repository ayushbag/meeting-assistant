import { cn } from '@repo/ui';

import type { ChatCitation } from '@/lib/chat';

const sourceHrefs: Record<ChatCitation['sourceType'], string> = {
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
  const href = sourceHrefs[citation.sourceType] ?? '#intelligence';

  return (
    <a
      href={href}
      title={citation.quote}
      aria-label={`Open ${sourceLabel(citation.sourceType)} source: ${citation.quote}`}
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
