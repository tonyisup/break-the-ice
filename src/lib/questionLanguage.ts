export type QuestionLanguage = "en" | "es" | "both";

export function isQuestionLanguage(value: unknown): value is QuestionLanguage {
  return value === "en" || value === "es" || value === "both";
}

export function questionDisplay(english: string, spanish: string | undefined, preference: QuestionLanguage) {
  const language = spanish ? preference : "en";
  const primary = language === "es" && spanish ? spanish : english;
  const secondary = language === "both" ? spanish : undefined;
  return {
    language,
    primary,
    secondary,
    fallback: !spanish && preference !== "en",
    text: secondary ? `${primary}\n\n${secondary}` : primary,
  };
}

/** Only supported language values can become part of a share URL. */
export function languageSuffix(language: QuestionLanguage) {
  return language === "en" ? "" : `?lang=${language}`;
}
