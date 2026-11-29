import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui';

import type { SummaryResult } from '@/lib/results';

const markdownComponents: Components = {
  h1: ({ children }) => <h1 className="text-xl font-semibold tracking-tight">{children}</h1>,
  h2: ({ children }) => <h2 className="mt-4 text-lg font-semibold tracking-tight">{children}</h2>,
  h3: ({ children }) => <h3 className="mt-3 text-base font-semibold">{children}</h3>,
  p: ({ children }) => <p className="text-sm leading-relaxed text-foreground">{children}</p>,
  ul: ({ children }) => <ul className="ml-5 list-disc space-y-1 text-sm">{children}</ul>,
  ol: ({ children }) => <ol className="ml-5 list-decimal space-y-1 text-sm">{children}</ol>,
  li: ({ children }) => <li className="leading-relaxed">{children}</li>,
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  blockquote: ({ children }) => (
    <blockquote className="border-l-2 border-primary pl-3 text-sm text-muted-foreground">
      {children}
    </blockquote>
  ),
  code: ({ children }) => (
    <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">{children}</code>
  ),
  pre: ({ children }) => (
    <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">{children}</pre>
  ),
  a: ({ children, href }) =>
    href ? (
      <a
        href={href}
        target="_blank"
        rel="noreferrer noopener"
        className="text-primary underline underline-offset-4"
      >
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
};

function safeUrl(url: string): string {
  return /^(https?:|mailto:)/i.test(url.trim()) ? url : '';
}

type SummaryProps = {
  data?: SummaryResult;
  isLoading?: boolean;
  error?: string | null;
};

export function Summary({ data, isLoading = false, error }: SummaryProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Summary</CardTitle>
        <CardDescription>
          {data?.model
            ? `Generated with ${data.model}${data.promptVersion ? ` · ${data.promptVersion}` : ''}`
            : 'Concise overview of the meeting'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading ? <p className="text-sm text-muted-foreground">Loading summary...</p> : null}

        {error ? (
          <p className="rounded-md border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
            {error}
          </p>
        ) : null}

        {!isLoading && !error && data && data.markdown.trim().length === 0 ? (
          <p className="rounded-md border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            No summary is available for this meeting.
          </p>
        ) : null}

        {!isLoading && !error && data && data.markdown.trim().length > 0 ? (
          <div className="space-y-2 text-foreground">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={markdownComponents}
              urlTransform={safeUrl}
            >
              {data.markdown}
            </ReactMarkdown>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
