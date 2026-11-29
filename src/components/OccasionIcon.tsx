import {
  Briefcase,
  Car,
  Coffee,
  Dices,
  Gift,
  GraduationCap,
  Heart,
  Home,
  MessageCircle,
  Music,
  PartyPopper,
  Plane,
  Sparkles,
  Tent,
  Users,
  Utensils,
  type LucideProps,
} from "lucide-react";
import type { OccasionIconName } from "@convex/lib/occasions";

const ICON_MAP: Record<OccasionIconName, React.ComponentType<LucideProps>> = {
  sparkles: Sparkles,
  utensils: Utensils,
  car: Car,
  heart: Heart,
  home: Home,
  dice: Dices,
  "message-circle": MessageCircle,
  users: Users,
  coffee: Coffee,
  plane: Plane,
  gift: Gift,
  "party-popper": PartyPopper,
  briefcase: Briefcase,
  "graduation-cap": GraduationCap,
  tent: Tent,
  music: Music,
};

/** An occasion's icon. The name comes from the database, so an unknown one shows Sparkles. */
export function OccasionIcon({ name, ...props }: { name: string } & LucideProps) {
  const Component = Object.prototype.hasOwnProperty.call(ICON_MAP, name)
    ? ICON_MAP[name as OccasionIconName]
    : Sparkles;
  return <Component {...props} />;
}
