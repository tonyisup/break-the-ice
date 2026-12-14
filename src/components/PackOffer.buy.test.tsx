import { ConvexError } from "convex/values";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAction, useMutation, useQuery } from "convex/react";
import { PackOffer } from "./PackOffer";

// The pack on sale (VITE_PACKS_ENABLED): the button opens Stripe Checkout.
vi.mock("convex/react", () => ({
  useAction: vi.fn(),
  useMutation: vi.fn(),
  useQuery: vi.fn(),
}));
let isSignedIn = true;
vi.mock("@clerk/clerk-react", () => ({
  useAuth: () => ({ isSignedIn }),
  SignInButton: ({ children }: { children: React.ReactNode }) => <div data-testid="sign-in">{children}</div>,
}));
const captureAnalytics = vi.fn();
vi.mock("@/lib/analytics", () => ({
  captureAnalytics: (...args: unknown[]) => captureAnalytics(...args),
}));
const leaveTo = vi.fn();
vi.mock("@/lib/navigation", () => ({ leaveTo: (url: string) => leaveTo(url) }));

const OFFER = "pack-25-usd-5";
const record = vi.fn();
const startCheckout = vi.fn();
const buyButton = { name: "Get 25 more for $5" };

beforeEach(() => {
  vi.stubEnv("VITE_PACKS_ENABLED", "true");
  isSignedIn = true;
  captureAnalytics.mockClear();
  leaveTo.mockClear();
  record.mockReset().mockResolvedValue(null);
  startCheckout.mockReset();
  vi.mocked(useMutation).mockReturnValue(record as unknown as ReturnType<typeof useMutation>);
  vi.mocked(useAction).mockReturnValue(startCheckout);
  vi.mocked(useQuery).mockReturnValue(undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("opens Stripe Checkout for the pack, and still records the request", async () => {
  startCheckout.mockResolvedValue({ url: "https://checkout.stripe.com/c/pay/cs_test_1" });
  render(<PackOffer surface="feed" />);
  expect(record).toHaveBeenCalledWith({ offer: OFFER, surface: "feed", step: "shown" });

  fireEvent.click(screen.getByRole("button", buyButton));
  expect(screen.getByRole("button", { name: "Opening checkout…" })).toBeDisabled();
  expect(record).toHaveBeenLastCalledWith({ offer: OFFER, surface: "feed", step: "asked" });
  expect(captureAnalytics).toHaveBeenCalledWith("pack_checkout_started", { surface: "feed", offer: OFFER });
  await vi.waitFor(() => expect(leaveTo).toHaveBeenCalledWith("https://checkout.stripe.com/c/pay/cs_test_1"));
  expect(startCheckout).toHaveBeenCalledWith({ surface: "feed", origin: window.location.origin, returnPath: "/" });
});

it("says checkout couldn't open and lets the person try again", async () => {
  startCheckout.mockRejectedValueOnce(new Error("Couldn't open checkout. Try again."));
  render(<PackOffer surface="remix" />);
  fireEvent.click(screen.getByRole("button", buyButton));
  expect(await screen.findByText("Couldn't open checkout. Try again.")).toBeInTheDocument();
  expect(leaveTo).not.toHaveBeenCalled();

  startCheckout.mockResolvedValue({ url: "https://checkout.stripe.com/c/pay/cs_test_2" });
  fireEvent.click(screen.getByRole("button", buyButton));
  await vi.waitFor(() => expect(leaveTo).toHaveBeenCalledWith("https://checkout.stripe.com/c/pay/cs_test_2"));
});

it("asks the buyer to wait when checkout is rate limited", async () => {
  startCheckout.mockRejectedValueOnce(new ConvexError({ code: "CHECKOUT_RATE_LIMITED" }));
  render(<PackOffer surface="feed" />);
  fireEvent.click(screen.getByRole("button", buyButton));
  expect(await screen.findByText(/Too many checkout attempts/)).toBeInTheDocument();
  expect(leaveTo).not.toHaveBeenCalled();
});

it("asks a signed-out visitor to sign in instead of opening checkout", () => {
  isSignedIn = false;
  render(<PackOffer surface="feed" />);
  expect(screen.getByTestId("sign-in")).toContainElement(screen.getByRole("button", { name: "Sign in to buy more" }));
  expect(screen.queryByRole("button", buyButton)).toBeNull();
  expect(record).not.toHaveBeenCalled();
  expect(startCheckout).not.toHaveBeenCalled();
});

// Value: protects=coming back from Stripe with the Back button leaves a working Buy button; fails_when=the pageshow reset is removed;
// why_new=pass 1 review finding; seam=none; no_claim=a real browser's back-forward cache (simulated with a pageshow event)
it("puts the Buy button back when the page is restored from the back-forward cache", async () => {
  startCheckout.mockResolvedValue({ url: "https://checkout.stripe.com/c/pay/cs_test_1" });
  render(<PackOffer surface="feed" />);
  fireEvent.click(screen.getByRole("button", buyButton));
  await vi.waitFor(() => expect(leaveTo).toHaveBeenCalled());
  expect(screen.getByRole("button", { name: "Opening checkout…" })).toBeDisabled();

  act(() => {
    window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  });
  expect(screen.getByRole("button", buyButton)).toBeEnabled();
});
