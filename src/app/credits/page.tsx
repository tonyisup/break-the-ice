import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Clock, Loader2 } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { SignInButton, useAuth } from "@clerk/clerk-react";
import { useAction, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { BrandMark } from "@/components/BrandMark";
import { siteConfig } from "@/config/site";
import { useTheme } from "@/hooks/useTheme";

/** How long the page gives the webhook before asking Stripe itself. */
export const CONFIRM_AFTER_MS = 3_000;
/** How long before the page says the credits are on the way, and checks once more. */
export const ON_THE_WAY_AFTER_MS = 60_000;

/**
 * Where Stripe sends a buyer back to (/credits?session_id=…). The credits normally arrive by
 * webhook while Stripe redirects; the page also asks Stripe for the session itself
 * (core/credits.ts:confirmCheckout), so they arrive even when the webhook doesn't.
 */
export default function CreditsPage() {
  useTheme();
  const [params] = useSearchParams();
  const sessionId = params.get("session_id") ?? "";
  const { isLoaded, isSignedIn } = useAuth();
  const currentUser = useQuery(api.core.users.getCurrentUser, isSignedIn ? {} : "skip");
  const purchase = useQuery(api.core.creditPurchases.getMine, isSignedIn && sessionId ? { sessionId } : "skip");
  const confirmCheckout = useAction(api.core.credits.confirmCheckout);
  const [late, setLate] = useState(false);

  const settled = !!purchase && purchase.status !== "pending";

  useEffect(() => {
    if (!isSignedIn || !sessionId || settled) return;
    const confirm = setTimeout(() => {
      void confirmCheckout({ sessionId }).catch(() => {});
    }, CONFIRM_AFTER_MS);
    const onTheWay = setTimeout(() => {
      setLate(true);
      void confirmCheckout({ sessionId, late: true }).catch(() => {});
    }, ON_THE_WAY_AFTER_MS);
    return () => {
      clearTimeout(confirm);
      clearTimeout(onTheWay);
    };
  }, [confirmCheckout, isSignedIn, sessionId, settled]);

  const credits = currentUser?.aiCredits ?? 0;
  const balance = currentUser ? `You have ${credits} ${credits === 1 ? "credit" : "credits"}.` : "";

  let icon = <Loader2 className="size-8 animate-spin" aria-hidden="true" />;
  let eyebrow = "Payment";
  let title = "Adding your credits…";
  let body = "This usually takes a few seconds. You can keep this page open.";
  if (isLoaded && !isSignedIn) {
    icon = <Clock className="size-8" aria-hidden="true" />;
    title = "Sign in to see your credits";
    body = "Credits belong to the account you bought them with.";
  } else if (!sessionId) {
    icon = <CheckCircle2 className="size-8" aria-hidden="true" />;
    eyebrow = "Credits";
    title = currentUser ? balance : "Your credits";
    body = "Credits are used once this cycle's free AI generations run out, and they don't expire.";
  } else if (purchase?.status === "paid") {
    icon = <CheckCircle2 className="size-8" aria-hidden="true" />;
    eyebrow = "Payment received";
    title = `${purchase.credits} credits added`;
    body = `${balance} They're used once this cycle's free AI generations run out, and they don't expire. Stripe has emailed your receipt.`;
  } else if (purchase?.status === "refunded") {
    icon = <CheckCircle2 className="size-8" aria-hidden="true" />;
    eyebrow = "Refunded";
    title = "This purchase was refunded";
    body = balance;
  } else if (purchase?.status === "disputed" && purchase.disputeStatus === "lost") {
    icon = <CheckCircle2 className="size-8" aria-hidden="true" />;
    eyebrow = "Dispute closed";
    title = "The payment was reversed";
    body = `Any unused credits from this purchase are no longer available. ${balance}`;
  } else if (purchase?.status === "disputed") {
    icon = <Clock className="size-8" aria-hidden="true" />;
    eyebrow = "On hold";
    title = "This purchase is on hold";
    body = `The payment is disputed with the bank, so its credits are paused until that's settled. ${balance}`;
  } else if (purchase && purchase.status !== "pending") {
    icon = <Clock className="size-8" aria-hidden="true" />;
    eyebrow = "Payment received";
    title = "We're checking this payment";
    body = `Your payment went through, but its credits weren't added automatically. Write to ${siteConfig.supportEmail} and we'll sort it out.`;
  } else if (late) {
    icon = <Clock className="size-8" aria-hidden="true" />;
    title = "Your credits are on the way";
    body = `Stripe hasn't confirmed the payment yet. This page updates by itself. If nothing changes, write to ${siteConfig.supportEmail}.`;
  }

  return (
    <div className="deck-canvas min-h-[100dvh] px-5 py-8 text-foreground sm:px-8">
      <header className="mx-auto flex w-full max-w-4xl items-center">
        <Link to="/" className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <BrandMark size="sm" labelClassName="text-base" />
        </Link>
      </header>

      <main className="mx-auto flex min-h-[calc(100dvh-7rem)] w-full max-w-4xl items-center py-12">
        <section role="status" aria-live="polite" className="deck-card w-full p-7 sm:p-12 lg:p-14">
          <div className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">{icon}</div>
          <p className="mt-7 text-xs font-bold uppercase tracking-[0.18em] text-primary">{eyebrow}</p>
          <h1 className="mt-3 max-w-2xl text-[clamp(2rem,5vw,3.5rem)] font-extrabold leading-[1.06] tracking-[-0.04em] text-balance text-card-foreground">
            {title}
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">{body}</p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            {isLoaded && !isSignedIn ? (
              <SignInButton mode="modal">
                <Button size="lg" className="min-h-12 rounded-full px-6 font-semibold">Sign in</Button>
              </SignInButton>
            ) : (
              <Button asChild size="lg" className="min-h-12 rounded-full px-6 font-semibold">
                <Link to="/app">
                  Back to questions
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </Button>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
