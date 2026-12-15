import * as React from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import {
  MAX_OCCASION_SAMPLES,
  MAX_OCCASION_TIPS,
  OCCASION_FIELD_LIMITS,
  OCCASION_ICONS,
  RECOMMENDED_OCCASION_SAMPLES,
  type OccasionCopy,
} from "@convex/lib/occasions";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ExternalLink,
  Heart,
  Plus,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ColorPicker } from "@/components/ui/color-picker";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { OccasionIcon } from "@/components/OccasionIcon";
import { cn } from "@/lib/utils";
import {
  EMPTY_PICKER_FILTERS,
  errorMessage,
  filterPickable,
  formFromOccasion,
  labelOptions,
  moveItem,
  sameCopy,
  type Label,
  type PickableQuestion,
  type PickerFilters,
} from "../occasionForm";

type DeckQuestion = {
  _id: Id<"questions">;
  text: string;
  status: string;
  spanish?: { text: string; status: "starter" | "published" | "hidden" | "outdated" } | null;
  isPublic: boolean;
  isSample: boolean;
  totalLikes: number;
  totalShows: number;
  style: Label;
  tone: Label;
  topic: Label;
};

type AdminOccasion = OccasionCopy & {
  _id: Id<"occasions">;
  status: "draft" | "published";
  questionIds: Id<"questions">[];
  sampleQuestionIds: Id<"questions">[];
  questions: DeckQuestion[];
  publishBlockers: string[];
};

export default function OccasionEditorPage() {
  const { occasionId } = useParams<{ occasionId: string }>();
  const occasion = useQuery(api.admin.occasions.getOccasionAdmin, { id: occasionId ?? "" }) as
    | AdminOccasion
    | null
    | undefined;

  if (occasion === undefined) {
    return (
      <div className="flex flex-col gap-4 animate-pulse" aria-busy="true">
        <div className="h-10 w-1/3 rounded bg-muted" />
        <div className="h-96 w-full rounded bg-muted" />
      </div>
    );
  }
  if (occasion === null) {
    return (
      <div className="space-y-4">
        <p className="font-medium">That occasion no longer exists.</p>
        <Button asChild variant="outline">
          <Link to="/admin/occasions">Back to occasions</Link>
        </Button>
      </div>
    );
  }
  return <OccasionEditor occasion={occasion} />;
}

function OccasionEditor({ occasion }: { occasion: AdminOccasion }) {
  const setStatus = useMutation(api.admin.occasions.setOccasionStatus);
  const deleteOccasion = useMutation(api.admin.occasions.deleteOccasion);
  const navigate = useNavigate();
  const [confirmingDelete, setConfirmingDelete] = React.useState(false);
  const isPublished = occasion.status === "published";
  const publicCount = occasion.questions.filter((question) => question.isPublic).length;

  const toggleStatus = async () => {
    try {
      await setStatus({ id: occasion._id, status: isPublished ? "draft" : "published" });
      toast.success(isPublished ? "Unpublished. The page and deck are hidden." : "Published. The page and deck are live.");
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't change it"));
    }
  };

  return (
    <div className="space-y-8 pb-16">
      <div className="space-y-4">
        <Link
          to="/admin/occasions"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          All occasions
        </Link>
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
          <div className="flex items-center gap-3">
            <span
              className="inline-flex size-12 shrink-0 items-center justify-center rounded-2xl border bg-secondary/60"
              style={{ color: occasion.accentColor }}
            >
              <OccasionIcon name={occasion.icon} className="size-6" aria-hidden="true" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-3xl font-bold tracking-tight">{occasion.name}</h1>
                <Badge variant={isPublished ? "default" : "secondary"}>{isPublished ? "Published" : "Draft"}</Badge>
              </div>
              <p className="text-sm text-muted-foreground">
                {publicCount} public {publicCount === 1 ? "question" : "questions"} in the deck
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isPublished && (
              <Button asChild variant="outline" className="gap-2">
                <a href={`/occasions/${occasion.slug}`} target="_blank" rel="noreferrer">
                  <ExternalLink className="size-4" aria-hidden="true" />
                  View page
                </a>
              </Button>
            )}
            {!isPublished && (
              <Button variant="outline" className="gap-2 text-destructive" onClick={() => setConfirmingDelete(true)}>
                <Trash2 className="size-4" aria-hidden="true" />
                Delete
              </Button>
            )}
            <Button
              variant={isPublished ? "outline" : "default"}
              disabled={!isPublished && occasion.publishBlockers.length > 0}
              onClick={() => void toggleStatus()}
            >
              {isPublished ? "Unpublish" : "Publish"}
            </Button>
          </div>
        </div>
        {occasion.publishBlockers.length > 0 && (
          <div role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
            <span className="font-medium">{isPublished ? "Hidden from visitors until you fix this:" : "Before publishing:"}</span>{" "}
            {occasion.publishBlockers.join(" ")}
          </div>
        )}
      </div>

      <CopyForm occasion={occasion} />
      <SampleCards occasion={occasion} />
      <DeckQuestions occasion={occasion} />

      <ConfirmDialog
        open={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        title={`Delete ${occasion.name}?`}
        description="The draft and its question list go. The questions stay in the library."
        confirmLabel="Delete draft"
        onConfirm={async () => {
          try {
            await deleteOccasion({ id: occasion._id });
            toast.success("Deleted");
            navigate("/admin/occasions");
          } catch (error) {
            toast.error(errorMessage(error, "Couldn't delete it"));
          }
        }}
      />
    </div>
  );
}

function Section({ title, description, actions, children }: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div>
          <h2 className="text-lg font-semibold">{title}</h2>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

function Field({ label, hint, value, limit, children }: {
  label: string;
  hint?: string;
  value?: string;
  limit?: number;
  children: React.ReactNode;
}) {
  const over = limit !== undefined && value !== undefined && value.length > limit;
  return (
    <label className="grid gap-1.5 text-sm font-medium">
      <span className="flex items-baseline justify-between gap-2">
        {label}
        {limit !== undefined && value !== undefined && (
          <span className={cn("text-xs font-normal", over ? "text-destructive" : "text-muted-foreground")}>
            {value.length}/{limit}
          </span>
        )}
      </span>
      {children}
      {hint && <span className="text-xs font-normal text-muted-foreground">{hint}</span>}
    </label>
  );
}

function CopyForm({ occasion }: { occasion: AdminOccasion }) {
  const updateOccasion = useMutation(api.admin.occasions.updateOccasion);
  const saved = React.useMemo(() => formFromOccasion(occasion), [occasion]);
  const [form, setForm] = React.useState<OccasionCopy>(saved);
  const [saving, setSaving] = React.useState(false);
  const dirty = !sameCopy(form, saved);
  const isPublished = occasion.status === "published";

  // Take the saved copy when it changes elsewhere and this form has no edits of its own.
  const lastSaved = React.useRef(saved);
  React.useEffect(() => {
    setForm((current) => (sameCopy(current, lastSaved.current) ? saved : current));
    lastSaved.current = saved;
  }, [saved]);

  const set = <K extends keyof OccasionCopy>(key: K, value: OccasionCopy[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await updateOccasion({ id: occasion._id, ...form });
      toast.success("Saved");
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't save"));
    } finally {
      setSaving(false);
    }
  };

  const text = (key: Exclude<keyof OccasionCopy, "tips">, label: string, hint?: string, multiline = false) => {
    const limit = OCCASION_FIELD_LIMITS[key as keyof typeof OCCASION_FIELD_LIMITS];
    const Control = multiline ? Textarea : Input;
    return (
      <Field label={label} hint={hint} value={form[key]} limit={limit}>
        <Control value={form[key]} onChange={(event) => set(key, event.target.value)} />
      </Field>
    );
  };

  return (
    <form onSubmit={(event) => void save(event)}>
      <Section
        title="Page copy"
        description="What the occasion page, the /occasions grid and search results show."
        actions={
          <div className="flex items-center gap-2">
            {dirty && (
              <Button type="button" variant="ghost" onClick={() => setForm(saved)}>
                Discard
              </Button>
            )}
            <Button type="submit" disabled={!dirty || saving}>
              {saving ? "Saving…" : "Save copy"}
            </Button>
          </div>
        }
      >
        <div className="grid gap-4 md:grid-cols-2">
          {text("name", "Name", "On cards and the page badge, e.g. First Date.")}
          {text("shortName", "Short name", "On the feed's picker and buttons, e.g. First date.")}
          <Field
            label="URL name"
            value={form.slug}
            limit={OCCASION_FIELD_LIMITS.slug}
            hint={isPublished ? "Unpublish to change it; links to the old URL would break." : "Lowercase letters, numbers and dashes."}
          >
            <div className="flex items-center gap-1 text-sm font-normal text-muted-foreground">
              <span>/occasions/</span>
              <Input value={form.slug} disabled={isPublished} onChange={(event) => set("slug", event.target.value)} />
            </div>
          </Field>
          <Field label="Accent colour">
            <div className="flex items-center gap-2">
              <ColorPicker color={form.accentColor} onChange={(color) => set("accentColor", color)} className="w-16" />
              <Input value={form.accentColor} onChange={(event) => set("accentColor", event.target.value)} className="font-mono" />
            </div>
          </Field>
          <div className="md:col-span-2">
            <span className="text-sm font-medium">Icon</span>
            <div className="mt-1.5 flex flex-wrap gap-2" role="radiogroup" aria-label="Icon">
              {OCCASION_ICONS.map((icon) => (
                <button
                  key={icon}
                  type="button"
                  role="radio"
                  aria-checked={form.icon === icon}
                  aria-label={icon}
                  title={icon}
                  onClick={() => set("icon", icon)}
                  className={cn(
                    "inline-flex size-10 items-center justify-center rounded-xl border transition-colors",
                    form.icon === icon ? "border-primary bg-primary/10" : "hover:bg-muted",
                  )}
                  style={{ color: form.accentColor }}
                >
                  <OccasionIcon name={icon} className="size-5" aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
          <div className="md:col-span-2">{text("tagline", "Tagline", "One line under the name on cards.")}</div>
          {text("heroHeading", "Page heading", "The big heading on the occasion page.")}
          {text("heroCopy", "Page intro", "The paragraph under the heading.", true)}
          {text("seoTitle", "Search title", "The browser tab and search result title.")}
          {text("seoDescription", "Search description", "The snippet under the title in search results.", true)}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">Tips ({form.tips.length}/{MAX_OCCASION_TIPS})</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              disabled={form.tips.length >= MAX_OCCASION_TIPS}
              onClick={() => set("tips", [...form.tips, ""])}
            >
              <Plus className="size-3.5" aria-hidden="true" />
              Add tip
            </Button>
          </div>
          {form.tips.length === 0 && <p className="text-sm text-muted-foreground">No tips; the page leaves that box out.</p>}
          {form.tips.map((tip, index) => (
            <div key={index} className="flex items-center gap-2">
              <Input
                aria-label={`Tip ${index + 1}`}
                value={tip}
                onChange={(event) => set("tips", form.tips.map((item, i) => (i === index ? event.target.value : item)))}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remove tip ${index + 1}`}
                onClick={() => set("tips", form.tips.filter((_, i) => i !== index))}
              >
                <X className="size-4" aria-hidden="true" />
              </Button>
            </div>
          ))}
        </div>
      </Section>
    </form>
  );
}

function LabelChips({ question }: { question: Pick<DeckQuestion, "style" | "tone" | "topic"> }) {
  const labels = [question.style, question.tone, question.topic].filter((label): label is NonNullable<Label> => !!label);
  if (labels.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1.5">
      {labels.map((label) => (
        <span key={label.name} className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs text-muted-foreground">
          <span aria-hidden="true" className="size-2 rounded-full" style={{ backgroundColor: label.color }} />
          {label.name}
        </span>
      ))}
    </span>
  );
}

function SampleCards({ occasion }: { occasion: AdminOccasion }) {
  const reorder = useMutation(api.admin.occasions.reorderOccasionSamples);
  const setSample = useMutation(api.admin.occasions.setOccasionSample);
  const byId = new Map(occasion.questions.map((question) => [question._id, question]));
  const samples = occasion.sampleQuestionIds.map((id) => byId.get(id)).filter((question): question is DeckQuestion => !!question);
  const shown = samples.filter((question) => question.isPublic);

  const move = (index: number, direction: "up" | "down") =>
    reorder({ id: occasion._id, sampleQuestionIds: moveItem(occasion.sampleQuestionIds, index, direction) }).catch((error) =>
      toast.error(errorMessage(error, "Couldn't reorder")),
    );

  return (
    <Section
      title={`Sample cards (${shown.length}/${MAX_OCCASION_SAMPLES})`}
      description={
        <>
          Shown on the occasion page; the first is also the preview on /occasions. Star questions in the deck below to add
          them. {shown.length < RECOMMENDED_OCCASION_SAMPLES && `Aim for at least ${RECOMMENDED_OCCASION_SAMPLES}.`}
        </>
      }
    >
      {samples.length === 0 ? (
        <p className="text-sm text-muted-foreground">No sample cards yet.</p>
      ) : (
        <ol className="divide-y rounded-lg border">
          {samples.map((question, index) => (
            <li key={question._id} className="flex items-center gap-3 p-3">
              <span className="w-5 text-center text-sm font-semibold text-muted-foreground">{index + 1}</span>
              <div className="min-w-0 flex-1 space-y-1">
                <p className={cn("text-sm font-medium", !question.isPublic && "text-muted-foreground line-through")}>{question.text}</p>
                {!question.isPublic && <p className="text-xs text-amber-600 dark:text-amber-400">Not public, so the page leaves it out.</p>}
              </div>
              <div className="flex items-center">
                <Button variant="ghost" size="icon" className="size-8" disabled={index === 0} aria-label="Move up" onClick={() => void move(index, "up")}>
                  <ArrowUp className="size-4" aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8"
                  disabled={index === samples.length - 1}
                  aria-label="Move down"
                  onClick={() => void move(index, "down")}
                >
                  <ArrowDown className="size-4" aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8"
                  aria-label={`Stop showing "${question.text}" as a sample`}
                  onClick={() =>
                    void setSample({ id: occasion._id, questionId: question._id, isSample: false }).catch((error) =>
                      toast.error(errorMessage(error, "Couldn't change it")),
                    )
                  }
                >
                  <X className="size-4" aria-hidden="true" />
                </Button>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}

function DeckQuestions({ occasion }: { occasion: AdminOccasion }) {
  const setSample = useMutation(api.admin.occasions.setOccasionSample);
  const removeQuestions = useMutation(api.admin.occasions.removeOccasionQuestions);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [search, setSearch] = React.useState("");
  const [editing, setEditing] = React.useState<DeckQuestion | null>(null);
  const current = editing && occasion.questions.find((question) => question._id === editing._id && question.isPublic);
  const [needsReview, setNeedsReview] = React.useState(false);
  const publicQuestions = occasion.questions.filter((question) => question.isPublic);
  const reviewed = publicQuestions.filter((question) => question.spanish?.status === "published").length;
  const [picking, setPicking] = React.useState(false);

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const visible = occasion.questions.filter((question) => {
    if (needsReview && (!question.isPublic || question.spanish?.status === "published")) return false;
    const searchText = [question.text, question.spanish?.text].join(" ").toLowerCase();
    return words.every((word) => searchText.includes(word));
  });
  const hiddenCount = occasion.questions.length - publicQuestions.length;

  // Forget selections of questions that have left the deck.
  React.useEffect(() => {
    const ids = new Set<string>(occasion.questionIds);
    setSelected((current) => {
      const kept = [...current].filter((id) => ids.has(id));
      return kept.length === current.size ? current : new Set(kept);
    });
  }, [occasion.questionIds]);

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const remove = async (ids: string[]) => {
    try {
      await removeQuestions({ id: occasion._id, questionIds: ids as Id<"questions">[] });
      toast.success(ids.length === 1 ? "Removed from the deck" : `Removed ${ids.length} questions from the deck`);
      setSelected(new Set());
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't remove them"));
    }
  };

  const star = (question: DeckQuestion) =>
    setSample({ id: occasion._id, questionId: question._id, isSample: !question.isSample }).catch((error) =>
      toast.error(errorMessage(error, "Couldn't change it")),
    );

  return (
    <Section
      title={`Deck (${occasion.questions.length})`}
      description={
        <>
          The feed shows these, shuffled, when someone picks this occasion; it ends when they run out, with no AI top-ups.
          {hiddenCount > 0 && ` ${hiddenCount} no longer public, so the deck skips them.`}
        </>
      }
      actions={
        <Button className="gap-2" onClick={() => setPicking(true)}>
          <Plus className="size-4" aria-hidden="true" />
          Add questions
        </Button>
      }
    >
      {occasion.questions.length === 0 && !needsReview ? (
        <p className="text-sm text-muted-foreground">No questions yet. Add some from the library.</p>
      ) : (
        <>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <Input
              placeholder="Search this deck"
              aria-label="Search this deck"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="sm:max-w-xs"
            />
            {(publicQuestions.length > 0 || needsReview) && (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={needsReview} onChange={() => setNeedsReview(!needsReview)} />
                Needs Spanish review ({publicQuestions.length - reviewed})
              </label>
            )}
            {selected.size > 0 && (
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground">{selected.size} selected</span>
                <Button variant="outline" size="sm" onClick={() => setSelected(new Set())}>
                  Clear
                </Button>
                <Button variant="destructive" size="sm" onClick={() => void remove([...selected])}>
                  Remove from deck
                </Button>
              </div>
            )}
          </div>
          <ul className="divide-y rounded-lg border">
            {visible.map((question) => (
              <li key={question._id} className={cn("flex items-start gap-3 p-3", !question.isPublic && "bg-muted/40")}>
                <Checkbox
                  className="mt-0.5"
                  checked={selected.has(question._id)}
                  onChange={() => toggle(question._id)}
                  aria-label={`Select "${question.text}"`}
                />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className={cn("text-sm font-medium", !question.isPublic && "text-muted-foreground")}>{question.text}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    {!question.isPublic && <Badge variant="outline">Not public ({question.status})</Badge>}
                    <LabelChips question={question} />
                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                      <Heart className="size-3" aria-hidden="true" />
                      {question.totalLikes} · {question.totalShows} views
                    </span>
                  </div>
                  {question.isPublic && (
                    <>
                      {question.spanish && <p lang="es" className="text-sm">{question.spanish.text}</p>}
                      <button
                        type="button"
                        className="min-h-8 text-xs font-semibold text-primary underline-offset-4 hover:underline"
                        onClick={() => setEditing(question)}
                      >
                        {question.spanish ? {
                          starter: "Review Spanish · visible",
                          published: "Edit Spanish · reviewed",
                          outdated: "Review Spanish · English changed",
                          hidden: "Edit Spanish · hidden",
                        }[question.spanish.status] : "Add Spanish"}
                      </button>
                    </>
                  )}
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8 shrink-0"
                  disabled={!question.isPublic && !question.isSample}
                  aria-pressed={question.isSample}
                  aria-label={question.isSample ? `Unstar "${question.text}" as a sample card` : `Star "${question.text}" as a sample card`}
                  onClick={() => void star(question)}
                >
                  <Star className={cn("size-4", question.isSample && "fill-amber-400 text-amber-500")} aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8 shrink-0"
                  aria-label={`Remove "${question.text}" from the deck`}
                  onClick={() => void remove([question._id])}
                >
                  <X className="size-4" aria-hidden="true" />
                </Button>
              </li>
            ))}
            {visible.length === 0 && <li className="p-3 text-sm text-muted-foreground">Nothing in the deck matches.</li>}
          </ul>
        </>
      )}

      {editing && (
        <SpanishEditor
          question={editing}
          occasionId={occasion._id}
          onRefresh={current && current.text !== editing.text ? () => setEditing(current) : undefined}
          onClose={() => setEditing(null)}
        />
      )}
      <AddQuestionsDialog
        open={picking}
        onOpenChange={setPicking}
        occasionId={occasion._id}
        inDeck={new Set<string>(occasion.questionIds)}
      />
    </Section>
  );
}

function SpanishEditor({ question, occasionId, onRefresh, onClose }: {
  question: DeckQuestion;
  occasionId: Id<"occasions">;
  onRefresh?: () => void;
  onClose: () => void;
}) {
  const saveSpanish = useMutation(api.admin.occasions.saveSpanish);
  const [text, setText] = React.useState(question.spanish?.text ?? "");
  const [saving, setSaving] = React.useState(false);
  const saveDisabled = saving || !text.trim() || !!onRefresh;
  const visible = question.spanish?.status === "starter" || question.spanish?.status === "published";

  const save = async (published: boolean) => {
    setSaving(true);
    try {
      await saveSpanish({
        id: occasionId,
        questionId: question._id,
        sourceText: question.text,
        text: text.trim(),
        published,
      });
      toast.success(published ? "Spanish published" : "Spanish saved and hidden");
      onClose();
    } catch (error) {
      toast.error(errorMessage(error, "Couldn’t save the translation"));
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Spanish translation</DialogTitle>
          <DialogDescription>Changes apply everywhere this question appears.</DialogDescription>
        </DialogHeader>
        <p className="text-sm font-medium" lang="en">{question.text}</p>
        {onRefresh ? (
          <div className="space-y-2 text-sm">
            <p>The English changed. Refresh it to review your Spanish draft before saving.</p>
            <Button variant="outline" disabled={saving} onClick={onRefresh}>Refresh English</Button>
          </div>
        ) : question.spanish?.status === "outdated" && (
          <p className="text-sm text-muted-foreground">The English changed. Spanish is hidden until you publish it again.</p>
        )}
        <label className="block space-y-2 text-sm font-semibold">
          <span lang="es">Español</span>
          <Textarea
            lang="es"
            value={text}
            disabled={saving}
            maxLength={500}
            rows={4}
            onChange={(event) => setText(event.target.value)}
            className="font-normal"
          />
        </label>
        <DialogFooter className="gap-2">
          <Button variant="outline" disabled={saveDisabled} onClick={() => void save(false)}>
            {visible ? "Save and hide" : "Save draft"}
          </Button>
          <Button disabled={saveDisabled} onClick={() => void save(true)}>
            {visible ? "Save as reviewed" : "Publish Spanish"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const PICKER_PAGE = 100;

function AddQuestionsDialog({ open, onOpenChange, occasionId, inDeck }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  occasionId: Id<"occasions">;
  inDeck: ReadonlySet<string>;
}) {
  const library = useQuery(api.admin.occasions.listPickableQuestions, open ? {} : "skip");
  const addQuestions = useMutation(api.admin.occasions.addOccasionQuestions);
  const [filters, setFilters] = React.useState<PickerFilters>(EMPTY_PICKER_FILTERS);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [shownCount, setShownCount] = React.useState(PICKER_PAGE);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!open) {
      setSelected(new Set());
      setFilters(EMPTY_PICKER_FILTERS);
    }
  }, [open]);
  React.useEffect(() => setShownCount(PICKER_PAGE), [filters]);

  const questions = (library?.questions ?? []) as PickableQuestion[];
  const matches = filterPickable(questions, filters, inDeck);
  const shown = matches.slice(0, shownCount);
  const set = <K extends keyof PickerFilters>(key: K, value: PickerFilters[K]) =>
    setFilters((current) => ({ ...current, [key]: value }));

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const add = async () => {
    setSaving(true);
    try {
      const { added } = await addQuestions({ id: occasionId, questionIds: [...selected] as Id<"questions">[] });
      toast.success(added === 1 ? "Added 1 question" : `Added ${added} questions`);
      onOpenChange(false);
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't add them"));
    } finally {
      setSaving(false);
    }
  };

  const select = (kind: "style" | "tone" | "topic", label: string) => (
    <select
      aria-label={label}
      value={filters[kind]}
      onChange={(event) => set(kind, event.target.value)}
      className="h-9 rounded-md border bg-background px-2 text-sm"
    >
      <option value="">Any {kind}</option>
      {labelOptions(questions, kind).map((name) => (
        <option key={name} value={name}>
          {name}
        </option>
      ))}
    </select>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Add questions from the library</DialogTitle>
          <DialogDescription>Only public questions can go in a deck.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            autoFocus
            placeholder="Search questions"
            aria-label="Search questions"
            value={filters.search}
            onChange={(event) => set("search", event.target.value)}
            className="min-w-48 flex-1"
          />
          {select("style", "Style")}
          {select("tone", "Tone")}
          {select("topic", "Topic")}
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={filters.hideAdded} onChange={(event) => set("hideAdded", event.target.checked)} />
            Hide ones in the deck
          </label>
        </div>
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>
            {library === undefined ? "Loading the library…" : `${matches.length} ${matches.length === 1 ? "match" : "matches"}`}
            {library?.truncated && " (newest 2,000 public questions only)"}
          </span>
          {shown.length > 0 && (
            <Button
              variant="link"
              size="sm"
              className="h-auto p-0"
              onClick={() =>
                setSelected((current) => {
                  const next = new Set(current);
                  shown.filter((question) => !inDeck.has(question._id)).forEach((question) => next.add(question._id));
                  return next;
                })
              }
            >
              Select all shown
            </Button>
          )}
        </div>
        <ul className="min-h-0 flex-1 divide-y overflow-y-auto rounded-lg border">
          {shown.map((question) => {
            const added = inDeck.has(question._id);
            return (
              <li key={question._id}>
                <label className={cn("flex cursor-pointer items-start gap-3 p-3 hover:bg-muted/50", added && "cursor-default opacity-60")}>
                  <Checkbox
                    className="mt-0.5"
                    disabled={added}
                    checked={added || selected.has(question._id)}
                    onChange={() => toggle(question._id)}
                  />
                  <span className="min-w-0 flex-1 space-y-1.5">
                    <span className="block text-sm font-medium">{question.text}</span>
                    <span className="flex flex-wrap items-center gap-2">
                      {added && <Badge variant="secondary">In the deck</Badge>}
                      <LabelChips question={question} />
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <Heart className="size-3" aria-hidden="true" />
                        {question.totalLikes} · {question.totalShows} views
                      </span>
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
          {library !== undefined && matches.length === 0 && (
            <li className="p-3 text-sm text-muted-foreground">No public questions match.</li>
          )}
          {matches.length > shown.length && (
            <li className="p-2 text-center">
              <Button variant="ghost" size="sm" onClick={() => setShownCount((count) => count + PICKER_PAGE)}>
                Show more
              </Button>
            </li>
          )}
        </ul>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={selected.size === 0 || saving} onClick={() => void add()}>
            {selected.size === 0 ? "Add" : `Add ${selected.size}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
