import "server-only";

import { getServerEnv } from "@/env";
import { AppError } from "@/lib/errors";

/** In-process per-source throttle. Distributed throttling belongs to the worker layer. */
export class RateLimiter {
  private readonly lastRun = new Map<string, number>();
  private readonly chains = new Map<string, Promise<void>>();

  constructor(private readonly minIntervalMs: number) {}

  async acquire(key: string): Promise<void> {
    if (this.minIntervalMs <= 0) return;
    const previous = this.chains.get(key) ?? Promise.resolve();
    const next = previous.then(async () => {
      const wait = this.minIntervalMs - (Date.now() - (this.lastRun.get(key) ?? 0));
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      this.lastRun.set(key, Date.now());
    });
    this.chains.set(key, next);
    try {
      await next;
    } finally {
      if (this.chains.get(key) === next) this.chains.delete(key);
    }
  }
}

let limiter: RateLimiter | null = null;

export function getSourceRateLimiter(): RateLimiter {
  if (!limiter) limiter = new RateLimiter(getServerEnv().JOB_SOURCE_MIN_INTERVAL_MS);
  return limiter;
}

export type SourceFetchOptions = {
  url: string;
  sourceKey: string;
  fetch: typeof fetch;
  signal?: AbortSignal;
  init?: RequestInit;
};

/**
 * GET/HEAD only. Retries transient failures with backoff and honours Retry-After.
 * Never sends credentials or follows redirects to unapproved hosts.
 */
export async function fetchSourceJson<T>(options: SourceFetchOptions): Promise<T> {
  const env = getServerEnv();
  const method = options.init?.method ?? "GET";
  if (method !== "GET" && method !== "HEAD") {
    throw new AppError(
      "VALIDATION_ERROR",
      "Job source adapters only perform read-only requests.",
    );
  }

  await getSourceRateLimiter().acquire(options.sourceKey);
  let lastError: string | null = null;

  for (let attempt = 0; attempt <= env.JOB_SOURCE_MAX_RETRIES; attempt += 1) {
    const timeout = AbortSignal.timeout(env.JOB_SOURCE_TIMEOUT_MS);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    try {
      const response = await options.fetch(options.url, {
        ...options.init,
        method,
        signal,
        redirect: "error",
        headers: { Accept: "application/json", ...options.init?.headers },
      });

      if (response.status === 429 || response.status >= 500) {
        lastError = `Job source responded with ${response.status}`;
        if (attempt < env.JOB_SOURCE_MAX_RETRIES) {
          const retryAfter = Number(response.headers.get("retry-after"));
          const delay =
            Number.isFinite(retryAfter) && retryAfter > 0
              ? Math.min(retryAfter * 1000, 10_000)
              : 250 * 2 ** attempt;
          await new Promise((resolve) => setTimeout(resolve, delay));
          continue;
        }
        throw new AppError("UPSTREAM_ERROR", lastError);
      }

      if (response.status === 404) {
        throw new AppError("NOT_FOUND", "Job posting is no longer available.");
      }
      if (!response.ok) {
        throw new AppError(
          "UPSTREAM_ERROR",
          `Job source responded with ${response.status}`,
        );
      }
      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof AppError) throw error;
      lastError = error instanceof Error ? error.message : "Unknown job source error";
      if (attempt < env.JOB_SOURCE_MAX_RETRIES) {
        await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
        continue;
      }
      throw new AppError("UPSTREAM_ERROR", lastError ?? "Job source request failed.");
    }
  }

  throw new AppError("UPSTREAM_ERROR", lastError ?? "Job source request failed.");
}
