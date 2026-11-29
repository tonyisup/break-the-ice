import { ConvexHttpClient } from "convex/browser";

/** A Convex client for the deployment the app uses, or null when none is configured. */
export const convexClient = (): ConvexHttpClient | null => {
  const url = process.env.VITE_CONVEX_URL || process.env.CONVEX_URL || process.env.NEXT_PUBLIC_CONVEX_URL;
  return url ? new ConvexHttpClient(url) : null;
};
