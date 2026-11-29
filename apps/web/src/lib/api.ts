import { API_BASE_URL } from '@/lib/env';
import { queryClient } from '@/lib/query-client';

export type ApiValidationIssue = {
  field: string;
  message: string;
};

type ApiErrorBody = {
  message?: unknown;
  errorCode?: unknown;
  error?: unknown;
};

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly errorCode?: string,
    public readonly details?: ApiValidationIssue[],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type ApiFetchOptions = Omit<RequestInit, 'body' | 'headers'> & {
  body?: unknown;
  headers?: HeadersInit;
  skipRefresh?: boolean;
  redirectOnUnauthorized?: boolean;
};

type RequestResult = {
  response: Response;
  data: unknown;
};

function isValidationIssue(value: unknown): value is ApiValidationIssue {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const issue = value as Record<string, unknown>;
  return typeof issue.field === 'string' && typeof issue.message === 'string';
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();

  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function buildApiError(response: Response, data: unknown, fallback: string): ApiError {
  const body = (typeof data === 'object' && data !== null ? data : {}) as ApiErrorBody;
  const message =
    typeof body.message === 'string' && body.message.trim() ? body.message : fallback;
  const errorCode = typeof body.errorCode === 'string' ? body.errorCode : undefined;
  const details = Array.isArray(body.error) ? body.error.filter(isValidationIssue) : undefined;

  return new ApiError(message, response.status, errorCode, details);
}

function isAuthPath(path: string): boolean {
  return path.startsWith('/auth/');
}

function redirectToLogin(): void {
  if (typeof window === 'undefined') {
    return;
  }

  if (window.location.pathname === '/login' || window.location.pathname === '/register') {
    return;
  }

  const next = `${window.location.pathname}${window.location.search}`;
  queryClient.clear();
  window.location.assign(`/login?next=${encodeURIComponent(next)}`);
}

async function request(path: string, init: RequestInit): Promise<RequestResult> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    credentials: 'include',
  });
  const data = await readBody(response);

  return { response, data };
}

export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const {
    body,
    headers,
    skipRefresh = false,
    redirectOnUnauthorized = true,
    ...rest
  } = options;

  const mergedHeaders = new Headers(headers);
  const init: RequestInit = {
    ...rest,
    credentials: 'include',
    headers: mergedHeaders,
  };

  if (body !== undefined) {
    if (body instanceof FormData) {
      init.body = body;
    } else {
      if (!mergedHeaders.has('Content-Type')) {
        mergedHeaders.set('Content-Type', 'application/json');
      }
      init.body = JSON.stringify(body);
    }
  }

  let result = await request(path, init);

  const shouldRefresh =
    result.response.status === 401 && !skipRefresh && !isAuthPath(path);

  if (shouldRefresh) {
    const refreshResult = await request('/auth/refresh', {
      method: 'POST',
      credentials: 'include',
    });

    if (refreshResult.response.ok) {
      result = await request(path, init);
    } else if (redirectOnUnauthorized) {
      redirectToLogin();
    }
  }

  if (!result.response.ok) {
    if (
      result.response.status === 401 &&
      redirectOnUnauthorized &&
      !isAuthPath(path)
    ) {
      redirectToLogin();
    }

    throw buildApiError(
      result.response,
      result.data,
      `Request failed with status ${result.response.status}`,
    );
  }

  return result.data as T;
}

export function getApiErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.details?.length) {
      return error.details.map((detail) => `${detail.field}: ${detail.message}`).join('\n');
    }

    return error.message || fallback;
  }

  return fallback;
}
