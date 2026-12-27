import { ArrowUpIcon, HeartIcon, MessageCircleIcon, XIcon } from "lucide-react";
import { motion } from "motion/react";
import { Fragment } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { type HistoryView, okaeri, type Settings, type Story } from "@/data";
import { cn } from "@/lib/utils";
import { ago, count } from "@/lib/words";

// What you can do with a story, wherever it shows.
function useStory(story: Story, links: Settings["links"], onPreview?: (open: boolean) => void) {
  const target = links === "new" ? { target: "_blank", rel: "noopener" } : {};
  const open = () => okaeri.opened(story.id);
  const hide = async () => {
    onPreview?.(false);
    await okaeri.hide(story.id, true);
    toast("Story hidden", { description: story.title, action: { label: "Undo", onClick: () => okaeri.hide(story.id, false) } });
  };
  const link = { href: story.url, ...target, onClick: open, onAuxClick: (e: React.MouseEvent) => { if (e.button === 1) open(); } };
  return { target, open, hide, link };
}

interface StoryRowProps {
  story: Story;
  place: number; // on this page, from the top
  view: HistoryView | null; // in History, which list
  links: Settings["links"];
  onPreview: (open: boolean) => void;
  ref?: React.Ref<HTMLLIElement>;
}

export function StoryRow({ story, place, view, links, onPreview, ref }: StoryRowProps) {
  const { target, open, hide, link } = useStory(story, links, onPreview);
  const beside = matchMedia("(min-width: 1200px)").matches; // room for the card right of the column
  return (
    <motion.li ref={ref} layout="position" exit={{ opacity: 0 }} className="group/row row-in h-[75px] w-full border-b" style={{ "--i": place } as React.CSSProperties}>
      <HoverCard openDelay={350} closeDelay={80} onOpenChange={(isOpen) => onPreview(isOpen && !!story.summary)}>
        <div className="flex h-full items-center gap-1">
          <HoverCardTrigger asChild>
            <div className="flex h-full min-w-0 flex-1 flex-col justify-center">
              <a
                {...link}
                className={cn(LINK, "line-clamp-2 leading-[1.35] font-medium")}
              >
                {story.title}
              </a>
              <Meta story={story} view={view} target={target} onOpen={open} />
            </div>
          </HoverCardTrigger>
          {view === "liked" && <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => okaeri.like(story.id, false)}>Remove</Button>}
          {view === "hidden" && <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => okaeri.hide(story.id, false)}>Unhide</Button>}
          {!view && <Rate story={story} onHide={hide} className="-mr-2" />}
        </div>
        <Preview story={story} side={beside ? "right" : "bottom"} sideOffset={beside ? 100 : 4} />
      </HoverCard>
    </motion.li>
  );
}

interface CardStoryProps {
  story: Story;
  place: number; // on its card, from the top
  summary: boolean; // under the title, where there's room
  topic?: string; // named on All, where stories of every topic meet
  links: Settings["links"];
  onPreview: (open: boolean) => void;
  ref?: React.Ref<HTMLLIElement>;
}

// A story on a front page card: smaller, with only where it's from and how old it is.
export function CardStory({ story, place, summary, topic, links, onPreview, ref }: CardStoryProps) {
  const { hide, link } = useStory(story, links, onPreview);
  return (
    <motion.li ref={ref} layout="position" exit={{ opacity: 0, transition: { duration: 0.12 } }} className="group/row row-in min-h-[84px]" style={{ "--i": place } as React.CSSProperties}>
      <HoverCard openDelay={350} closeDelay={80} onOpenChange={(isOpen) => onPreview(isOpen && !!story.summary)}>
        <HoverCardTrigger asChild>
          <div>
            <a {...link} className={cn(LINK, "line-clamp-2 text-[15px] leading-[1.4]", summary && "font-medium")}>{story.title}</a>
            {summary && story.summary && <p className="mt-0.5 line-clamp-2 text-sm leading-[1.4] text-muted-foreground">{story.summary}</p>}
            <div className="relative [@media(hover:none)]:pr-14">
              <CardMeta story={story} topic={topic} />
              {/* Over the end of the line, so it keeps its full width until you hover. */}
              <Rate story={story} onHide={hide} className="absolute -top-0.5 right-0" small />
            </div>
          </div>
        </HoverCardTrigger>
        <Preview story={story} side="bottom" sideOffset={4} />
      </HoverCard>
    </motion.li>
  );
}

// The big story on a wide card, with its summary.
export function LeadStory({ story, tall, topic, links }: { story: Story; tall: boolean; topic?: string; links: Settings["links"] }) {
  const { hide, link } = useStory(story, links);
  return (
    <motion.article
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.45 }}
      // Always as high as the longest title and summary, so nothing moves when another story takes its place.
      className={cn("group/row min-w-0", tall && "min-h-[calc(3.24*clamp(28px,3vw,48px)+80px)]")}
    >
      <a {...link} className={cn(LINK, "line-clamp-3 pb-1 font-semibold text-balance", tall ? "text-[clamp(28px,3vw,48px)] leading-[1.08] tracking-[-0.025em]" : "text-[clamp(19px,1.6vw,24px)] leading-[1.2] tracking-[-0.01em]")}>
        {story.title}
      </a>
      {story.summary && <p className={cn("mt-1 max-w-[60ch] text-[15px] leading-normal text-muted-foreground", tall ? "line-clamp-2" : "line-clamp-1")}>{story.summary}</p>}
      <div className="mt-1 flex items-center gap-2">
        <CardMeta story={story} topic={topic} />
        <Rate story={story} onHide={hide} small />
      </div>
    </motion.article>
  );
}

function CardMeta({ story, topic }: { story: Story; topic?: string }) {
  return (
    <p className="mt-px flex min-w-0 gap-1.5 text-[12.5px] leading-[1.4] whitespace-nowrap text-muted-foreground">
      <span className="truncate">{topic && `${topic} – `}{story.source}</span>
      <span aria-hidden>–</span>
      <span className="shrink-0">{ago(story.at)}</span>
    </p>
  );
}

function Rate({ story, onHide, className, small }: { story: Story; onHide: () => void; className?: string; small?: boolean }) {
  const size = small ? "icon-xs" : "icon";
  const quiet = cn("text-muted-foreground", small && "bg-(--card-solid) [@media(hover:none)]:bg-transparent");
  return (
    <div className={cn("flex shrink-0", className)}>
      <Button
        variant="ghost" size={size} aria-label={`Like “${story.title}”`} aria-pressed={story.liked}
        className={cn(quiet, story.liked ? "text-warm hover:text-warm" : SHOWN_ON_HOVER)}
        onClick={() => okaeri.like(story.id, !story.liked)}
      >
        {/* A small bounce when it fills. */}
        <motion.span key={String(story.liked)} initial={story.liked && { scale: 0.7 }} animate={{ scale: 1 }} transition={{ type: "spring", visualDuration: 0.3, bounce: 0.5 }}>
          <HeartIcon className={cn(story.liked && "fill-current")} />
        </motion.span>
      </Button>
      <Button variant="ghost" size={size} aria-label={`Hide “${story.title}”`} className={cn(quiet, SHOWN_ON_HOVER)} onClick={onHide}>
        <XIcon />
      </Button>
    </div>
  );
}

function Preview({ story, side, sideOffset }: { story: Story; side: "right" | "bottom"; sideOffset: number }) {
  if (!story.summary) return null;
  return (
    <HoverCardContent side={side} align="start" sideOffset={sideOffset} collisionPadding={16} className="pointer-events-none w-80 text-sm">
      <p className="mb-1 font-medium">{story.title}</p>
      <p className="line-clamp-[12] text-muted-foreground">{story.summary}</p>
    </HoverCardContent>
  );
}

const LINK = "rounded-sm wrap-anywhere text-pretty transition-colors outline-none visited:text-muted-foreground hover:text-warm focus-visible:ring-[3px] focus-visible:ring-ring/50";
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
