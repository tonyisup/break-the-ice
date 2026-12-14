import router from "./router.js";
import { usersWebhook } from "./clerk.js";
import { httpAction } from "./_generated/server.js";
import { api, internal } from "./_generated/api.js";

const http = router;

// Clerk handles authentication via ConvexProviderWithClerk
// No need to add Convex Auth HTTP routes


http.route({
	path: "/clerk-users-webhook",
	method: "POST",
	handler: usersWebhook,
});

http.route({
	path: "/clerk-billing-webhook",
	method: "POST",
	handler: usersWebhook,
});

// Stripe payments, refunds and disputes for credit packs. The signature is checked against
// the raw body, so it is passed on untouched.
export const stripeWebhook = httpAction(async (ctx, request): Promise<Response> => {
	const signature = request.headers.get("stripe-signature");
	if (!signature) return new Response("Missing signature", { status: 400 });
	const payload = await request.text();
	const status = await ctx.runAction(internal.internal.stripeWebhook.handle, { payload, signature });
	return new Response(status === 200 ? "ok" : "error", { status });
});

http.route({
	path: "/stripe-webhook",
	method: "POST",
	handler: stripeWebhook,
});

export const getQuestionForUserHttp = httpAction(async (ctx, request): Promise<Response> => {
	const authHeader = request.headers.get("Authorization");
	const expectedToken = process.env.N8N_WEBHOOK_SECRET;

	if (!expectedToken) {
		console.error("N8N_WEBHOOK_SECRET is not configured for /get-question-for-user");
		return new Response("Server misconfiguration", { status: 500 });
	}

	if (authHeader !== `Bearer ${expectedToken}`) {
		return new Response("Unauthorized", { status: 401 });
	}

	const { email } = await request.json();

	if (!email) {
		return new Response("Missing email", { status: 400 });
	}

	let attempts = 0;
	const maxAttempts = 3;

	while (attempts < maxAttempts) {
		try {
			const result = await ctx.runAction(internal.internal.newsletter.getQuestionForUser, { email });
			return new Response(JSON.stringify(result), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			});
		} catch (error: any) {
			attempts++;
			const errorMessage = error instanceof Error ? error.message : String(error);
			console.error(`Attempt ${attempts} failed:`, error);

			const isRecoverable =
				errorMessage.includes("There are no available workers to process the request") ||
				errorMessage.includes("Your request couldn't be completed. Try again later.");

			if (isRecoverable && attempts < maxAttempts) {
				const delay = Math.pow(2, attempts) * 1000;
				await new Promise(resolve => setTimeout(resolve, delay));
				continue;
			}

			return new Response("Failed to get question", { status: 500 });
		}
	}

	return new Response("Failed to get question", { status: 500 });
});

http.route({
	path: "/get-question-for-user",
	method: "POST",
	handler: getQuestionForUserHttp,
});

export default http;
