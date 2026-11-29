import { Navigate, Outlet, useSearchParams } from 'react-router-dom';

import { FullPageLoader } from '@/components/FullPageLoader';

import { safeNextPath } from './redirect';
import { useAuth } from './AuthProvider';

export function GuestRoute() {
  const { status } = useAuth();
  const [searchParams] = useSearchParams();

  if (status === 'loading') {
    return <FullPageLoader label="Checking your session..." />;
  }

  if (status === 'authenticated') {
    return <Navigate to={safeNextPath(searchParams.get('next'))} replace />;
  }

  return <Outlet />;
}
