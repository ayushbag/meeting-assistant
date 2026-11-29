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

export function Transcript({ data, isLoading = false, error }: TranscriptProps) {
  const turns = useMemo(() => parseTranscript(data?.content), [data?.content]);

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

              {!isLoading && !error && turns.length === 0 ? (
                <p className="rounded-md border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                  No transcript is available for this meeting.
                </p>
              ) : null}

              {!isLoading && !error && turns.length > 0 ? (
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
