import { useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router-dom';

import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Input,
  cn,
} from '@repo/ui';

import { ThemeToggle } from '@/components/ThemeToggle';
import { API_BASE_URL } from '@/lib/env';
import { useTheme } from '@/providers/ThemeProvider';

const tokenSwatches = [
  { label: 'Background', className: 'bg-background text-foreground' },
  { label: 'Card', className: 'bg-card text-card-foreground' },
  { label: 'Muted', className: 'bg-muted text-muted-foreground' },
  { label: 'Accent', className: 'bg-accent text-accent-foreground' },
  { label: 'Primary', className: 'bg-primary text-primary-foreground' },
  { label: 'Destructive', className: 'bg-destructive text-destructive-foreground' },
  { label: 'Sidebar', className: 'bg-sidebar text-sidebar-foreground' },
];

const chartSwatches = [
  'bg-chart-1',
  'bg-chart-2',
  'bg-chart-3',
  'bg-chart-4',
  'bg-chart-5',
];

export function FoundationPage() {
  const { theme } = useTheme();
  const queryClient = useQueryClient();
  const { pathname } = useLocation();

  const queryCount = queryClient.getQueryCache().getAll().length;

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto w-full max-w-5xl space-y-8 p-6 md:p-10">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
              Foundation verification
            </p>
            <h1 className="text-3xl font-semibold tracking-tight">MeetingLens UI foundation</h1>
            <p className="text-sm text-muted-foreground">
              Route: <span className="font-mono text-foreground">{pathname}</span>
            </p>
          </div>
          <ThemeToggle />
        </header>

        <Card>
          <CardHeader>
            <CardTitle>Shared components are connected</CardTitle>
            <CardDescription>
              Button, Card and Input are imported from the shared <code>@repo/ui</code> package.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex flex-wrap gap-3">
              <Button>Primary</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="outline">Outline</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="destructive">Destructive</Button>
            </div>

            <div className="grid max-w-sm gap-2">
              <label className="text-sm font-medium" htmlFor="foundation-input">
                Theme-aware input
              </label>
              <Input id="foundation-input" placeholder="Type something to test focus styles" />
            </div>

            <div className="space-y-3">
              <p className="text-sm font-medium">Semantic theme tokens</p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {tokenSwatches.map((token) => (
                  <div
                    key={token.label}
                    className={cn(
                      'rounded-md border border-border p-3 text-sm font-medium shadow-sm',
                      token.className,
                    )}
                  >
                    {token.label}
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                {chartSwatches.map((className, index) => (
                  <div
                    key={className}
                    className={cn('h-8 flex-1 rounded-md border border-border', className)}
                    aria-label={`Chart token ${index + 1}`}
                  />
                ))}
              </div>
            </div>
          </CardContent>
          <CardFooter className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              Active theme: <span className="font-medium text-foreground">{theme}</span>
            </p>
            <Button asChild variant="link" size="sm">
              <Link to="/foundation">Open /foundation route</Link>
            </Button>
          </CardFooter>
        </Card>

        <Card className="bg-sidebar text-sidebar-foreground">
          <CardHeader>
            <CardTitle>Providers and environment ready</CardTitle>
            <CardDescription className="text-sidebar-foreground/70">
              Verification state for the next frontend tasks.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm sm:grid-cols-3">
            <div className="rounded-md bg-sidebar-accent p-3 text-sidebar-accent-foreground">
              React Router: active
            </div>
            <div className="rounded-md bg-sidebar-accent p-3 text-sidebar-accent-foreground">
              TanStack Query: {queryCount} cached queries
            </div>
            <div className="rounded-md bg-sidebar-accent p-3 text-sidebar-accent-foreground">
              API base: <span className="font-mono">{API_BASE_URL}</span>
            </div>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
