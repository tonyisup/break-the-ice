"use client"

import * as React from "react"
import { useMutation, useQuery } from "convex/react"
import { Link } from "react-router-dom"
import { api } from "@convex/_generated/api"
import { Id } from "@convex/_generated/dataModel"
import { Search, Receipt, AlertTriangle, Coins, CheckCircle2, ShieldAlert } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { formatCents, PURCHASE_STATUS_META } from "../../lib/creditFormat"

const STATUS_FILTERS = [
	{ value: "all", label: "All" },
	{ value: "needs_review", label: "Needs review" },
	{ value: "disputed", label: "Disputed" },
	{ value: "paid", label: "Paid" },
	{ value: "refunded", label: "Refunded" },
	{ value: "pending", label: "Pending" },
] as const

export default function PurchasesPage() {
	const data = useQuery(api.admin.credits.getPurchases)
	const grantPurchase = useMutation(api.admin.credits.grantPurchase)

	const [search, setSearch] = React.useState("")
	const [statusFilter, setStatusFilter] = React.useState<string>("all")
	const [grantingId, setGrantingId] = React.useState<string | null>(null)

	const handleGrant = async (purchaseId: Id<"creditPurchases">) => {
		if (!confirm("Grant the credit pack for this purchase?")) return
		setGrantingId(purchaseId)
		try {
			const result = await grantPurchase({ purchaseId })
			toast.success(`Granted ${result.credits} credits`)
		} catch (error: any) {
			toast.error(error?.message || "Failed to grant purchase")
		} finally {
			setGrantingId(null)
		}
	}

	if (!data) {
		return (
			<div className="flex flex-col gap-4 animate-pulse">
				<div className="h-10 bg-muted rounded w-1/4" />
				<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
					{[1, 2, 3, 4].map((i) => (
						<div key={i} className="h-24 bg-muted rounded-xl" />
					))}
				</div>
				<div className="h-64 bg-muted rounded w-full" />
			</div>
		)
	}

	const { purchases, summary } = data
	const term = search.trim().toLowerCase()
	const filtered = purchases.filter((p: any) => {
		if (statusFilter !== "all" && p.status !== statusFilter) return false
		if (!term) return true
		const haystack = [
			p.user?.name,
			p.user?.email,
			p.stripeSessionId,
			p.stripePaymentIntentId,
			p.packId,
			p.note,
		]
			.filter(Boolean)
			.join(" ")
			.toLowerCase()
		return haystack.includes(term)
	})

	return (
		<div className="space-y-6">
			<div>
				<h1 className="text-3xl font-bold tracking-tight">Credit Purchases</h1>
				<p className="text-muted-foreground">
					Track Stripe credit pack purchases, refunds, disputes, and rows needing review.
				</p>
			</div>

			<section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
				<div className="rounded-xl border bg-card p-5 shadow-sm">
					<div className="flex items-center justify-between text-sm text-muted-foreground">
						<span>Total Purchases</span>
						<Receipt className="size-4" />
					</div>
					<div className="mt-3 text-3xl font-semibold tabular-nums">{summary.total}</div>
					<p className="mt-1 text-xs text-muted-foreground">{summary.paid} paid</p>
				</div>

				<div className={`rounded-xl border bg-card p-5 shadow-sm ${summary.needsReview > 0 ? "border-amber-500/50" : ""}`}>
					<div className="flex items-center justify-between text-sm text-muted-foreground">
						<span>Needs Review</span>
						<AlertTriangle className={`size-4 ${summary.needsReview > 0 ? "text-amber-500" : ""}`} />
					</div>
					<div className="mt-3 text-3xl font-semibold tabular-nums">{summary.needsReview}</div>
					<p className="mt-1 text-xs text-muted-foreground">Awaiting manual grant or refund</p>
				</div>

				<div className="rounded-xl border bg-card p-5 shadow-sm">
					<div className="flex items-center justify-between text-sm text-muted-foreground">
						<span>Disputed & Refunded</span>
						<ShieldAlert className="size-4" />
					</div>
					<div className="mt-3 text-3xl font-semibold tabular-nums">
						{summary.disputed + summary.refunded}
					</div>
					<p className="mt-1 text-xs text-muted-foreground">
						{summary.disputed} disputed · {summary.refunded} refunded
					</p>
				</div>

				<div className="rounded-xl border bg-card p-5 shadow-sm">
					<div className="flex items-center justify-between text-sm text-muted-foreground">
						<span>Credits Granted (Net)</span>
						<Coins className="size-4 text-emerald-600" />
					</div>
					<div className="mt-3 text-3xl font-semibold tabular-nums">{summary.totalCreditsApplied}</div>
					<p className="mt-1 text-xs text-muted-foreground">Applied across all purchases</p>
				</div>
			</section>

			<div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
				<div className="flex flex-wrap gap-1.5">
					{STATUS_FILTERS.map((filter) => (
						<Button
							key={filter.value}
							variant={statusFilter === filter.value ? "default" : "outline"}
							size="sm"
							onClick={() => setStatusFilter(filter.value)}
						>
							{filter.label}
						</Button>
					))}
				</div>
				<div className="flex items-center gap-2 max-w-sm w-full bg-white dark:bg-gray-800 rounded-lg px-3 border shadow-sm focus-within:ring-2 focus-within:ring-primary/20">
					<Search className="size-4 text-muted-foreground" />
					<Input
						placeholder="Search buyer, session ID, note..."
						value={search}
						onChange={(e) => setSearch(e.target.value)}
						className="border-0 shadow-none focus-visible:ring-0 px-1 py-1"
					/>
				</div>
			</div>

			<div className="rounded-xl border bg-card shadow-sm overflow-x-auto">
				<table className="w-full text-sm text-left">
					<thead className="bg-muted/50 border-b text-muted-foreground font-medium uppercase text-xs tracking-wider">
						<tr>
							<th className="px-5 py-3.5">Date</th>
							<th className="px-5 py-3.5">Buyer</th>
							<th className="px-5 py-3.5">Status</th>
							<th className="px-5 py-3.5">Credits</th>
							<th className="px-5 py-3.5">Amount</th>
							<th className="px-5 py-3.5">Stripe & Notes</th>
							<th className="px-5 py-3.5 text-right">Action</th>
						</tr>
					</thead>
					<tbody className="divide-y">
						{filtered.map((p: any) => {
							const statusMeta = PURCHASE_STATUS_META[p.status] ?? { label: p.status, className: "" }
							const canGrant = p.status === "needs_review" && Boolean(p.paidAt) && Boolean(p.user)
							return (
								<tr key={p._id} className="hover:bg-muted/30 transition-colors">
									<td className="px-5 py-4 whitespace-nowrap text-xs text-muted-foreground">
										{new Date(p.createdAt).toLocaleString()}
									</td>
									<td className="px-5 py-4">
										{p.user ? (
											<div className="flex flex-col">
												<Link
													to={`/admin/users/${p.user._id}`}
													className="font-medium hover:underline decoration-blue-500 underline-offset-4"
												>
													{p.user.name || "Unknown"}
												</Link>
												<span className="text-xs text-muted-foreground">
													{p.user.email || "No email"}
												</span>
											</div>
										) : (
											<Badge variant="secondary" className="text-[11px]">
												Deleted user
											</Badge>
										)}
									</td>
									<td className="px-5 py-4 whitespace-nowrap">
										<div className="flex flex-col gap-1 items-start">
											<Badge className={statusMeta.className}>{statusMeta.label}</Badge>
											{p.disputeStatus && (
												<span className="text-[11px] text-muted-foreground">
													Dispute: {p.disputeStatus}
												</span>
											)}
										</div>
									</td>
									<td className="px-5 py-4 whitespace-nowrap font-mono text-xs tabular-nums">
										<div>{p.creditsApplied} / {p.credits}</div>
										{p.creditsWaived ? (
											<div className="text-muted-foreground">{p.creditsWaived} waived</div>
										) : null}
									</td>
									<td className="px-5 py-4 whitespace-nowrap font-mono text-xs tabular-nums">
										<div>{formatCents(p.amountCharged ?? p.amountSubtotal, p.currency)}</div>
										{p.amountRefunded ? (
											<div className="text-muted-foreground">
												Refunded: {formatCents(p.amountRefunded, p.currency)}
											</div>
										) : null}
									</td>
									<td className="px-5 py-4 text-xs space-y-1 max-w-xs">
										{p.packId && <div className="font-mono text-muted-foreground">{p.packId}</div>}
										{p.stripeSessionId && (
											<div className="font-mono text-[11px] text-muted-foreground truncate" title={p.stripeSessionId}>
												{p.stripeSessionId}
											</div>
										)}
										{!p.stripeSessionId && p.stripePaymentIntentId && (
											<div className="font-mono text-[11px] text-muted-foreground truncate" title={p.stripePaymentIntentId}>
												{p.stripePaymentIntentId}
											</div>
										)}
										{p.note && (
											<div className="text-amber-700 dark:text-amber-400">{p.note}</div>
										)}
									</td>
									<td className="px-5 py-4 text-right whitespace-nowrap">
										{canGrant ? (
											<Button
												size="sm"
												variant="outline"
												disabled={grantingId === p._id}
												onClick={() => void handleGrant(p._id)}
											>
												<CheckCircle2 className="size-3.5 mr-1.5" />
												{grantingId === p._id ? "Granting..." : "Grant pack"}
											</Button>
										) : (
											<span className="text-xs text-muted-foreground">—</span>
										)}
									</td>
								</tr>
							)
						})}
					</tbody>
				</table>
				{filtered.length === 0 && (
					<div className="py-16 text-center space-y-2">
						<Receipt className="size-10 text-muted-foreground/30 mx-auto" />
						<p className="text-base font-medium">No purchases found</p>
						<p className="text-sm text-muted-foreground">
							{purchases.length === 0
								? "Credit pack purchases will appear here once buyers check out."
								: "Try clearing your search or status filter."}
						</p>
					</div>
				)}
			</div>
		</div>
	)
}
