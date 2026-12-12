import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { UserMenu } from "./UserMenu";

let isSignedIn = true;

vi.mock("@clerk/clerk-react", () => ({
  useClerk: () => ({ signOut: vi.fn(), openSignIn: vi.fn(), openUserProfile: vi.fn() }),
  useUser: () => ({ user: isSignedIn ? { fullName: "Sam" } : null }),
}));
vi.mock("convex/react", () => ({
  Authenticated: ({ children }: { children: React.ReactNode }) => (isSignedIn ? <>{children}</> : null),
  Unauthenticated: ({ children }: { children: React.ReactNode }) => (isSignedIn ? null : <>{children}</>),
}));
vi.mock("@/hooks/useTheme", () => ({ useTheme: () => ({ theme: "system", setTheme: vi.fn() }) }));

it.each([
  ["signed in", true, "Sign Out"],
  ["signed out", false, "Sign In"],
])("links to the About page when %s", async (_, signedIn, accountItem) => {
  isSignedIn = signedIn;
  render(<MemoryRouter><UserMenu /></MemoryRouter>);
  fireEvent.keyDown(screen.getByRole("button", { name: "Account menu" }), { key: "Enter" });
  expect(await screen.findByRole("menuitem", { name: accountItem })).toBeInTheDocument();
  expect(screen.getByRole("menuitem", { name: "About" })).toHaveAttribute("href", "/about");
});
