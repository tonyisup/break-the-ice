import { useRef, type PointerEvent, type ReactNode } from "react";
import {
  animate,
  motion,
  useDragControls,
  useMotionValue,
  useIsPresent,
  useReducedMotion,
  useTransform,
  type PanInfo,
  type Variants,
} from "framer-motion";
import { Heart, X } from "lucide-react";

export type SwipeExitDirection = "left" | "right" | "up";

export interface SwipeCardShellProps {
  children: ReactNode;
  dragLocked: boolean;
  questionId: string;
  depth: number;
  onSwipeCommit: (action: "like" | "pass") => boolean;
}

const SWIPE_OFFSET_THRESHOLD = 100;
const SWIPE_VELOCITY_THRESHOLD = 500;
const EDGE_GUARD_PX = 24;
const CLICK_SUPPRESS_DRAG_PX = 12;

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest("button, a, input, textarea, select, label, [role='button'], [data-no-swipe]"),
  );
}

export function SwipeCardShell({
  children,
  dragLocked,
  questionId,
  depth,
  onSwipeCommit,
}: SwipeCardShellProps) {
  const reduceMotion = useReducedMotion();
  const present = useIsPresent();
  const active = depth === 0 && present;
  const dragControls = useDragControls();
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-220, 0, 220], reduceMotion ? [0, 0, 0] : [-9, 0, 9]);
  const likeOpacity = useTransform(x, [28, 105], [0, 1]);
  const passOpacity = useTransform(x, [-105, -28], [1, 0]);
  const suppressClickRef = useRef(false);

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    suppressClickRef.current = false;
    if (!active || dragLocked) return;
    if (event.button !== 0 && event.pointerType === "mouse") return;
    // Leave the left viewport edge alone so iOS Safari edge back-swipe keeps working.
    if (event.clientX < EDGE_GUARD_PX) return;
    if (isInteractiveTarget(event.target)) return;
    dragControls.start(event);
  };

  const handleDrag = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (Math.abs(info.offset.x) >= CLICK_SUPPRESS_DRAG_PX) {
      suppressClickRef.current = true;
    }
  };

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (!active || dragLocked) {
      void animate(x, 0, { type: "spring", stiffness: 420, damping: 32 });
      return;
    }

    const committedRight =
      info.offset.x >= SWIPE_OFFSET_THRESHOLD || info.velocity.x >= SWIPE_VELOCITY_THRESHOLD;
    const committedLeft =
      info.offset.x <= -SWIPE_OFFSET_THRESHOLD || info.velocity.x <= -SWIPE_VELOCITY_THRESHOLD;

    if (committedRight) {
      const accepted = onSwipeCommit("like");
      if (!accepted) {
        void animate(x, 0, { type: "spring", stiffness: 420, damping: 32 });
      }
      return;
    }
    if (committedLeft) {
      const accepted = onSwipeCommit("pass");
      if (!accepted) {
        void animate(x, 0, { type: "spring", stiffness: 420, damping: 32 });
      }
      return;
    }

    void animate(x, 0, { type: "spring", stiffness: 420, damping: 32 });
  };

  // AnimatePresence supplies the current action even though the departing
  // card's props are frozen. Keep rotation driven by x throughout the exit.
  const variants: Variants = {
    exit: (exits: ReadonlyMap<string, SwipeExitDirection>) => {
      const direction = exits.get(questionId);
      if (!reduceMotion && depth === 0) {
        if (direction === "left" || direction === "right") {
          const distance = Math.max(460, window.innerWidth * 0.6);
          return {
            x: direction === "right" ? distance : -distance,
            opacity: 0,
            transition: { duration: 0.24, ease: "easeOut" },
          };
        }
        if (direction === "up") {
          return { y: -120, scale: 0.96, opacity: 0, transition: { duration: 0.2 } };
        }
      }
      return { opacity: 0, transition: { duration: 0.14 } };
    },
  };

  return (
    <motion.div
      inert={!active}
      aria-hidden={!active}
      drag={active && !dragLocked ? "x" : false}
      dragControls={dragControls}
      dragListener={false}
      dragElastic={0.85}
      dragMomentum={false}
      style={{
        x,
        rotate,
        originY: 1,
        touchAction: "pan-y",
        zIndex: depth === 0 && !present ? 4 : 3 - depth,
      }}
      initial={{ opacity: 0 }}
      animate={{
        x: 0,
        scale: reduceMotion ? 1 : 1 - depth * 0.04,
        y: reduceMotion ? 0 : depth * 7,
        opacity: 1,
      }}
      variants={variants}
      exit="exit"
      transition={reduceMotion ? { duration: 0.14 } : { type: "spring", stiffness: 360, damping: 34 }}
      onPointerDown={handlePointerDown}
      onDrag={handleDrag}
      onDragEnd={handleDragEnd}
      onClickCapture={(event) => {
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          event.stopPropagation();
          event.preventDefault();
        }
      }}
      className="relative grid w-full min-w-0 select-none [grid-area:1/1] cursor-grab active:cursor-grabbing"
    >
      {/* Directional drag badges */}
      <motion.div
        aria-hidden="true"
        style={{ opacity: likeOpacity }}
        className="pointer-events-none absolute left-5 top-5 z-20 inline-flex items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-600 px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider text-white shadow-md"
      >
        <Heart className="size-3.5 fill-current" />
        <span>Like</span>
      </motion.div>

      <motion.div
        aria-hidden="true"
        style={{ opacity: passOpacity }}
        className="pointer-events-none absolute right-5 top-5 z-20 inline-flex items-center gap-1.5 rounded-full border border-border bg-card/95 px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider text-foreground shadow-md"
      >
        <X className="size-3.5" />
        <span>Pass</span>
      </motion.div>

      {children}
    </motion.div>
  );
}
