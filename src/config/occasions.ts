import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";

// Occasions live in Convex and are curated in the admin portal (/admin/occasions).
// The public pages and the feed's picker read the published ones.

/** A published occasion as /occasions, the landing page and the feed's picker list it. */
export type OccasionSummary = FunctionReturnType<typeof api.core.occasions.listOccasions>[number];
/** A published occasion's page: its copy and sample cards. */
export type OccasionPage = NonNullable<FunctionReturnType<typeof api.core.occasions.getOccasion>>;

export const OCCASION_PATH_PREFIX = "/occasions/";

export const getOccasionPageUrl = (occasion: Pick<OccasionSummary, "slug">) =>
  `${OCCASION_PATH_PREFIX}${encodeURIComponent(occasion.slug)}`;

export const getOccasionAppUrl = (occasion: Pick<OccasionSummary, "slug">) =>
  `/app?occasion=${encodeURIComponent(occasion.slug)}`;
