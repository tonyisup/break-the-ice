import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConvexError } from "convex/values";
import { getFunctionName } from "convex/server";
import { useAction, useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { RemixQuestionPanel } from "./remix-question-panel";
import { ERROR_CODES, ERROR_MESSAGES, MAX_QUESTION_TAG_LENGTH, MAX_QUESTION_TAGS } from "../../../convex/constants";
import { api } from "../../../convex/_generated/api";

vi.mock("convex/react", () => ({
  useAction: vi.fn(),
  useMutation: vi.fn(),
  useQuery: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));


const question = {
  _id: "q1",
  _creationTime: 0,
  text: "What is your favorite breakfast?",
  tags: [],
  totalLikes: 0,
  totalShows: 0,
  averageViewDuration: 0,
} as never;

const addPersonalQuestion = vi.fn();

function renderPanel(remix: ReturnType<typeof vi.fn>) {
  (useAction as ReturnType<typeof vi.fn>).mockReturnValue(remix);
  const onOpenChange = vi.fn();
  const panel = (isOpen: boolean) => (
    <RemixQuestionPanel
      question={question}
      styleId={"s1" as never}
      toneId={"t1" as never}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
    />
  );
  const { rerender, unmount } = render(panel(true));
  return { onOpenChange, close: () => rerender(panel(false)), unmount };
}

// A promise the test settles by hand, to finish a request after the person has cancelled it.
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// Lets every pending promise and timer settle, so a check that nothing happened isn't made too early.
async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

type MutationRef = Parameters<typeof getFunctionName>[0];

// Separate mocks per mutation, for tests that need to tell a create from an update or delete.
// A mutation the panel calls without a mock here fails the test instead of passing silently.
// An override replaces the returned handle too, so assertions always see what the panel calls.
function mockMutations(overrides: { remove?: (args: unknown) => unknown } = {}) {
  const mutations = {
    add: vi.fn(),
    update: vi.fn().mockResolvedValue(null),
    remove: (overrides.remove ?? vi.fn().mockResolvedValue(null)) as ReturnType<typeof vi.fn>,
  };
  const byName: Record<string, unknown> = {
    [getFunctionName(api.core.questions.addPersonalQuestion)]: mutations.add,
    [getFunctionName(api.core.questions.updatePersonalQuestion)]: mutations.update,
    [getFunctionName(api.core.questions.deletePersonalQuestion)]: mutations.remove,
  };
  (useMutation as ReturnType<typeof vi.fn>).mockImplementation((ref: MutationRef) => {
    const name = getFunctionName(ref);
    return (
      byName[name] ??
      (() => {
        throw new Error(`Unmocked mutation ${name}`);
      })
    );
  });
  return mutations;
}

beforeEach(() => {
  vi.clearAllMocks();
  (useQuery as ReturnType<typeof vi.fn>).mockReturnValue(undefined);
  (useMutation as ReturnType<typeof vi.fn>).mockReturnValue(addPersonalQuestion);
});

describe("RemixQuestionPanel remix errors", () => {
  it("shows the server's readable message when the daily AI budget is paused, and lets the person try again later", async () => {
    const paused = new ConvexError({ code: ERROR_CODES.AI_BUDGET_PAUSED, message: ERROR_MESSAGES.AI_BUDGET_PAUSED });
    renderPanel(vi.fn().mockRejectedValue(paused));

    fireEvent.click(screen.getByRole("button", { name: "Remix" }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(`Remix failed: ${ERROR_MESSAGES.AI_BUDGET_PAUSED}`);
    });
    expect(addPersonalQuestion).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Remix" })).toBeEnabled();
  });

  it("still shows a plain error's message", async () => {
    renderPanel(vi.fn().mockRejectedValue(new Error("Question not found.")));

    fireEvent.click(screen.getByRole("button", { name: "Remix" }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Remix failed: Question not found.");
    });
    expect(screen.getByRole("button", { name: "Remix" })).toBeInTheDocument();
  });
});

describe("RemixQuestionPanel first remix", () => {
  it.each([
    [ERROR_CODES.QUESTION_RATE_LIMITED, ERROR_MESSAGES.QUESTION_CREATE_LIMIT],
    [ERROR_CODES.QUESTION_DUPLICATE, ERROR_MESSAGES.QUESTION_DUPLICATE],
  ])("keeps a paid remix editable after %s and retries only the save", async (code, message) => {
    const { add, update } = mockMutations();
    add.mockRejectedValueOnce(new ConvexError({ code, message })).mockResolvedValueOnce("q-retry");
    const remix = vi.fn().mockResolvedValue("A new question?");
    const { onOpenChange } = renderPanel(remix);
    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    const field = await screen.findByDisplayValue("A new question?");
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining(message));
    fireEvent.change(field, { target: { value: "A revised question?" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(add).toHaveBeenLastCalledWith(expect.objectContaining({ customText: "A revised question?", isPublic: false }));
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ questionId: "q-retry", customText: "A revised question?" }));
    expect(remix).toHaveBeenCalledTimes(1);
  });

  it("does not show a first remix the server refuses to save, and lets the person remix again", async () => {
    addPersonalQuestion.mockRejectedValueOnce(
      new ConvexError({ code: ERROR_CODES.QUESTION_TEXT_TOO_LONG, message: ERROR_MESSAGES.QUESTION_TEXT_TOO_LONG }),
    );
    renderPanel(vi.fn().mockResolvedValue("A remix the server refuses?"));

    fireEvent.click(screen.getByRole("button", { name: "Remix" }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(`Remix failed: ${ERROR_MESSAGES.AI_REMIX_RESULT_TOO_LONG}`);
    });
    expect(screen.queryByText("A remix the server refuses?")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remix" })).toBeEnabled();
  });
});

describe("RemixQuestionPanel remix again", () => {
  it("keeps showing the saved remix when the server refuses the next one", async () => {
    const saveMutation = vi
      .fn()
      .mockResolvedValueOnce("q-new")
      .mockRejectedValueOnce(
        new ConvexError({ code: ERROR_CODES.QUESTION_TEXT_TOO_LONG, message: ERROR_MESSAGES.QUESTION_TEXT_TOO_LONG }),
      )
      .mockResolvedValueOnce(null);
    (useMutation as ReturnType<typeof vi.fn>).mockReturnValue(saveMutation);
    renderPanel(
      vi
        .fn()
        .mockResolvedValueOnce("What is your favorite late-night snack?")
        .mockResolvedValueOnce("A remix the server refuses?"),
    );

    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    fireEvent.click(await screen.findByRole("button", { name: "Remix Again" }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(`Remix failed: ${ERROR_MESSAGES.AI_REMIX_RESULT_TOO_LONG}`);
    });
    expect(screen.getByDisplayValue("What is your favorite late-night snack?")).toBeInTheDocument();
    expect(screen.queryByText("A remix the server refuses?")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(saveMutation).toHaveBeenLastCalledWith(
        expect.objectContaining({ questionId: "q-new", customText: "What is your favorite late-night snack?" }),
      );
    });
  });
});

describe("RemixQuestionPanel save errors", () => {
  it.each([
    [
      "the server's input validation message",
      new ConvexError({ code: ERROR_CODES.QUESTION_TEXT_TOO_LONG, message: ERROR_MESSAGES.QUESTION_TEXT_TOO_LONG }),
      ERROR_MESSAGES.QUESTION_TEXT_TOO_LONG,
    ],
    ["a generic message for an unreadable error", new Error("boom"), "Failed to save remixed question."],
  ])("shows %s when saving the remix fails, and keeps the drawer open", async (_label, failure, expected) => {
    const saveMutation = vi.fn().mockResolvedValueOnce("q-new").mockRejectedValueOnce(failure);
    (useMutation as ReturnType<typeof vi.fn>).mockReturnValue(saveMutation);
    const { onOpenChange } = renderPanel(vi.fn().mockResolvedValue("What is your favorite late-night snack?"));

    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(expected);
    });
    expect(saveMutation).toHaveBeenLastCalledWith(
      expect.objectContaining({ questionId: "q-new", customText: "What is your favorite late-night snack?" }),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });
});

describe("RemixQuestionPanel discard while saving", () => {
  it("disables both discard actions while a save is pending, so neither can delete the saving question", async () => {
    const mutations = mockMutations();
    mutations.add.mockResolvedValue("q-new");
    const save = deferred<null>();
    mutations.update.mockReturnValue(save.promise);
    renderPanel(vi.fn().mockResolvedValue("What is your favorite late-night snack?"));

    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    await screen.findByRole("button", { name: "Save" });
    fireEvent.click(screen.getByRole("button", { name: "Close remix" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(screen.getByRole("button", { name: "Discard and close" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Discard" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Discard and close" }));
    expect(mutations.remove).not.toHaveBeenCalled();

    save.resolve(null);
    await flush();
  });
});

describe("RemixQuestionPanel cancel remix", () => {
  it("saves nothing when the person cancels a remix and closes the drawer", async () => {
    const mutations = mockMutations();
    const remix = deferred<string>();
    const { close } = renderPanel(vi.fn().mockReturnValue(remix.promise));

    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel Remix" }));
    close();
    remix.resolve("A remix the person cancelled?");
    await flush();

    expect(mutations.add).not.toHaveBeenCalled();
    expect(mutations.update).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("does not let a cancelled remix save or finish the next remix's spinner", async () => {
    const mutations = mockMutations();
    mutations.add.mockResolvedValue("q-new");
    const cancelled = deferred<string>();
    const current = deferred<string>();
    renderPanel(vi.fn().mockReturnValueOnce(cancelled.promise).mockReturnValueOnce(current.promise));

    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel Remix" }));
    fireEvent.click(screen.getByRole("button", { name: "Remix" }));

    cancelled.resolve("A remix the person cancelled?");
    await flush();
    expect(screen.getByRole("button", { name: "Remixing…" })).toBeDisabled();
    expect(screen.queryByText("A remix the person cancelled?")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    expect(mutations.add).not.toHaveBeenCalled();

    current.resolve("What is your favorite late-night snack?");
    expect(await screen.findByDisplayValue("What is your favorite late-night snack?")).toBeInTheDocument();
    expect(mutations.add).toHaveBeenCalledTimes(1);
    expect(mutations.add).toHaveBeenCalledWith(
      expect.objectContaining({ customText: "What is your favorite late-night snack?" }),
    );
    expect(mutations.update).not.toHaveBeenCalled();
  });

  it("deletes the question when the cancel lands while it is being created", async () => {
    const mutations = mockMutations();
    const created = deferred<string>();
    mutations.add.mockReturnValue(created.promise);
    renderPanel(vi.fn().mockResolvedValue("A remix the person cancelled?"));

    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    await waitFor(() => {
      expect(mutations.add).toHaveBeenCalled();
    });
    fireEvent.click(screen.getByRole("button", { name: "Cancel Remix" }));
    created.resolve("q-cancelled");

    await waitFor(() => {
      expect(mutations.remove).toHaveBeenCalledWith({ questionId: "q-cancelled" });
    });
    expect(screen.queryByText("A remix the person cancelled?")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remix" })).toBeEnabled();
  });

  it("goes back to the saved remix when the person cancels Remix Again", async () => {
    const mutations = mockMutations();
    mutations.add.mockResolvedValue("q-new");
    const cancelled = deferred<string>();
    renderPanel(
      vi
        .fn()
        .mockResolvedValueOnce("What is your favorite late-night snack?")
        .mockReturnValueOnce(cancelled.promise),
    );

    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    fireEvent.click(await screen.findByRole("button", { name: "Remix Again" }));
    expect(screen.queryByRole("button", { name: "Cancel Remix" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Keep Previous Remix" }));
    cancelled.resolve("A remix the person cancelled?");
    await cancelled.promise;

    expect(await screen.findByDisplayValue("What is your favorite late-night snack?")).toBeInTheDocument();
    expect(screen.queryByText("A remix the person cancelled?")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Discard" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toHaveFocus();
    expect(mutations.update).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(mutations.update).toHaveBeenCalledWith(
        expect.objectContaining({ questionId: "q-new", customText: "What is your favorite late-night snack?" }),
      );
    });
  });
});

describe("RemixQuestionPanel cancel remix edge cases", () => {
  it("shows no error when a cancelled remix fails afterwards", async () => {
    const mutations = mockMutations();
    const remix = deferred<string>();
    renderPanel(vi.fn().mockReturnValue(remix.promise));

    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel Remix" }));
    remix.reject(new Error("AI timed out."));
    await flush();

    expect(screen.getByRole("button", { name: "Remix" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Remix" })).toHaveFocus();
    expect(toast.error).not.toHaveBeenCalled();
    expect(mutations.add).not.toHaveBeenCalled();
  });

  it("does not let a cancelled remix's failure stop the next remix's spinner", async () => {
    const mutations = mockMutations();
    mutations.add.mockResolvedValue("q-new");
    const cancelled = deferred<string>();
    const current = deferred<string>();
    renderPanel(vi.fn().mockReturnValueOnce(cancelled.promise).mockReturnValueOnce(current.promise));

    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel Remix" }));
    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    cancelled.reject(new Error("AI timed out."));
    await flush();

    expect(screen.getByRole("button", { name: "Remixing…" })).toBeDisabled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Remix" })).not.toBeInTheDocument();

    current.resolve("What is your favorite late-night snack?");
    expect(await screen.findByDisplayValue("What is your favorite late-night snack?")).toBeInTheDocument();
    expect(mutations.add).toHaveBeenCalledTimes(1);
  });

  it("keeps the saved remix when the cancel lands while Remix Again is updating it", async () => {
    const mutations = mockMutations();
    mutations.add.mockResolvedValue("q-new");
    const updating = deferred<null>();
    mutations.update.mockReturnValueOnce(updating.promise).mockResolvedValue(null);
    renderPanel(
      vi
        .fn()
        .mockResolvedValueOnce("What is your favorite late-night snack?")
        .mockResolvedValueOnce("A remix the person cancelled?"),
    );

    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    fireEvent.click(await screen.findByRole("button", { name: "Remix Again" }));
    await waitFor(() => {
      expect(mutations.update).toHaveBeenCalledWith(
        expect.objectContaining({ questionId: "q-new", customText: "A remix the person cancelled?" }),
      );
    });
    fireEvent.click(screen.getByRole("button", { name: "Keep Previous Remix" }));
    updating.resolve(null);
    await updating.promise;

    expect(await screen.findByDisplayValue("What is your favorite late-night snack?")).toBeInTheDocument();
    expect(screen.queryByText("A remix the person cancelled?")).not.toBeInTheDocument();
    expect(mutations.add).toHaveBeenCalledTimes(1);
    expect(mutations.remove).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(mutations.update).toHaveBeenLastCalledWith(
        expect.objectContaining({ questionId: "q-new", customText: "What is your favorite late-night snack?" }),
      );
    });
  });

  it("deletes nothing when a cancelled create returns no question", async () => {
    const mutations = mockMutations();
    const created = deferred<string | null>();
    mutations.add.mockReturnValue(created.promise);
    renderPanel(vi.fn().mockResolvedValue("A remix the person cancelled?"));

    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    await waitFor(() => {
      expect(mutations.add).toHaveBeenCalled();
    });
    fireEvent.click(screen.getByRole("button", { name: "Cancel Remix" }));
    created.resolve(null);
    await flush();

    expect(screen.getByRole("button", { name: "Remix" })).toBeEnabled();
    expect(mutations.remove).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("stays quiet when deleting a cancelled remix's question fails", async () => {
    // A vi.fn attaches its own handler to every promise it returns, which would hide a missing
    // catch, so the delete here is a plain function whose failed promise records its handlers.
    const deleteCalls: unknown[] = [];
    let rejectionHandled = false;
    const failingDelete = (args: unknown) => {
      deleteCalls.push(args);
      const failed = Promise.reject(new Error("Network down."));
      const then = failed.then.bind(failed);
      failed.then = ((onFulfilled, onRejected) => {
        if (typeof onRejected === "function") rejectionHandled = true;
        return then(onFulfilled, onRejected);
      }) as typeof failed.then;
      return failed;
    };
    const mutations = mockMutations({ remove: failingDelete });
    const created = deferred<string>();
    mutations.add.mockReturnValue(created.promise);
    renderPanel(vi.fn().mockResolvedValue("A remix the person cancelled?"));

    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    await waitFor(() => {
      expect(mutations.add).toHaveBeenCalled();
    });
    fireEvent.click(screen.getByRole("button", { name: "Cancel Remix" }));
    created.resolve("q-cancelled");

    await waitFor(() => {
      expect(deleteCalls).toEqual([{ questionId: "q-cancelled" }]);
    });
    expect(rejectionHandled).toBe(true);
    expect(toast.error).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Remix" })).toBeEnabled();
  });

  it("saves nothing from a remix still running when the drawer unmounts", async () => {
    const mutations = mockMutations();
    const remix = deferred<string>();
    const { unmount } = renderPanel(vi.fn().mockReturnValue(remix.promise));

    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    unmount();
    remix.resolve("A remix from an unmounted drawer?");
    await flush();

    expect(mutations.add).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("deletes the question when the drawer unmounts while it is being created", async () => {
    const mutations = mockMutations();
    const created = deferred<string>();
    mutations.add.mockReturnValue(created.promise);
    const { unmount } = renderPanel(vi.fn().mockResolvedValue("A remix from an unmounted drawer?"));

    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    await waitFor(() => {
      expect(mutations.add).toHaveBeenCalled();
    });
    unmount();
    created.resolve("q-unmounted");
    await flush();

    expect(mutations.remove).toHaveBeenCalledWith({ questionId: "q-unmounted" });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("shows no error when a cancelled remix's create fails afterwards", async () => {
    const mutations = mockMutations();
    const created = deferred<string>();
    mutations.add.mockReturnValue(created.promise);
    renderPanel(vi.fn().mockResolvedValue("A remix the person cancelled?"));

    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    await waitFor(() => {
      expect(mutations.add).toHaveBeenCalled();
    });
    fireEvent.click(screen.getByRole("button", { name: "Cancel Remix" }));
    created.reject(new Error("Network down."));
    await flush();

    expect(screen.getByRole("button", { name: "Remix" })).toBeEnabled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(mutations.remove).not.toHaveBeenCalled();
  });

  it("saves nothing from a remix still running when the panel closes", async () => {
    const mutations = mockMutations();
    const remix = deferred<string>();
    const { close } = renderPanel(vi.fn().mockReturnValue(remix.promise));

    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    close();
    remix.resolve("A remix from a closed drawer?");
    await flush();

    expect(mutations.add).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("moves focus to Cancel when the cancelled remix used the last AI credit", async () => {
    mockMutations();
    const remix = deferred<string>();
    renderPanel(vi.fn().mockReturnValue(remix.promise));
    fireEvent.click(screen.getByRole("button", { name: "Remix" }));

    // The cancelled run counted toward the limit, so the live user query now reports it reached.
    (useQuery as ReturnType<typeof vi.fn>).mockImplementation((ref: MutationRef) =>
      getFunctionName(ref) === getFunctionName(api.core.users.getCurrentUser) ? { isAiLimitReached: true } : undefined,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel Remix" }));

    expect(screen.getByRole("button", { name: "Remix" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  });
});

describe("RemixQuestionPanel pack offer", () => {
  // Added by the ship coverage audit (Claude Fable 5.2), pass 1.
  // Value: protects=the Remix panel offers the pack only once the AI limit is reached, and a request from it is recorded as "remix";
  // fails_when=the offer shows before the limit, is dropped from the panel, or records the wrong surface;
  // why_new=PackOffer.test.tsx renders the offer alone and no panel test looked for it; seam=none;
  // no_claim=the saved row (convex/react is mocked; convex/core/packInterest.test.ts covers the mutation)
  it("offers the pack only at the AI limit, and records the request as coming from Remix", () => {
    const record = vi.fn().mockResolvedValue(null);
    (useMutation as ReturnType<typeof vi.fn>).mockImplementation((ref: MutationRef) =>
      getFunctionName(ref) === getFunctionName(api.core.packInterest.record) ? record : addPersonalQuestion,
    );

    const underLimit = renderPanel(vi.fn());
    expect(screen.getByRole("button", { name: "Remix" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /^Get \d+ more for \$\d+$/ })).toBeNull();
    underLimit.unmount();

    (useQuery as ReturnType<typeof vi.fn>).mockImplementation((ref: MutationRef) => {
      const name = getFunctionName(ref);
      if (name === getFunctionName(api.core.users.getCurrentUser)) return { isAiLimitReached: true };
      if (name === getFunctionName(api.core.packInterest.getMine)) return { shown: true, clicked: false, notify: false };
      return undefined;
    });
    renderPanel(vi.fn());
    expect(screen.getByRole("button", { name: "Remix" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /^Get \d+ more for \$\d+$/ }));

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith({ offer: "pack-25-usd-5", surface: "remix", step: "asked" });
    expect(screen.getByText(/aren't on sale yet, and\s+nothing was charged/)).toBeInTheDocument();
  });

  // Value: protects=a buyer whose free generations are used up but who has credits can remix and sees their balance;
  // fails_when=the panel stops showing the credit count or treats used-up free generations as the limit; why_new=no panel test had credits;
  // seam=none; no_claim=the server's isAiLimitReached rule (convex/credits_spend.test.ts covers it)
  it("lets a person with credits remix after their free generations, and shows how many credits are left", () => {
    (useQuery as ReturnType<typeof vi.fn>).mockImplementation((ref: MutationRef) =>
      getFunctionName(ref) === getFunctionName(api.core.users.getCurrentUser)
        ? { aiLimit: 20, aiUsage: { count: 20 }, aiCredits: 3, isAiLimitReached: false }
        : undefined,
    );
    renderPanel(vi.fn());
    expect(screen.getByRole("button", { name: "Remix" })).toBeEnabled();
    expect(screen.getByText("3 credits")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Get \d+ more for \$\d+$/ })).toBeNull();
  });

  // Value: protects=a remix refused because the free budget is paused offers a pack to a person with no credits, but not to one with credits
  // (then the paid budget is spent too) or after a rate limit; fails_when=the offer shows only at the cycle limit; why_new=PR review;
  // seam=none; no_claim=the real checkout (PackOffer.buy.test.tsx)
  it("offers the pack after a remix refused for a paused free budget, to a person with no credits", async () => {
    const offer = /^Get \d+ more for \$\d+$/;
    const userWith = (aiCredits: number) =>
      (useQuery as ReturnType<typeof vi.fn>).mockImplementation((ref: MutationRef) => {
        const name = getFunctionName(ref);
        if (name === getFunctionName(api.core.users.getCurrentUser)) return { aiLimit: 20, aiUsage: { count: 3 }, aiCredits, isAiLimitReached: false };
        if (name === getFunctionName(api.core.packInterest.getMine)) return { shown: true, clicked: false, notify: false };
        return undefined;
      });
    const paused = new ConvexError({ code: ERROR_CODES.AI_BUDGET_PAUSED, message: ERROR_MESSAGES.AI_BUDGET_PAUSED });
    const limited = new ConvexError({ code: ERROR_CODES.AI_RATE_LIMITED, message: ERROR_MESSAGES.AI_RATE_LIMITED });

    userWith(0);
    const noCredits = renderPanel(vi.fn().mockRejectedValue(paused));
    expect(screen.queryByRole("button", { name: offer })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    expect(await screen.findByRole("button", { name: offer })).toBeInTheDocument();
    noCredits.unmount();

    userWith(0);
    const rateLimited = renderPanel(vi.fn().mockRejectedValue(limited));
    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(`Remix failed: ${ERROR_MESSAGES.AI_RATE_LIMITED}`));
    expect(screen.queryByRole("button", { name: offer })).toBeNull();
    rateLimited.unmount();

    userWith(2);
    renderPanel(vi.fn().mockRejectedValue(paused));
    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Remix" })).toBeEnabled());
    expect(screen.queryByRole("button", { name: offer })).toBeNull();
  });
});

describe("RemixQuestionPanel tags", () => {
  const tagNames = Array.from({ length: MAX_QUESTION_TAGS + 1 }, (_, i) => `t${String(i).padStart(2, "0")}`);

  it("stops at the tag limit the server checks, and caps the tag input's length", async () => {
    const mutations = mockMutations();
    mutations.add.mockResolvedValue("q-new");
    (useQuery as ReturnType<typeof vi.fn>).mockImplementation((ref: MutationRef) =>
      getFunctionName(ref) === getFunctionName(api.core.tags.getTags)
        ? tagNames.map((name) => ({ _id: name, name, grouping: "test" }))
        : undefined,
    );
    renderPanel(vi.fn().mockResolvedValue("What is your favorite late-night snack?"));
    const input = screen.getByRole("textbox");
    expect(input).toHaveAttribute("maxLength", String(MAX_QUESTION_TAG_LENGTH));

    for (const name of tagNames) {
      fireEvent.change(input, { target: { value: name } });
      fireEvent.keyDown(input, { key: "Enter" });
    }

    expect(toast.error).toHaveBeenCalledWith(ERROR_MESSAGES.QUESTION_TAGS_TOO_MANY);
    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    await waitFor(() => {
      expect(mutations.add).toHaveBeenCalledWith(
        expect.objectContaining({ tags: tagNames.slice(0, MAX_QUESTION_TAGS) }),
      );
    });
  });

  it("lets the person re-pick a tag they already have at the limit without an error", async () => {
    const mutations = mockMutations();
    mutations.add.mockResolvedValue("q-new");
    (useQuery as ReturnType<typeof vi.fn>).mockImplementation((ref: MutationRef) =>
      getFunctionName(ref) === getFunctionName(api.core.tags.getTags)
        ? tagNames.map((name) => ({ _id: name, name, grouping: "test" }))
        : undefined,
    );
    renderPanel(vi.fn().mockResolvedValue("What is your favorite late-night snack?"));
    const input = screen.getByRole("textbox");

    for (const name of tagNames.slice(0, MAX_QUESTION_TAGS)) {
      fireEvent.change(input, { target: { value: name } });
      fireEvent.keyDown(input, { key: "Enter" });
    }
    fireEvent.change(input, { target: { value: tagNames[0].toUpperCase() } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(toast.error).not.toHaveBeenCalled();
    expect(input).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "Remix" }));
    await waitFor(() => {
      expect(mutations.add).toHaveBeenCalledWith(
        expect.objectContaining({ tags: tagNames.slice(0, MAX_QUESTION_TAGS) }),
      );
    });
  });

  it("refuses a picked tag longer than the server allows", () => {
    mockMutations();
    const longName = "x".repeat(MAX_QUESTION_TAG_LENGTH + 1);
    (useQuery as ReturnType<typeof vi.fn>).mockImplementation((ref: MutationRef) =>
      getFunctionName(ref) === getFunctionName(api.core.tags.getTags)
        ? [{ _id: "long", name: longName, grouping: "test" }]
        : undefined,
    );
    renderPanel(vi.fn().mockResolvedValue("What is your favorite late-night snack?"));
    const input = screen.getByRole("textbox");

    // A picked suggestion goes straight to the add handler, without the input's length cap.
    fireEvent.change(input, { target: { value: longName } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(toast.error).toHaveBeenCalledWith(ERROR_MESSAGES.QUESTION_TAG_TOO_LONG);
    expect(screen.queryByText(longName)).not.toBeInTheDocument();
  });

  it("checks the tags it would save before the remix uses an AI request", async () => {
    mockMutations();
    const remix = vi.fn().mockResolvedValue("What is your favorite late-night snack?");
    (useAction as ReturnType<typeof vi.fn>).mockReturnValue(remix);
    const onOpenChange = vi.fn();
    const tagged = { ...(question as object), tags: tagNames } as never;
    const panel = (isOpen: boolean) => (
      <RemixQuestionPanel question={tagged} styleId={"s1" as never} toneId={"t1" as never} isOpen={isOpen} onOpenChange={onOpenChange} />
    );
    const { rerender } = render(panel(false));
    // Opening copies the question's tags, which can exceed what a person's question may carry.
    rerender(panel(true));

    fireEvent.click(screen.getByRole("button", { name: "Remix" }));

    expect(toast.error).toHaveBeenCalledWith(ERROR_MESSAGES.QUESTION_TAGS_TOO_MANY);
    expect(remix).not.toHaveBeenCalled();
  });

  it("shows the server's readable message when it refuses the remix's tags", async () => {
    const mutations = mockMutations();
    mutations.add.mockRejectedValue(
      new ConvexError({ code: ERROR_CODES.QUESTION_TAGS_TOO_MANY, message: ERROR_MESSAGES.QUESTION_TAGS_TOO_MANY }),
    );
    renderPanel(vi.fn().mockResolvedValue("What is your favorite late-night snack?"));

    fireEvent.click(screen.getByRole("button", { name: "Remix" }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(`Remix failed: ${ERROR_MESSAGES.QUESTION_TAGS_TOO_MANY}`);
    });
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remix" })).toBeEnabled();
  });
});
