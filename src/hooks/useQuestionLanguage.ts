import { useState } from "react";
import { captureAnalytics } from "@/lib/analytics";
import { isQuestionLanguage, type QuestionLanguage } from "@/lib/questionLanguage";

const storageKey = "questionLanguage";

function savedLanguage(): QuestionLanguage {
  try {
    const value = window.localStorage.getItem(storageKey);
    if (isQuestionLanguage(value)) return value;
  } catch {
    // Keep the picker usable even with storage blocked.
  }
  return "en";
}

export function useQuestionLanguage(surface: "occasions" | "samples" | "deck" | "shared" | "liked", occasion?: string) {
  const [language, setLanguage] = useState(savedLanguage);
  const changeLanguage = (next: QuestionLanguage) => {
    setLanguage(next);
    try {
      window.localStorage.setItem(storageKey, next);
    } catch {
      // The choice still applies to this page.
    }
    captureAnalytics("question_language_changed", { language: next, surface, occasion });
  };
  return { language, changeLanguage };
}
