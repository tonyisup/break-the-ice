import type { Doc, Id } from "../_generated/dataModel.js";
import type { QueryCtx } from "../_generated/server.js";

/*
 * A reader's hidden styles and tones, resolved to every version's id and slug so questions
 * filed under an older version, or under a slug only, are hidden too.
 */

export type QuestionPreferenceFilters = {
	hiddenStyleIds: Set<string>;
	hiddenStyleSlugs: Set<string>;
	hiddenToneIds: Set<string>;
	hiddenToneSlugs: Set<string>;
};

export async function resolveQuestionPreferenceFilters(
	ctx: QueryCtx,
	hiddenStyles: Id<"styles">[],
	hiddenTones: Id<"tones">[],
): Promise<QuestionPreferenceFilters> {
	const [hiddenStyleDocs, hiddenToneDocs] = await Promise.all([
		Promise.all(hiddenStyles.map((styleId) => ctx.db.get(styleId))),
		Promise.all(hiddenTones.map((toneId) => ctx.db.get(toneId))),
	]);
	const hiddenStyleSlugs = new Set(
		hiddenStyleDocs
			.filter((style): style is Doc<"styles"> => style !== null)
			.map((style) => style.slug ?? style.id),
	);
	const hiddenToneSlugs = new Set(
		hiddenToneDocs
			.filter((tone): tone is Doc<"tones"> => tone !== null)
			.map((tone) => tone.slug ?? tone.id),
	);
	const [hiddenStyleVersions, hiddenToneVersions] = await Promise.all([
		Promise.all(
			Array.from(hiddenStyleSlugs).map((slug) =>
				ctx.db.query("styles").withIndex("by_slug", (q) => q.eq("slug", slug)).collect(),
			),
		),
		Promise.all(
			Array.from(hiddenToneSlugs).map((slug) =>
				ctx.db.query("tones").withIndex("by_slug", (q) => q.eq("slug", slug)).collect(),
			),
		),
	]);

	return {
		hiddenStyleIds: new Set([
			...hiddenStyles.map((styleId) => styleId.toString()),
			...hiddenStyleVersions.flat().map((style) => style._id.toString()),
		]),
		hiddenStyleSlugs,
		hiddenToneIds: new Set([
			...hiddenTones.map((toneId) => toneId.toString()),
			...hiddenToneVersions.flat().map((tone) => tone._id.toString()),
		]),
		hiddenToneSlugs,
	};
}

export function isQuestionAllowedByPreferences(
	question: Doc<"questions">,
	filters: QuestionPreferenceFilters,
): boolean {
	if (question.styleId && filters.hiddenStyleIds.has(question.styleId.toString())) {
		return false;
	}
	if (
		(question.styleSlug && filters.hiddenStyleSlugs.has(question.styleSlug)) ||
		(question.style && filters.hiddenStyleSlugs.has(question.style))
	) {
		return false;
	}
	if (question.toneId && filters.hiddenToneIds.has(question.toneId.toString())) {
		return false;
	}
	if (
		(question.toneSlug && filters.hiddenToneSlugs.has(question.toneSlug)) ||
		(question.tone && filters.hiddenToneSlugs.has(question.tone))
	) {
		return false;
	}
	return true;
}
