export function formatCents(cents: number | undefined, currency = "usd"): string {
	if (cents === undefined) return "—";
	try {
		return new Intl.NumberFormat("en-US", {
			style: "currency",
			currency: currency.toUpperCase(),
		}).format(cents / 100);
	} catch {
		return `${(cents / 100).toFixed(2)} ${currency.toUpperCase()}`;
	}
}

export const PURCHASE_STATUS_META: Record<
	string,
	{ label: string; className: string }
> = {
	paid: {
		label: "Paid",
		className: "bg-emerald-600 hover:bg-emerald-700 text-white",
	},
	needs_review: {
		label: "Needs review",
		className: "bg-amber-500 hover:bg-amber-600 text-white",
	},
	disputed: {
		label: "Disputed",
		className: "bg-destructive hover:bg-destructive/90 text-destructive-foreground",
	},
	refunded: {
		label: "Refunded",
		className: "bg-slate-600 hover:bg-slate-700 text-white",
	},
	pending: {
		label: "Pending",
		className: "bg-secondary text-secondary-foreground",
	},
};

export const LEDGER_REASON_LABELS: Record<string, string> = {
	purchase: "Purchase",
	spend: "AI generation",
	give_back: "Failed request refund",
	refund: "Stripe refund",
	dispute: "Dispute hold",
	dispute_won: "Dispute won",
	admin_grant: "Admin grant",
	admin_adjust: "Admin adjustment",
};
