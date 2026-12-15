import { ChevronDown, Languages } from "lucide-react";
import { isQuestionLanguage, type QuestionLanguage, type questionDisplay } from "@/lib/questionLanguage";

export function LanguagePicker({ language, changeLanguage }: {
  language: QuestionLanguage;
  changeLanguage: (language: QuestionLanguage) => void;
}) {
  return (
    <label className="relative inline-flex shrink-0 items-center rounded-full border border-border/80 bg-card/85 shadow-sm focus-within:ring-2 focus-within:ring-ring">
      <Languages aria-hidden="true" className="pointer-events-none absolute left-3 size-4 text-primary" />
      <select
        aria-label="Question language / Idioma de las preguntas"
        className="h-10 cursor-pointer appearance-none rounded-full bg-transparent pl-9 pr-8 text-xs font-semibold text-foreground outline-none hover:bg-secondary/40"
        value={language}
        onChange={(event) => {
          const value = event.currentTarget.value;
          if (isQuestionLanguage(value)) changeLanguage(value);
        }}
      >
        <option lang="en" value="en">English</option>
        <option lang="es" value="es">Español</option>
        <option value="both">Bilingual</option>
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 size-3.5 text-muted-foreground" />
    </label>
  );
}

export function QuestionWording({ display, quoted = false }: {
  display: ReturnType<typeof questionDisplay>;
  quoted?: boolean;
}) {
  const wrap = (text: string) => quoted ? `“${text}”` : text;
  return (
    <>
      <span lang={display.language === "es" ? "es" : "en"}>{wrap(display.primary)}</span>
      {display.secondary && (
        <span lang="es" className="mt-3 block border-t border-border/80 pt-3 font-medium leading-snug text-foreground/85">
          {wrap(display.secondary)}
        </span>
      )}
      {display.fallback && (
        <span lang="es" className="mt-2 block text-xs font-medium tracking-normal text-muted-foreground">
          Solo en inglés
        </span>
      )}
    </>
  );
}
