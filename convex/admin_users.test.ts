/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api.js";
import schema from "./schema.js";

describe("Admin users", () => {
  test("admin can update user ai usage and newsletter status", async () => {
    const t = convexTest(schema, import.meta.glob("./**/*.ts"));

    // 1. Create a regular user
    const userId = await t.run(async (ctx) => {
      return await ctx.db.insert("users", {
        email: "user@example.com",
        aiUsage: { count: 5, cycleStart: 123456789 },
        newsletterSubscriptionStatus: "unsubscribed",
      });
    });

    // 2. Update user as admin
    await t.withIdentity({ metadata: { isAdmin: "true" } }).mutation(api.admin.users.updateUser, {
      userId,
      aiUsageCount: 10,
      newsletterSubscriptionStatus: "subscribed",
      confirmSubscribe: true,
    });

    // 3. Verify updates
    const updatedUser = await t.run(async (ctx) => {
      return await ctx.db.get(userId);
    });

    expect(updatedUser?.aiUsage?.count).toBe(10);
    expect(updatedUser?.aiUsage?.cycleStart).toBe(123456789); // should be preserved
    expect(updatedUser?.newsletterSubscriptionStatus).toBe("subscribed");
  });

  // Value: protects=an admin's AI usage edit lands on that person's one usage row, the row their quota is read from, and leaves everyone else's alone;
  // fails_when=the edit finds the row by something other than the person (another user's row is patched) or adds a second row for them (the quota's unique read then fails on every AI request);
  // why_new=the edit moved to the by_userId index and no test checked the usage table, only users.aiUsage;
  // seam=none; no_claim=how the quota cycle resets.
  test("admin AI usage edit patches that person's usage row, adds one when missing, and leaves others alone", async () => {
    const t = convexTest(schema, import.meta.glob("./**/*.ts"));
    const ids = await t.run(async (ctx) => {
      const editedId = await ctx.db.insert("users", { email: "edited@example.com", aiUsage: { count: 3, cycleStart: 1_000 } });
      const otherId = await ctx.db.insert("users", { email: "other@example.com", aiUsage: { count: 7, cycleStart: 2_000 } });
      const noRowId = await ctx.db.insert("users", { email: "norow@example.com" });
      // The other person's row is inserted first, so a read that ignores the person finds it first.
      await ctx.db.insert("userAiUsage", { userId: otherId, count: 7, cycleStart: 2_000 });
      await ctx.db.insert("userAiUsage", { userId: editedId, count: 3, cycleStart: 1_000 });
      return { editedId, otherId, noRowId };
    });
    const admin = t.withIdentity({ metadata: { isAdmin: "true" } });

    await admin.mutation(api.admin.users.updateUser, { userId: ids.editedId, aiUsageCount: 10 });
    await admin.mutation(api.admin.users.updateUser, { userId: ids.noRowId, aiUsageCount: 4 });

    const rows = await t.run(async (ctx) => await ctx.db.query("userAiUsage").collect());
    const byUser = (userId: string) => rows.filter((row) => row.userId === userId).map((row) => ({ count: row.count, cycleStart: row.cycleStart }));
    expect(byUser(ids.editedId)).toEqual([{ count: 10, cycleStart: 1_000 }]);
    expect(byUser(ids.otherId)).toEqual([{ count: 7, cycleStart: 2_000 }]);
    expect(byUser(ids.noRowId)).toEqual([{ count: 4, cycleStart: expect.any(Number) }]);
  });

  test("non-admin cannot update user", async () => {
    const t = convexTest(schema, import.meta.glob("./**/*.ts"));

    // 1. Create a regular user
    const userId = await t.run(async (ctx) => {
      return await ctx.db.insert("users", {
        email: "user@example.com",
      });
    });

    // 2. Attempt update as non-admin
    await expect(
      t.withIdentity({ metadata: { isAdmin: "false" } }).mutation(api.admin.users.updateUser, {
        userId,
        aiUsageCount: 10,
      })
    ).rejects.toThrow("Not an admin");
  });

  test("admin cannot set negative ai usage", async () => {
    const t = convexTest(schema, import.meta.glob("./**/*.ts"));

    // 1. Create a regular user
    const userId = await t.run(async (ctx) => {
      return await ctx.db.insert("users", {
        email: "user@example.com",
      });
    });

    // 2. Attempt negative update
    await expect(
      t.withIdentity({ metadata: { isAdmin: "true" } }).mutation(api.admin.users.updateUser, {
        userId,
        aiUsageCount: -5,
      })
    ).rejects.toThrow("AI usage count cannot be negative");
  });

  test("unauthenticated cannot update user", async () => {
    const t = convexTest(schema, import.meta.glob("./**/*.ts"));

    // 1. Create a regular user
    const userId = await t.run(async (ctx) => {
      return await ctx.db.insert("users", {
        email: "user@example.com",
      });
    });

    // 2. Attempt update without identity
    await expect(
      t.mutation(api.admin.users.updateUser, {
        userId,
        aiUsageCount: 10,
      })
    ).rejects.toThrow("Not authenticated");
  });

  test("admin can view and edit user AI credits and records admin_adjust in ledger", async () => {
    const t = convexTest(schema, import.meta.glob("./**/*.ts"));
    const admin = t.withIdentity({ metadata: { isAdmin: "true" } });

    const { withCreditsId, noRowId } = await t.run(async (ctx) => {
      const withCreditsId = await ctx.db.insert("users", { email: "buyer@example.com", name: "Buyer" });
      const noRowId = await ctx.db.insert("users", { email: "fresh@example.com", name: "Fresh" });
      await ctx.db.insert("userAiUsage", { userId: withCreditsId, count: 2, cycleStart: 1_000, credits: 25 });
      return { withCreditsId, noRowId };
    });

    const users = await admin.query(api.admin.users.getUsers, {});
    const creditsByEmail = new Map(users.map((u: any) => [u.email, u.aiCredits]));
    expect(creditsByEmail.get("buyer@example.com")).toBe(25);
    expect(creditsByEmail.get("fresh@example.com")).toBe(0);

    const detail = await admin.query(api.admin.users.getUser, { userId: withCreditsId });
    expect(detail?.aiCredits).toBe(25);

    // Decrease buyer credits from 25 -> 15, grant fresh user 0 -> 10, and no-op 15 -> 15
    await admin.mutation(api.admin.users.updateUser, { userId: withCreditsId, aiCredits: 15 });
    await admin.mutation(api.admin.users.updateUser, { userId: withCreditsId, aiCredits: 15 });
    await admin.mutation(api.admin.users.updateUser, { userId: noRowId, aiCredits: 10 });

    const buyerCredits = await admin.query(api.admin.users.getUserCredits, { userId: withCreditsId });
    expect(buyerCredits.balance).toBe(15);
    expect(buyerCredits.ledger.map((l: any) => [l.reason, l.delta])).toEqual([["admin_adjust", -10]]);

    const freshCredits = await admin.query(api.admin.users.getUserCredits, { userId: noRowId });
    expect(freshCredits.balance).toBe(10);
    expect(freshCredits.ledger.map((l: any) => [l.reason, l.delta])).toEqual([["admin_adjust", 10]]);

    await expect(
      admin.mutation(api.admin.users.updateUser, { userId: withCreditsId, aiCredits: -1 })
    ).rejects.toThrow("AI credits cannot be negative");
  });

  test("admin can list all purchases including deleted users and grant needs_review rows", async () => {
    const t = convexTest(schema, import.meta.glob("./**/*.ts"));
    const admin = t.withIdentity({ metadata: { isAdmin: "true" } });

    const { userId, reviewPurchaseId } = await t.run(async (ctx) => {
      const userId = await ctx.db.insert("users", { email: "buyer@example.com", name: "Buyer" });
      await ctx.db.insert("creditPurchases", {
        userId: undefined,
        stripeSessionId: "cs_deleted",
        status: "paid",
        credits: 25,
        creditsApplied: 25,
        amountCharged: 499,
        currency: "usd",
        paidAt: 1_000,
        createdAt: 1_000,
        updatedAt: 1_000,
      });
      const reviewPurchaseId = await ctx.db.insert("creditPurchases", {
        userId,
        stripeSessionId: "cs_review",
        status: "needs_review",
        credits: 0,
        creditsApplied: 0,
        amountCharged: 499,
        currency: "usd",
        note: "price mismatch",
        paidAt: 2_000,
        createdAt: 2_000,
        updatedAt: 2_000,
      });
      return { userId, reviewPurchaseId };
    });

    const before = await admin.query(api.admin.credits.getPurchases, {});
    expect(before.summary).toMatchObject({
      total: 2,
      paid: 1,
      needsReview: 1,
      totalCreditsApplied: 25,
    });
    expect(before.purchases[0].stripeSessionId).toBe("cs_review");
    expect(before.purchases[0].user?.email).toBe("buyer@example.com");
    expect(before.purchases[1].stripeSessionId).toBe("cs_deleted");
    expect(before.purchases[1].user).toBeNull();

    const granted = await admin.mutation(api.admin.credits.grantPurchase, { purchaseId: reviewPurchaseId });
    expect(granted.status).toBe("paid");
    expect(granted.credits).toBeGreaterThan(0);

    const userCredits = await admin.query(api.admin.users.getUserCredits, { userId });
    expect(userCredits.balance).toBe(granted.credits);
    expect(userCredits.purchases).toHaveLength(1);
    expect(userCredits.purchases[0].status).toBe("paid");
    expect(userCredits.ledger.map((l: any) => [l.reason, l.delta])).toEqual([["admin_grant", granted.credits]]);

    await expect(
      t.withIdentity({ metadata: { isAdmin: "false" } }).query(api.admin.credits.getPurchases, {})
    ).rejects.toThrow("Not an admin");
  });
});
