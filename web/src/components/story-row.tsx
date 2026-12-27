import { ArrowUpIcon, HeartIcon, MessageCircleIcon, XIcon } from "lucide-react";
import { motion } from "motion/react";
import { Fragment } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { type HistoryView, okaeri, type Settings, type Story } from "@/data";
import { cn } from "@/lib/utils";
import { ago, count } from "@/lib/words";

interface StoryRowProps {
  story: Story;
  place: number; // on this page, from the top
  view: HistoryView | null; // in History, which list
  links: Settings["links"];
  onPreview: (open: boolean) => void;
  ref?: React.Ref<HTMLLIElement>;
}

export function StoryRow({ story, place, view, links, onPreview, ref }: StoryRowProps) {
  const target = links === "new" ? { target: "_blank", rel: "noopener" } : {};
  const open = () => okaeri.opened(story.id);
  const hide = async () => {
    onPreview(false);
    await okaeri.hide(story.id, true);
    toast("Story hidden", { description: story.title, action: { label: "Undo", onClick: () => okaeri.hide(story.id, false) } });
  };
  const beside = matchMedia("(min-width: 1200px)").matches; // room for the card right of the column
  return (
    <motion.li ref={ref} layout="position" exit={{ opacity: 0 }} className="group/row row-in h-[75px] w-full border-b" style={{ "--i": place } as React.CSSProperties}>
      <HoverCard openDelay={350} closeDelay={80} onOpenChange={(isOpen) => onPreview(isOpen && !!story.summary)}>
        <div className="flex h-full items-center gap-1">
          <HoverCardTrigger asChild>
            <div className="flex h-full min-w-0 flex-1 flex-col justify-center">
              <a
                href={story.url}
                {...target}
                onClick={open}
                onAuxClick={(e) => { if (e.button === 1) open(); }}
                className="line-clamp-2 rounded-sm leading-[1.35] font-medium wrap-anywhere text-pretty transition-colors outline-none visited:text-muted-foreground hover:text-warm focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                {story.title}
              </a>
              <Meta story={story} view={view} target={target} onOpen={open} />
            </div>
          </HoverCardTrigger>
          {view === "liked" && <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => okaeri.like(story.id, false)}>Remove</Button>}
          {view === "hidden" && <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => okaeri.hide(story.id, false)}>Unhide</Button>}
          {!view && (
            <div className="-mr-2 flex shrink-0">
              <Button
                variant="ghost" size="icon" aria-label={`Like “${story.title}”`} aria-pressed={story.liked}
                className={cn("text-muted-foreground", story.liked ? "text-warm hover:text-warm" : SHOWN_ON_HOVER)}
                onClick={() => okaeri.like(story.id, !story.liked)}
              >
                {/* A small bounce when it fills. */}
                <motion.span key={String(story.liked)} initial={story.liked && { scale: 0.7 }} animate={{ scale: 1 }} transition={{ type: "spring", visualDuration: 0.3, bounce: 0.5 }}>
                  <HeartIcon className={cn(story.liked && "fill-current")} />
                </motion.span>
              </Button>
              <Button variant="ghost" size="icon" aria-label={`Hide “${story.title}”`} className={cn("text-muted-foreground", SHOWN_ON_HOVER)} onClick={hide}>
                <XIcon />
              </Button>
            </div>
          )}
        </div>
        {story.summary && (
          <HoverCardContent side={beside ? "right" : "bottom"} align="start" sideOffset={beside ? 100 : 4} collisionPadding={16} className="pointer-events-none w-80 text-sm">
            <p className="mb-1 font-medium">{story.title}</p>
            <p className="line-clamp-[12] text-muted-foreground">{story.summary}</p>
          </HoverCardContent>
        )}
      </HoverCard>
    </motion.li>
  );
}

const SHOWN_ON_HOVER = "opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 [@media(hover:none)]:opacity-100";

function Meta({ story, view, target, onOpen }: { story: Story; view: HistoryView | null; target: object; onOpen: () => void }) {
  const age = ago(story.at);
  const parts = [
    story.source,
    view ? `${view} ${age === "now" ? "just now" : `${age} ago`}` : age,
    story.alsoOn.length && !view ? `also on ${story.alsoOn.join(", ")}` : null,
    story.score !== null && !view ? <Stat icon={ArrowUpIcon} n={story.score} word="point" /> : null,
    story.comments !== null && !view ? <Stat icon={MessageCircleIcon} n={story.comments} word="comment" /> : null,
  ].filter(Boolean);
  // Points and comments, or without them the source, lead to the discussion.
  const thread = story.discussionUrl;
  return (
    <p className="mt-px flex gap-1.5 overflow-hidden text-[12.5px] leading-[1.4] whitespace-nowrap text-muted-foreground/75">
      {parts.map((part, n) => (
        <Fragment key={n}>
          {n > 0 && <span aria-hidden>–</span>}
          {thread && !view && n === (story.comments === null ? 0 : parts.length - 1)
            ? <a href={thread} {...target} onClick={onOpen} className="shrink-0 transition-colors hover:text-foreground">{part}</a>
            : <span className={typeof part === "string" && part !== age ? "truncate" : "shrink-0"}>{part}</span>}
        </Fragment>
      ))}
    </p>
  );
}

function Stat({ icon: Icon, n, word }: { icon: typeof ArrowUpIcon; n: number; word: string }) {
  return (
    <span title={count(n, word)} className="inline-flex items-center gap-1">
      <Icon className="size-3" aria-hidden />
      <span aria-hidden>{n.toLocaleString("en")}</span>
      <span className="sr-only">{count(n, word)}</span>
    </span>
  );
}
