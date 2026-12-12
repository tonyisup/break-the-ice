import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import AboutPage from "./page";

vi.mock("@/components/header", () => ({ Header: () => null }));
vi.mock("@/hooks/useTheme", () => ({ useTheme: () => ({}) }));

it("links to the privacy policy and the terms", () => {
  render(<MemoryRouter><AboutPage /></MemoryRouter>);
  expect(screen.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/privacy");
  expect(screen.getByRole("link", { name: "Terms of Service" })).toHaveAttribute("href", "/terms");
});
