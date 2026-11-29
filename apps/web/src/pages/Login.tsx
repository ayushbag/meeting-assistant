import { LoaderCircle } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { Button, Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle, Input } from '@repo/ui';

import { AuthError } from '@/components/AuthError';
import { AuthGoogleButton, safeNextPath, useAuth } from '@/auth';
import { getApiErrorMessage } from '@/lib/api';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(() => {
    const oauthError = searchParams.get('error');
    return oauthError ? `Google sign-in failed: ${oauthError}` : null;
  });
  const [isSubmitting, setIsSubmitting] = useState(false);

  const rawNext = searchParams.get('next');
  const next = safeNextPath(rawNext);
  const registerHref = rawNext ? `/register?next=${encodeURIComponent(rawNext)}` : '/register';

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      await login({ email, password });
      navigate(next, { replace: true });
    } catch (submitError) {
      setError(getApiErrorMessage(submitError, 'Unable to sign in. Please try again.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-2xl">Welcome back</CardTitle>
          <CardDescription>Sign in to continue to MeetingLens.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <AuthGoogleButton />

          <div className="flex items-center gap-3 text-xs uppercase tracking-wide text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            or sign in with email
            <span className="h-px flex-1 bg-border" />
          </div>

          <form className="space-y-4" onSubmit={handleSubmit}>
            <AuthError message={error} />

            <div className="grid gap-2">
              <label className="text-sm font-medium" htmlFor="login-email">
                Email
              </label>
              <Input
                id="login-email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </div>

            <div className="grid gap-2">
              <label className="text-sm font-medium" htmlFor="login-password">
                Password
              </label>
              <Input
                id="login-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                minLength={8}
                required
              />
            </div>

            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? (
                <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              ) : null}
              {isSubmitting ? 'Signing in...' : 'Sign in'}
            </Button>
          </form>
        </CardContent>
        <CardFooter className="justify-center text-sm text-muted-foreground">
          <span>Don&apos;t have an account?</span>
          <Button asChild variant="link" size="sm">
            <Link to={registerHref}>Create one</Link>
          </Button>
        </CardFooter>
      </Card>
    </main>
  );
}
