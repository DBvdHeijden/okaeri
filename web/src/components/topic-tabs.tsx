import { motion } from "motion/react";
import type { Topic } from "@/data";
import { go } from "@/lib/address";
import { cn } from "@/lib/utils";

export function TopicTabs({ topics, current, frontPage }: { topics: Topic[]; current: Topic; frontPage: boolean }) {
  return (
    <motion.nav layoutScroll aria-label="Topics" className="-mx-1 mb-2 flex shrink-0 gap-1 overflow-x-auto p-1">
      {frontPage && <Pill group="topics" on={false} onClick={() => go({ tab: null, show: null })} className="h-10 px-3.5 text-[15px]">Front page</Pill>}
      {topics.map((topic) => (
        <Pill
          key={topic.id}
          group="topics"
          on={topic === current}
          onClick={() => go({ tab: topic.id, show: null })}
          className={cn("h-10 px-3.5 text-[15px]", topic.builtin === "history" && "ml-auto")}
        >
          {topic.name}
        </Pill>
      ))}
    </motion.nav>
  );
}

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
