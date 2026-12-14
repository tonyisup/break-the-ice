import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import PurchasesPage from "./page";
import { useQuery, useMutation } from "convex/react";

vi.mock("convex/react", () => ({
	useQuery: vi.fn(),
	useMutation: vi.fn(),
}));

vi.mock("react-router-dom", () => ({
	Link: ({ children, to, className }: any) => (
		<a href={to} className={className}>
			{children}
		</a>
	),
}));

vi.mock("@convex/_generated/api", () => ({
	api: {
		admin: {
			credits: {
				getPurchases: "getPurchases",
				grantPurchase: "grantPurchase",
			},
		},
	},
}));

describe("PurchasesPage", () => {
	const mockData = {
		summary: {
			total: 2,
			paid: 1,
			needsReview: 1,
			disputed: 0,
			refunded: 0,
			pending: 0,
			totalCreditsApplied: 25,
		},
		purchases: [
			{
				_id: "p_review",
				status: "needs_review",
				credits: 0,
				creditsApplied: 0,
				amountCharged: 499,
				currency: "usd",
				stripeSessionId: "cs_review_1",
				note: "amount mismatch",
				paidAt: Date.now(),
				createdAt: Date.now(),
				user: { _id: "u1", name: "Alice", email: "alice@example.com" },
			},
			{
				_id: "p_deleted",
				status: "paid",
				credits: 25,
				creditsApplied: 25,
				amountCharged: 499,
				currency: "usd",
				stripeSessionId: "cs_paid_1",
				paidAt: Date.now(),
				createdAt: Date.now(),
				user: null,
			},
		],
	};

	beforeEach(() => {
		vi.clearAllMocks();
		(useQuery as any).mockReturnValue(mockData);
		(useMutation as any).mockReturnValue(vi.fn());
	});

	it("renders purchases, buyer link, deleted user badge, and grants needs_review row", async () => {
		const grantMock = vi.fn().mockResolvedValue({ credits: 25, status: "paid" });
		(useMutation as any).mockReturnValue(grantMock);
		const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);

		render(<PurchasesPage />);

		expect(screen.getByText("Credit Purchases")).toBeInTheDocument();
		expect(screen.getByText("Alice").closest("a")).toHaveAttribute("href", "/admin/users/u1");
		expect(screen.getByText("Deleted user")).toBeInTheDocument();
		expect(screen.getByText("amount mismatch")).toBeInTheDocument();

		fireEvent.click(screen.getByRole("button", { name: /Grant pack/i }));

		await waitFor(() => {
			expect(grantMock).toHaveBeenCalledWith({ purchaseId: "p_review" });
		});

		confirmSpy.mockRestore();
	});

	it("filters purchases by status", () => {
		render(<PurchasesPage />);

		fireEvent.click(screen.getByRole("button", { name: "Paid" }));
		expect(screen.queryByText("Alice")).not.toBeInTheDocument();
		expect(screen.getByText("Deleted user")).toBeInTheDocument();
	});
});
