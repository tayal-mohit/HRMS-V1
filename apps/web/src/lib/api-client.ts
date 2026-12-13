"use client";

import type { ApiErrorResponse } from "@hrms/contracts";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

function readCookie(name: string): string {
  if (typeof document === "undefined") return "";
  const prefix = `${name}=`;
  const match = document.cookie
    .split("; ")
    .find((row) => row.startsWith(prefix));
  return match ? decodeURIComponent(match.slice(prefix.length)) : "";
}

export class ApiRequestError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
  allowRefreshRetry = true
): Promise<T> {
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    const csrf = readCookie("csrf_token");
    if (csrf) headers.set("X-CSRF-Token", csrf);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    method,
    headers,
    credentials: "include",
    cache: "no-store",
  });

  if (res.status === 401 && allowRefreshRetry && !path.includes("/auth/")) {
    const refreshed = await fetch(`${API_BASE}/api/v1/auth/refresh`, {
      method: "POST",
      credentials: "include",
    });
    if (refreshed.ok) {
      return apiFetch<T>(path, init, false);
    }
  }

  if (!res.ok) {
    let errBody: Partial<ApiErrorResponse> = {};
    try {
      errBody = (await res.json()) as Partial<ApiErrorResponse>;
    } catch {
      // non-json error body
    }
    throw new ApiRequestError(
      res.status,
      errBody.code ?? "INTERNAL_ERROR",
      errBody.message ?? `Request failed with status ${res.status}`,
      errBody.details
    );
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
