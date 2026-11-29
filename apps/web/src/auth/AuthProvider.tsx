import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { apiFetch } from '@/lib/api';
import { queryClient } from '@/lib/query-client';

import type {
  AuthContextValue,
  AuthResponse,
  AuthStatus,
  AuthUser,
  LoginInput,
  RegisterInput,
} from './types';

const CACHE_KEY = 'meetinglens:user';

const AuthContext = createContext<AuthContextValue | null>(null);

function isAuthUser(value: unknown): value is AuthUser {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const candidate = value as Record<string, unknown>;

  return (
    typeof candidate.id === 'string' &&
    typeof candidate.name === 'string' &&
    typeof candidate.email === 'string' &&
    (candidate.createdAt === undefined || typeof candidate.createdAt === 'string')
  );
}

function readCachedUser(): AuthUser | null {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const raw = window.localStorage.getItem(CACHE_KEY);

    if (!raw) {
      return null;
    }

    const parsed: unknown = JSON.parse(raw);
    return isAuthUser(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function cacheUser(user: AuthUser): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(user));
  } catch {
    // Ignore storage failures; in-memory state is authoritative.
  }
}

function clearCachedUser(): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    window.localStorage.removeItem(CACHE_KEY);
  } catch {
    // Ignore storage failures.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(() => readCachedUser());
  const [status, setStatus] = useState<AuthStatus>('loading');
  const hasBootstrapped = useRef(false);

  const bootstrap = useCallback(async () => {
    try {
      await apiFetch<unknown>('/meetings?limit=1', {
        redirectOnUnauthorized: false,
      });
      setStatus('authenticated');
    } catch {
      clearCachedUser();
      setUser(null);
      setStatus('unauthenticated');
    }
  }, []);

  useEffect(() => {
    if (hasBootstrapped.current) {
      return;
    }

    hasBootstrapped.current = true;
    void bootstrap();
  }, [bootstrap]);

  const login = useCallback(async (input: LoginInput) => {
    const data = await apiFetch<AuthResponse>('/auth/login', {
      method: 'POST',
      body: input,
      skipRefresh: true,
      redirectOnUnauthorized: false,
    });

    cacheUser(data.user);
    setUser(data.user);
    setStatus('authenticated');
    queryClient.clear();
  }, []);

  const register = useCallback(async (input: RegisterInput) => {
    const data = await apiFetch<AuthResponse>('/auth/register', {
      method: 'POST',
      body: input,
      skipRefresh: true,
      redirectOnUnauthorized: false,
    });

    cacheUser(data.user);
    setUser(data.user);
    setStatus('authenticated');
    queryClient.clear();
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/auth/logout', {
        method: 'POST',
        skipRefresh: true,
        redirectOnUnauthorized: false,
      });
    } finally {
      clearCachedUser();
      setUser(null);
      setStatus('unauthenticated');
      queryClient.clear();
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, status, login, register, logout }),
    [user, status, login, register, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider');
  }

  return context;
}
