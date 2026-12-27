import { motion } from "motion/react";
import { cn } from "@/lib/utils";

interface PillProps {
  group: string; // the highlight slides between the pills of one group
  on: boolean;
  onClick: () => void;
  className?: string;
  children: React.ReactNode;
}

export function Pill({ group, on, onClick, className, children }: PillProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={on ? "page" : undefined}
      className={cn(
        "relative shrink-0 rounded-md whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50",
        on && "text-foreground",
        className,
      )}
    >
      {on && <motion.span layoutId={group} className="absolute inset-0 rounded-md bg-accent" />}
      <span className="relative">{children}</span>
    </button>
  );
}
