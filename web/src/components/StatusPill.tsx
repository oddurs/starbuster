import type { ReactNode } from "react";
import {
  Badge,
  formatStatusLabel,
  formatTierLabel,
  verificationTone,
  type StatusTone,
} from "./ui/Badge";

export {
  formatStatusLabel,
  formatTierLabel,
  verificationTone,
  type StatusTone,
};

export function StatusPill({
  tone = "neutral",
  children,
  className = "",
}: {
  tone?: StatusTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Badge tone={tone} size="sm" className={className}>
      {children}
    </Badge>
  );
}
