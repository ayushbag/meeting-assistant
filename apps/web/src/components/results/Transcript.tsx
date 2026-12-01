import { useMemo } from 'react';

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Card,
  CardDescription,
  CardTitle,
} from '@repo/ui';

import type { TranscriptResult } from '@/lib/results';
import { parseTranscript } from '@/lib/transcript';

type TranscriptProps = {
  data?: TranscriptResult;
  isLoading?: boolean;
  error?: string | null;
};

function formatClock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

export function Transcript({ data, isLoading = false, error }: TranscriptProps) {
  const segments = data?.segments;
  const hasSegments = Boolean(segments?.length);
  const turns = useMemo(
    () => (hasSegments ? [] : parseTranscript(data?.content)),
    [data?.content, hasSegments],
  );

  return (
    <Card id="transcript" className="scroll-mt-6">
      <Accordion type="single" collapsible defaultValue="transcript">
        <AccordionItem value="transcript" className="border-b-0">
          <AccordionTrigger className="px-6 py-4 hover:no-underline">
            <div className="space-y-1 text-left">
              <CardTitle>Transcript</CardTitle>
              <CardDescription>
                {data
                  ? `Updated ${new Date(data.updatedAt).toLocaleString()}`
                  : 'Verbatim speech from the recording'}
              </CardDescription>
            </div>
          </AccordionTrigger>
          <AccordionContent className="px-6 pb-6">
            <div className="space-y-3">
              {isLoading ? (
                <p className="text-sm text-muted-foreground">Loading transcript...</p>
              ) : null}

              {error ? (
                <p className="rounded-md border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
                  {error}
                </p>
              ) : null}

              {!isLoading && !error && !hasSegments && turns.length === 0 ? (
                <p className="rounded-md border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                  No transcript is available for this meeting.
                </p>
              ) : null}

              {!isLoading && !error && hasSegments ? (
                <ol className="space-y-3">
                  {segments?.map((segment) => (
                    <li
                      key={segment.id}
                      id={`transcript-${segment.id}`}
                      className="scroll-mt-6 space-y-1 rounded-md border border-border p-3"
                    >
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="font-mono text-xs text-muted-foreground">
                          {formatClock(segment.startMs)}
                        </span>
                        {segment.speakerLabel ? (
                          <span className="text-sm font-medium">{segment.speakerLabel}</span>
                        ) : null}
                      </div>
                      <p className="text-sm leading-relaxed">{segment.text}</p>
                    </li>
                  ))}
                </ol>
              ) : null}

              {!isLoading && !error && !hasSegments && turns.length > 0 ? (
                <ol className="space-y-3">
                  {turns.map((turn) => (
                    <li
                      key={turn.id}
                      className="space-y-1 rounded-md border border-border p-3"
                    >
                      {turn.timestamp || turn.speaker ? (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          {turn.timestamp ? (
                            <span className="font-mono text-xs text-muted-foreground">
                              {turn.timestamp}
                            </span>
                          ) : null}
                          {turn.speaker ? (
                            <span className="text-sm font-medium">{turn.speaker}</span>
                          ) : null}
                        </div>
                      ) : null}
                      <p className="text-sm leading-relaxed">{turn.text}</p>
                    </li>
                  ))}
                </ol>
              ) : null}
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </Card>
  );
}
