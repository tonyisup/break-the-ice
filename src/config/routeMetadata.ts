import { siteConfig } from "./site.js";

export type PageMetadata = {
  title: string;
  description: string;
  noIndex?: boolean;
};

// Occasion pages (/occasions/<slug>) are curated in the database: the server looks each one up
// (api/page.ts) and the page sets its own metadata once it loads (OccasionDetailPage).
const OCCASION_PATH = /^\/occasions\/([^/]+)$/;

/** The occasion slug in a normalized path such as /occasions/first-date, or null. */
export const occasionSlugFromPath = (pathname: string): string | null =>
  OCCASION_PATH.exec(pathname)?.[1] ?? null;

/** What an occasion page says before, or without, its own copy. */
export const genericOccasionMetadata: PageMetadata = {
  title: "Conversation Starters by Occasion | Break the Ice(berg)",
  description:
    "A hand-picked deck of conversation starters for the moment you're in, from Break the Ice(berg).",
};

export const notFoundMetadata: PageMetadata = {
  title: `Page Not Found | ${siteConfig.name}`,
  description: "The page you requested could not be found.",
  noIndex: true,
};

export const publicRouteMetadata: Record<string, PageMetadata> = {
  "/": {
    title: siteConfig.defaultTitle,
    description: siteConfig.defaultDescription,
  },
  "/occasions": {
    title: "Icebreaker Questions by Occasion | Break the Ice(berg)",
    description:
      "Browse conversation starters for first dates, dinner parties, road trips, family dinners, game nights, and more.",
  },
  "/about": {
    title: "About | Break the Ice(berg)",
    description:
      "Meet the story behind Break the Ice(berg) and its mission to turn thoughtful questions into genuine connection.",
  },
  "/contact": {
    title: "Contact | Break the Ice(berg)",
    description:
      "Contact Break the Ice(berg) with questions, suggestions, partnerships, or product feedback.",
  },
  "/privacy": {
    title: "Privacy Policy | Break the Ice(berg)",
    description:
      "Read how Break the Ice(berg) collects, uses, stores, and protects your information.",
  },
  "/terms": {
    title: "Terms of Service | Break the Ice(berg)",
    description: "Review the terms that apply when using Break the Ice(berg).",
  },
  "/cookies": {
    title: "Cookie Policy | Break the Ice(berg)",
    description:
      "Learn which cookies and local storage Break the Ice(berg) uses and how to control analytics consent.",
  },
  "/data-retention": {
    title: "Data Retention | Break the Ice(berg)",
    description:
      "Learn how long Break the Ice(berg) retains account and usage information.",
  },
};

export const privateRoutePrefixes = [
  "/app",
  "/liked",
  "/my-questions",
  "/settings",
  "/history",
  "/credits",
  "/unsubscribe",
  "/verify-subscription",
  "/add-question",
  "/admin",
] as const;

export const normalizeRoutePath = (pathname: string) => {
  const trimmedPath = pathname.replace(/^\/+|\/+$/g, "");
  return trimmedPath ? `/${trimmedPath}` : "/";
};

const matchesPrivateRoute = (pathname: string) =>
  privateRoutePrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

export const isKnownRoutePath = (pathname: string) =>
  Boolean(publicRouteMetadata[pathname]) ||
  pathname === "/thank-you" ||
  pathname.startsWith("/question/") ||
  matchesPrivateRoute(pathname);

export const getRouteMetadata = (pathname: string): PageMetadata => {
  const publicMetadata = publicRouteMetadata[pathname];
  if (publicMetadata) return publicMetadata;

  if (pathname === "/thank-you") {
    return {
      title: "Message Received | Break the Ice(berg)",
      description: "Your message has been sent to Break the Ice(berg).",
      noIndex: true,
    };
  }

  if (pathname.startsWith("/question/")) {
    return {
      title: "Conversation Question | Break the Ice(berg)",
      description: "Open a conversation starter from Break the Ice(berg).",
    };
  }

  if (matchesPrivateRoute(pathname)) {
    // Each app page names itself in the tab, so a row of tabs can be told apart.
    const pageNames: Record<string, string> = {
      "/app": "Questions",
      "/liked": "Liked",
      "/my-questions": "My questions",
      "/history": "History",
      "/settings": "Settings",
      "/credits": "Credits",
    };
    const pageName = Object.entries(pageNames).find(
      ([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    )?.[1];
    return {
      title: `${pageName ?? "App"} | ${siteConfig.name}`,
      description: "Your Break the Ice(berg) question library and settings.",
      noIndex: true,
    };
  }

  if (occasionSlugFromPath(pathname)) return genericOccasionMetadata;

  return notFoundMetadata;
};
