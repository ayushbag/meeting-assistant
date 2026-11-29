import { Button } from '@repo/ui';

import { API_BASE_URL } from '@/lib/env';

export function AuthGoogleButton({ label = 'Continue with Google' }: { label?: string }) {
  return (
    <Button asChild variant="outline" className="w-full">
      <a href={`${API_BASE_URL}/auth/google`}>{label}</a>
    </Button>
  );
}
