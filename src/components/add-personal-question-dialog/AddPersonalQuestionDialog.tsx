import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { ERROR_MESSAGES, MAX_QUESTION_TEXT_LENGTH } from "../../../convex/constants";
import { convexErrorData } from "../../../convex/lib/errorData";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { QuestionLengthCounter } from "@/components/question-length-counter/QuestionLengthCounter";

interface AddPersonalQuestionDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}

export function AddPersonalQuestionDialog({
  isOpen,
  onOpenChange,
}: AddPersonalQuestionDialogProps) {
  const [questionText, setQuestionText] = useState("");
  const [isPublic, setIsPublic] = useState(false);
  const [saving, setSaving] = useState(false);
  const addPersonalQuestion = useMutation(api.core.questions.addPersonalQuestion);

  const close = () => {
    setQuestionText("");
    setIsPublic(false);
    onOpenChange(false);
  };

  const handleSubmit = async () => {
    if (saving) return;
    if (questionText.trim() === "") {
      toast.error(ERROR_MESSAGES.QUESTION_TEXT_REQUIRED);
      return;
    }
    setSaving(true);
    try {
      await addPersonalQuestion({
        customText: questionText,
        isPublic,
      });
      if (isPublic) {
        toast.success("Question submitted for review!");
      } else {
        toast.success("Personal question added to My questions!");
      }
      close();
    } catch (error) {
      const dataMessage = convexErrorData(error)?.message;
      toast.error(typeof dataMessage === "string" ? dataMessage : "Failed to add personal question.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open && !saving) close(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add a New Personal Question</DialogTitle>
          <DialogDescription>
            Create a question to add to My questions.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <Label htmlFor="dialog-question">Your Question</Label>
            <Textarea
              id="dialog-question"
              disabled={saving}
              value={questionText}
              maxLength={MAX_QUESTION_TEXT_LENGTH}
              aria-describedby="dialog-question-length dialog-question-privacy"
              onChange={(e) => setQuestionText(e.target.value)}
              placeholder="Enter your question here..."
              className="min-h-[120px] ph-no-capture ph-mask"
            />
            <p id="dialog-question-privacy" className="text-xs text-muted-foreground">
              Avoid sensitive personal information. We review public submissions before publishing them.
            </p>
            <QuestionLengthCounter id="dialog-question-length" length={questionText.length} />
          </div>
          <div className="flex items-center space-x-3 p-3 bg-gray-50 dark:bg-gray-900/50 rounded-lg border dark:border-gray-800">
            <Switch
              id="dialog-public-toggle"
              disabled={saving}
              checked={isPublic}
              onCheckedChange={setIsPublic}
            />
            <div className="space-y-0.5">
              <Label htmlFor="dialog-public-toggle" className="text-sm cursor-pointer">
                Available for public feed
              </Label>
              <p className="text-xs text-gray-600 dark:text-gray-300">
                {isPublic
                  ? "Will be reviewed before being added to the public pool."
                  : "Will be saved to My questions only."}
              </p>
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" className="min-h-11" disabled={saving} onClick={close}>Cancel</Button>
          <Button variant="opaque" className="min-h-11" disabled={saving} onClick={() => void handleSubmit()}>{isPublic ? "Submit for Review" : "Add to My questions"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
