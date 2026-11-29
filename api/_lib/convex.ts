import { ConvexHttpClient } from "convex/browser";

/** A Convex client for the deployment the app uses, or null when none is configured. */
export const convexClient = (): ConvexHttpClient | null => {
  const url = process.env.VITE_CONVEX_URL || process.env.CONVEX_URL || process.env.NEXT_PUBLIC_CONVEX_URL;
  return url ? new ConvexHttpClient(url) : null;
};

/** How long a page or the sitemap waits for Convex before falling back. */
export const CONVEX_LOOKUP_TIMEOUT_MS = 1500;

/**
 * Settles like `promise`, or rejects once `ms` pass first, so a stalled Convex call falls back
 * instead of holding the response until the function's time limit.
 */
export const withTimeout = <T>(promise: Promise<T>, ms = CONVEX_LOOKUP_TIMEOUT_MS): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Convex lookup timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};
