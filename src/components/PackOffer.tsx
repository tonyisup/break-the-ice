import { useEffect, useRef, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { SignInButton, useAuth } from "@clerk/clerk-react";
import { api } from "../../convex/_generated/api";
import { ERROR_CODES, ERROR_MESSAGES } from "../../convex/constants";
import { convexErrorData } from "../../convex/lib/errorData";
import type { PackSurface } from "../../convex/lib/credits";
import { PACK_OFFER } from "../../convex/lib/packOffer";
import { Button } from "@/components/ui/button";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { captureAnalytics } from "@/lib/analytics";
import { leaveTo } from "@/lib/navigation";

interface PackOfferProps {
  surface: PackSurface;
}

/** Whether packs are on sale in this build (VITE_PACKS_ENABLED; Convex has its own PACKS_ENABLED). */
export function packsOnSale(): boolean {
  return import.meta.env.VITE_PACKS_ENABLED === "true";
}

/**
 * The pack offered in Settings or when free AI generations run out. With packs on sale the button
 * opens Stripe Checkout; before then it records the request to measure demand, says nothing is
 * on sale, then offers to tell them when packs are. The offer is an extra on the page it sits
 * in, so if its data can't load (a backend that doesn't have these functions yet, for one) it
 * shows nothing instead of the page's error.
 */
export function PackOffer({ surface }: PackOfferProps) {
  return (
    <ErrorBoundary fallback={<></>}>
      {packsOnSale() ? <BuyPack surface={surface} /> : <PackOfferContent surface={surface} />}
    </ErrorBoundary>
  );
}

const buyLabel = `Get ${PACK_OFFER.generations} more for $${PACK_OFFER.priceUsd}`;

function BuyPack({ surface }: PackOfferProps) {
  const { isSignedIn } = useAuth();
  const startCheckout = useAction(api.core.credits.startCheckout);
  const record = useMutation(api.core.packInterest.record);
  const [state, setState] = useState<"idle" | "opening" | "failed" | "limited">("idle");
  const reportedShown = useRef(false);

  useEffect(() => {
    if (!isSignedIn || reportedShown.current) return;
    reportedShown.current = true;
    captureAnalytics(surface === "settings" ? "pack_offer_shown" : "ai_limit_shown", { surface });
    void Promise.resolve(record({ offer: PACK_OFFER.id, surface, step: "shown" })).catch(() => {});
  }, [isSignedIn, record, surface]);

  // Coming back from Stripe with the Back button can restore this page as it was left, with
  // the button still opening checkout.
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) setState("idle");
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  const buy = async () => {
    setState("opening");
    captureAnalytics("pack_checkout_started", { surface, offer: PACK_OFFER.id });
    void Promise.resolve(record({ offer: PACK_OFFER.id, surface, step: "asked" })).catch(() => {});
    try {
      const { url } = await startCheckout({
        surface,
        origin: window.location.origin,
        returnPath: `${window.location.pathname}${window.location.search}`,
      });
      leaveTo(url);
    } catch (error) {
      setState(convexErrorData(error)?.code === ERROR_CODES.CHECKOUT_RATE_LIMITED ? "limited" : "failed");
    }
  };

  const label = surface === "settings" ? `Get ${PACK_OFFER.generations} credits for $${PACK_OFFER.priceUsd}` : buyLabel;
  // The feed's limit card is already a live region.
  return (
    <div
      role={surface === "feed" ? undefined : "status"}
      className="flex flex-col items-start gap-2 text-sm leading-relaxed text-muted-foreground"
    >
      {isSignedIn ? (
        <Button
          className="min-h-11 w-fit rounded-full px-5 font-semibold"
          disabled={state === "opening"}
          onClick={() => void buy()}
        >
          {state === "opening" ? "Opening checkout…" : label}
        </Button>
      ) : (
        <SignInButton mode="modal">
          <Button className="min-h-11 w-fit rounded-full px-5 font-semibold">Sign in to buy more</Button>
        </SignInButton>
      )}
      {state === "limited" && <p className="text-destructive">{ERROR_MESSAGES.CHECKOUT_RATE_LIMITED}</p>}
      {state === "failed" && <p className="text-destructive">Couldn't open checkout. Try again.</p>}
      {surface !== "settings" && (
        <p>
          {PACK_OFFER.generations} AI requests that never expire, used after your free ones. Paid securely through Stripe.
        </p>
      )}
    </div>
  );
}

function PackOfferContent({ surface }: PackOfferProps) {
  const mine = useQuery(api.core.packInterest.getMine, {});
  const record = useMutation(api.core.packInterest.record);
  // What this visit did, shown at once without waiting for the saved answer.
  const [asked, setAsked] = useState(false);
  const [notice, setNotice] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const reportedShown = useRef(false);

  const loaded = mine !== undefined;
  const clicked = asked || !!mine?.clicked;
  const notify = notice === "saved" || !!mine?.notify;

  // Count the person as shown the offer once: in the database the first time ever, and in
  // analytics once per visit while the button is what they see.
  useEffect(() => {
    if (!mine || reportedShown.current) return;
    reportedShown.current = true;
    if (!mine.clicked) captureAnalytics("ai_limit_shown", { surface });
    if (!mine.shown) {
      void Promise.resolve(record({ offer: PACK_OFFER.id, surface, step: "shown" })).catch(() => {});
    }
  }, [mine, record, surface]);

  // Nothing until the saved answer is known, so a person who already asked never sees the
  // button again.
  if (!loaded) return null;

  const ask = () => {
    setAsked(true);
    captureAnalytics("pack_offer_clicked", { surface, offer: PACK_OFFER.id });
    // The reply doesn't depend on this save: a failed one only loses the count.
    void Promise.resolve(record({ offer: PACK_OFFER.id, surface, step: "asked" })).catch(() => {});
  };

  // This one is a promise to the person, so it is only confirmed once it is saved.
  const askForNotice = async () => {
    setNotice("saving");
    try {
      await record({ offer: PACK_OFFER.id, surface, step: "notify" });
      setNotice("saved");
      captureAnalytics("pack_notify_requested", { surface, offer: PACK_OFFER.id });
    } catch {
      setNotice("failed");
    }
  };

  // The feed's limit card is already a live region.
  return (
    <div
      role={surface === "feed" ? undefined : "status"}
      className="flex flex-col items-start gap-2 text-sm leading-relaxed text-muted-foreground"
    >
      {!clicked ? (
        <Button className="min-h-11 w-fit rounded-full px-5 font-semibold" onClick={ask}>
          Get {PACK_OFFER.generations} more for ${PACK_OFFER.priceUsd}
        </Button>
      ) : notify ? (
        <p>Thanks. We'll let you know when packs are on sale. Nothing was charged.</p>
      ) : (
        <>
          <p>
            Packs of {PACK_OFFER.generations} AI generations for ${PACK_OFFER.priceUsd} aren't on sale yet, and
            nothing was charged. Want to hear when they are?
          </p>
          <Button
            variant="outline"
            className="min-h-11 rounded-full bg-card px-5 font-semibold"
            disabled={notice === "saving"}
            onClick={() => void askForNotice()}
          >
            Tell me when they're ready
          </Button>
          {notice === "failed" && <p className="text-destructive">That didn't save. Try again.</p>}
        </>
      )}
    </div>
  );
}
