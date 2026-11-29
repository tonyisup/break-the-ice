import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { RECOMMENDED_OCCASION_SAMPLES } from "@convex/lib/occasions";
import { ArrowDown, ArrowUp, ChevronRight, ExternalLink, Plus } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { OccasionIcon } from "@/components/OccasionIcon";
import { errorMessage, slugify } from "./occasionForm";

type OccasionRow = {
  _id: Id<"occasions">;
  slug: string;
  name: string;
  tagline: string;
  icon: string;
  accentColor: string;
  status: "draft" | "published";
  questionCount: number;
  publicQuestionCount: number;
  sampleCount: number;
  publishBlockers: string[];
};

export default function OccasionsAdminPage() {
  const occasions = useQuery(api.admin.occasions.listOccasionsAdmin, {}) as OccasionRow[] | undefined;
  const moveOccasion = useMutation(api.admin.occasions.moveOccasion);
  const [creating, setCreating] = React.useState(false);

  const move = (id: Id<"occasions">, direction: "up" | "down") =>
    moveOccasion({ id, direction }).catch((error) => toast.error(errorMessage(error, "Couldn't move it")));

  if (!occasions) {
    return (
      <div className="flex flex-col gap-4 animate-pulse" aria-busy="true">
        <div className="h-10 w-1/4 rounded bg-muted" />
        <div className="h-64 w-full rounded bg-muted" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Occasions</h1>
          <p className="max-w-2xl text-muted-foreground">
            Hand-picked decks for moments like a first date or a road trip. Published ones appear on{" "}
            <a href="/occasions" target="_blank" rel="noreferrer" className="underline underline-offset-4">
              /occasions
            </a>
            , the home page (first six) and the feed's occasion picker, in this order.
          </p>
        </div>
        <Button className="gap-2 self-start md:self-auto" onClick={() => setCreating(true)}>
          <Plus className="size-4" aria-hidden="true" />
          New occasion
        </Button>
      </div>

      {occasions.length === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center">
          <p className="font-medium">No occasions yet.</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Create one, write its page, then add questions from the library.
          </p>
        </div>
      ) : (
        <ol className="divide-y rounded-xl border bg-card">
          {occasions.map((occasion, index) => (
            <li key={occasion._id} className="flex items-center gap-3 p-3 sm:gap-4 sm:p-4">
              <div className="flex flex-col">
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8"
                  disabled={index === 0}
                  aria-label={`Move ${occasion.name} up`}
                  onClick={() => void move(occasion._id, "up")}
                >
                  <ArrowUp className="size-4" aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8"
                  disabled={index === occasions.length - 1}
                  aria-label={`Move ${occasion.name} down`}
                  onClick={() => void move(occasion._id, "down")}
                >
                  <ArrowDown className="size-4" aria-hidden="true" />
                </Button>
              </div>
              <span
                className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border bg-secondary/60"
                style={{ color: occasion.accentColor }}
              >
                <OccasionIcon name={occasion.icon} className="size-5" aria-hidden="true" />
              </span>
              <Link to={`/admin/occasions/${occasion._id}`} className="group min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold group-hover:underline">{occasion.name}</span>
                  <Badge variant={occasion.status === "published" ? "default" : "secondary"}>
                    {occasion.status === "published" ? "Published" : "Draft"}
                  </Badge>
                </div>
                <div className="mt-0.5 flex flex-wrap gap-x-3 text-sm text-muted-foreground">
                  <span>/occasions/{occasion.slug}</span>
                  <span>
                    {occasion.publicQuestionCount} {occasion.publicQuestionCount === 1 ? "question" : "questions"}
                    {occasion.questionCount > occasion.publicQuestionCount &&
                      ` (+${occasion.questionCount - occasion.publicQuestionCount} not public)`}
                  </span>
                  <span className={occasion.sampleCount < RECOMMENDED_OCCASION_SAMPLES ? "text-amber-600 dark:text-amber-400" : undefined}>
                    {occasion.sampleCount} sample {occasion.sampleCount === 1 ? "card" : "cards"}
                  </span>
                </div>
                {occasion.publishBlockers.length > 0 &&
                  (occasion.status === "draft" ? (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      To publish: {occasion.publishBlockers.join(" ")}
                    </p>
                  ) : (
                    <p className="mt-0.5 text-xs font-medium text-amber-600 dark:text-amber-400">
                      Hidden from visitors: {occasion.publishBlockers.join(" ")}
                    </p>
                  ))}
              </Link>
              {occasion.status === "published" && (
                <Button asChild variant="ghost" size="icon" className="hidden sm:inline-flex">
                  <a href={`/occasions/${occasion.slug}`} target="_blank" rel="noreferrer" aria-label={`Open the ${occasion.name} page`}>
                    <ExternalLink className="size-4" aria-hidden="true" />
                  </a>
                </Button>
              )}
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </li>
          ))}
        </ol>
      )}

      <CreateOccasionDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}

function CreateOccasionDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const createOccasion = useMutation(api.admin.occasions.createOccasion);
  const navigate = useNavigate();
  const [name, setName] = React.useState("");
  const [slug, setSlug] = React.useState("");
  const [slugEdited, setSlugEdited] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!open) {
      setName("");
      setSlug("");
      setSlugEdited(false);
    }
  }, [open]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      const id = await createOccasion({ name, slug });
      onOpenChange(false);
      navigate(`/admin/occasions/${id}`);
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't create the occasion"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={(event) => void submit(event)}>
          <DialogHeader>
            <DialogTitle>New occasion</DialogTitle>
            <DialogDescription>It starts as a draft. Write its page and add questions before publishing.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <label className="grid gap-1.5 text-sm font-medium">
              Name
              <Input
                autoFocus
                placeholder="e.g. Game Night"
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  if (!slugEdited) setSlug(slugify(event.target.value));
                }}
              />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              URL name
              <div className="flex items-center gap-1 text-sm text-muted-foreground">
                <span>/occasions/</span>
                <Input
                  placeholder="game-night"
                  value={slug}
                  onChange={(event) => {
                    setSlug(event.target.value);
                    setSlugEdited(true);
                  }}
                />
              </div>
            </label>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || !name.trim() || !slug.trim()}>
              Create draft
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
