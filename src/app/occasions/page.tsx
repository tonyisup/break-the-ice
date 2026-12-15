import { LanguagePicker, QuestionWording } from "@/components/QuestionLanguage";
import { questionDisplay } from "@/lib/questionLanguage";
import { useQuestionLanguage } from "@/hooks/useQuestionLanguage";
import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { ArrowRight, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PublicFooter, PublicHeader } from "@/components/PublicChrome";
import { OccasionIcon } from "@/components/OccasionIcon";
import { getOccasionAppUrl, getOccasionPageUrl } from "@/config/occasions";
import { useTheme } from "@/hooks/useTheme";

export default function OccasionsPage() {
  useTheme();
  const picker = useQuestionLanguage("occasions");
  const occasions = useQuery(api.core.occasions.listOccasions, {});

  // Links to this page sit mid-page and in the footer; open it at the top.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return (
    <div className="landing-page deck-canvas relative isolate min-h-[100dvh] text-foreground flex flex-col">
      <PublicHeader />

      <main className="flex-1">
        <section className="mx-auto w-full max-w-6xl px-5 py-14 md:px-10 md:py-20">
          <div className="max-w-2xl">
            <p className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-bold uppercase tracking-[0.14em] text-primary shadow-sm">
              <Sparkles className="size-3.5" aria-hidden="true" />
              Browse by moment
            </p>
            <h1 className="mt-5 text-[clamp(2.2rem,4.5vw,3.75rem)] font-extrabold leading-[1.08] tracking-[-0.035em] text-balance text-foreground">
              Pick the occasion. Skip the small talk.
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-muted-foreground md:text-lg">
              Choose a curated deck matched to who you’re with—preview sample cards or jump straight into its hand-picked deck.
            </p>
          </div>

          {occasions?.some((occasion) => occasion.previewSpanish) && (
            <div className="mt-6">
              <LanguagePicker {...picker} />
            </div>
          )}

          {occasions?.length === 0 && (
            <p className="mt-12 text-base text-muted-foreground">
              New decks are on their way.{" "}
              <Link to="/app" className="font-semibold text-foreground underline underline-offset-4">
                Browse every question
              </Link>{" "}
              in the meantime.
            </p>
          )}

          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-busy={occasions === undefined}>
            {occasions === undefined &&
              Array.from({ length: 6 }, (_, index) => (
                <div key={index} aria-hidden="true" className="deck-card h-64 animate-pulse bg-card/60" />
              ))}
            {occasions?.map((occasion) => {
              const preview = occasion.preview;
              return (
                <article
                  key={occasion.slug}
                  className="deck-card flex flex-col justify-between overflow-hidden transition-transform duration-200 hover:-translate-y-0.5"
                >
                  <div
                    aria-hidden="true"
                    className="h-1.5 w-full"
                    style={{ backgroundColor: occasion.accentColor }}
                  />
                  <div className="flex flex-1 flex-col justify-between p-6">
                    <div>
                      <div className="flex items-center gap-3">
                        <span
                          className="inline-flex size-10 items-center justify-center rounded-2xl border border-border/80 bg-secondary/60"
                          style={{ color: occasion.accentColor }}
                        >
                          <OccasionIcon
                            name={occasion.icon}
                            className="size-5"
                            aria-hidden="true"
                          />
                        </span>
                        <h2 className="text-xl font-bold tracking-[-0.02em] text-card-foreground">
                          <Link
                            to={getOccasionPageUrl(occasion)}
                            className="hover:underline underline-offset-4"
                          >
                            {occasion.name}
                          </Link>
                        </h2>
                      </div>

                      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                        {occasion.tagline}
                      </p>

                      {preview && (
                        <blockquote className="mt-4 rounded-2xl border border-border/70 bg-secondary/40 px-4 py-3 text-sm font-medium leading-snug text-card-foreground">
                          <QuestionWording display={questionDisplay(preview, occasion.previewSpanish, picker.language)} quoted />
                        </blockquote>
                      )}
                    </div>

                    <div className="mt-6 flex flex-wrap items-center gap-2.5">
                      <Button asChild size="sm" className="rounded-full px-4 font-semibold">
                        <Link to={getOccasionAppUrl(occasion)}>
                          Open deck <ArrowRight className="size-3.5" aria-hidden="true" />
                        </Link>
                      </Button>
                      <Button
                        asChild
                        size="sm"
                        variant="ghost"
                        className="rounded-full px-3 font-semibold text-muted-foreground hover:text-foreground"
                      >
                        <Link to={getOccasionPageUrl(occasion)}>Sample cards</Link>
                      </Button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
