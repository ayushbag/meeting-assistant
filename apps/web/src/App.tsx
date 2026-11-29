import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';

import { GuestRoute, ProtectedRoute } from '@/auth';
import { DashboardPage } from '@/pages/Dashboard';
import { FoundationPage } from '@/pages/Foundation';
import { LoginPage } from '@/pages/Login';
import { MeetingsPage } from '@/pages/Meetings';
import { NotFoundPage } from '@/pages/NotFound';
import { RegisterPage } from '@/pages/Register';

const MeetingDetailPage = lazy(() =>
  import('@/pages/MeetingDetail').then((module) => ({ default: module.MeetingDetailPage })),
);

export function App() {
  return (
    <Routes>
      <Route path="/" element={<FoundationPage />} />
      <Route path="/foundation" element={<FoundationPage />} />

      <Route element={<GuestRoute />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
      </Route>

      <Route element={<ProtectedRoute />}>
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/meetings" element={<MeetingsPage />} />
        <Route
          path="/meetings/:meetingId"
          element={
            <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading meeting...</div>}>
              <MeetingDetailPage />
            </Suspense>
          }
        />
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
