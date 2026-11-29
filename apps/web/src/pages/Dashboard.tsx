import { LoaderCircle, LogOut } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@repo/ui';

import { useAuth } from '@/auth';

export function DashboardPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const handleLogout = async () => {
    setIsLoggingOut(true);

    try {
      await logout();
      navigate('/login', { replace: true });
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
      <Card className="w-full max-w-lg">
        <CardHeader>
          <CardTitle className="text-2xl">You&apos;re signed in</CardTitle>
          <CardDescription>
            Session cookies are active and authenticated API calls are ready.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="rounded-md border border-border bg-muted/40 p-4">
            <p className="font-medium">{user?.name ?? 'Authenticated user'}</p>
            <p className="text-muted-foreground">{user?.email ?? 'Session restored from cookies'}</p>
          </div>
          <p className="text-muted-foreground">
            Upload a recording and follow its processing timeline from the meeting workspace.
          </p>
        </CardContent>
        <CardFooter className="justify-between gap-3">
          <Button asChild>
            <Link to="/meetings">Open meetings</Link>
          </Button>
          <Button variant="outline" onClick={handleLogout} disabled={isLoggingOut}>
            {isLoggingOut ? (
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <LogOut className="size-4" aria-hidden="true" />
            )}
            {isLoggingOut ? 'Signing out...' : 'Sign out'}
          </Button>
        </CardFooter>
      </Card>
    </main>
  );
}
