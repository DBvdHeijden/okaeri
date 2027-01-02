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

interface CardStoryProps {
  story: Story;
  place: number; // on its card, from the top
  summary: boolean; // under the title, where there's room
  topic?: string; // named on All, where stories of every topic meet
  list?: "topic" | HistoryView; // off the front page: which list it's in
  links: Settings["links"];
  onPreview: (open: boolean) => void;
  ref?: React.Ref<HTMLLIElement>;
}

// A story on a card. The front page says where it's from, how old it is and what people make of it, a list says all there is.
export function CardStory({ story, place, summary, topic, list, links, onPreview, ref }: CardStoryProps) {
  const { target, open, hide, link } = useStory(story, links, onPreview);
  const view = list === "topic" ? null : list;
  return (
    <motion.li ref={ref} layout="position" exit={{ opacity: 0, transition: { duration: 0.12 } }} className="group/row row-in min-h-[84px]" style={{ "--i": place } as React.CSSProperties}>
      <HoverCard openDelay={350} closeDelay={80} onOpenChange={(isOpen) => onPreview(isOpen && !!story.summary)}>
        <HoverCardTrigger asChild>
          <div className="flex items-center gap-1.5">
            <div className="min-w-0 flex-1">
              <a {...link} className={cn(LINK, "line-clamp-2 text-[15px] leading-[1.4] min-[700px]:font-medium max-[699px]:line-clamp-6")}>{story.title}</a>
              {summary && story.summary && <p className="mt-0.5 line-clamp-2 text-sm leading-[1.4] text-muted-foreground">{story.summary}</p>}
              {list ? <Meta story={story} view={view ?? null} target={target} onOpen={open} /> : <CardMeta story={story} topic={topic} target={target} onOpen={open} />}
            </div>
            {!view && <Rate story={story} onHide={hide} />}
            {view === "liked" && <Undo onClick={() => okaeri.like(story.id, false)}>Remove</Undo>}
            {view === "hidden" && <Undo onClick={() => okaeri.hide(story.id, false)}>Unhide</Undo>}
          </div>
        </HoverCardTrigger>
        <Preview story={story} />
      </HoverCard>
    </motion.li>
  );
}

// The big story on a wide card, with its summary.
export function LeadStory({ story, tall, topic, full, links, onPreview }: { story: Story; tall: boolean; topic?: string; full?: boolean; links: Settings["links"]; onPreview: (open: boolean) => void }) {
  const { target, open, hide, link } = useStory(story, links, onPreview);
  return (
    <motion.article
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.45 }}
      // Always as high as the longest title and summary, so nothing moves when another story takes its place.
      className={cn("group/row min-w-0", tall && "min-h-[calc(3.24*clamp(28px,3vw,48px)+80px)]")}
    >
      <HoverCard openDelay={350} closeDelay={80} onOpenChange={(isOpen) => onPreview(isOpen && !!story.summary)}>
        <HoverCardTrigger asChild>
          <div className="flex items-center gap-1.5">
            <div className="min-w-0 flex-1">
              <a {...link} className={cn(LINK, "line-clamp-3 pb-1 font-semibold text-balance", tall ? "text-[clamp(28px,3vw,48px)] leading-[1.08] tracking-[-0.025em]" : "text-[clamp(19px,1.6vw,24px)] leading-[1.2] tracking-[-0.01em]")}>
                {story.title}
              </a>
              {story.summary && <p className={cn("my-1 max-w-[60ch] text-[15px] leading-normal text-muted-foreground", tall ? "line-clamp-2" : "line-clamp-1")}>{story.summary}</p>}
              {full ? <Meta story={story} view={null} target={target} onOpen={open} /> : <CardMeta story={story} topic={topic} target={target} onOpen={open} />}
            </div>
            <Rate story={story} onHide={hide} />
          </div>
        </HoverCardTrigger>
        <Preview story={story} />
      </HoverCard>
    </motion.article>
  );
}

function Undo({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return <Button variant="ghost" size="xs" className={cn("-mr-1.5", QUIET, SHOWN_ON_HOVER)} onClick={onClick}>{children}</Button>;
}

function CardMeta({ story, topic, target, onOpen }: { story: Story; topic?: string; target: object; onOpen: () => void }) {
  return (
    <p className={cn(META, "h-[1lh] flex-wrap content-end gap-x-1 overflow-hidden max-[699px]:h-auto")}>
      {/* Where the line is too short for all of it, it wraps, and only the last line shows: without the topic. */}
      {topic && <span>{topic} –</span>}{" "}
      <span className="flex max-w-full min-w-0 gap-1.5 max-[699px]:inline">
        <span className="truncate max-[699px]:whitespace-normal">{story.source}</span>
        <Dash />{" "}
        <span className="shrink-0">{ago(story.at)}</span>
        {counted(story) && <><Dash />{" "}<Counts story={story} target={target} onOpen={onOpen} /></>}
      </span>
    </p>
  );
}

// Right of a story, halfway its text, as quiet as the buttons on top of its card. Always as wide as both buttons, so the
// title doesn't wrap differently once you like it.
function Rate({ story, onHide }: { story: Story; onHide: () => void }) {
  return (
    <div className="-mr-1.5 flex w-12 shrink-0 justify-end">
      {/* Like is last: once it's on it stays, alone, and then it lines up with the edge. */}
      {!story.liked && (
        <Button variant="ghost" size="icon-xs" aria-label={`Hide “${story.title}”`} className={cn(QUIET, SHOWN_ON_HOVER)} onClick={onHide}>
          <XIcon className="size-3.5" />
        </Button>
      )}
      <Button
        variant="ghost" size="icon-xs" aria-label={`Like “${story.title}”`} aria-pressed={story.liked}
        className={cn(QUIET, story.liked ? "text-warm hover:text-warm" : SHOWN_ON_HOVER)} onClick={() => okaeri.like(story.id, !story.liked)}
      >
        {/* A small bounce when it fills. */}
        <motion.span key={String(story.liked)} initial={story.liked && { scale: 0.7 }} animate={{ scale: 1 }} transition={{ type: "spring", visualDuration: 0.3, bounce: 0.5 }}>
          <HeartIcon className={cn("size-3.5", story.liked && "fill-current")} />
        </motion.span>
      </Button>
    </div>
  );
}

function Preview({ story }: { story: Story }) {
  if (!story.summary) return null;
  return (
    <HoverCardContent side="bottom" align="start" sideOffset={4} collisionPadding={16} className="pointer-events-none w-80 text-sm">
      <p className="mb-1 font-medium">{story.title}</p>
      <p className="line-clamp-[12] text-muted-foreground">{story.summary}</p>
    </HoverCardContent>
  );
}

const LINK = "rounded-sm wrap-anywhere text-pretty transition-colors outline-none visited:text-muted-foreground hover:text-warm focus-visible:ring-[3px] focus-visible:ring-ring/50";
// On a touch screen a finger gets more room than the button shows.
const QUIET = "relative [@media(hover:none)]:after:absolute [@media(hover:none)]:after:inset-x-0 [@media(hover:none)]:after:-inset-y-2.5 text-muted-foreground hover:bg-transparent dark:hover:bg-transparent"; // a box would be a dark spot on the glass
// On one line, cut where it must be. On a phone it goes on on the next.
const META = "flex min-w-0 gap-1.5 text-[12.5px] leading-[1.4] whitespace-nowrap text-muted-foreground max-[699px]:block max-[699px]:whitespace-normal";
const Dash = () => <span aria-hidden className="max-[699px]:ml-1">–</span>;
const SHOWN_ON_HOVER = "opacity-0 group-has-[:focus-visible]/row:opacity-100 group-hover/row:opacity-100 [@media(hover:none)]:opacity-50";

function Meta({ story, view, target, onOpen }: { story: Story; view: HistoryView | null; target: object; onOpen: () => void }) {
  const age = ago(story.at);
  const parts = [
    story.source,
    view ? `${view} ${age === "now" ? "just now" : `${age} ago`}` : age,
    story.alsoOn.length && !view ? `also on ${story.alsoOn.join(", ")}` : null,
    counted(story) && !view ? <Counts story={story} target={target} onOpen={onOpen} /> : null,
  ].filter(Boolean);
  const thread = counted(story) ? null : story.discussionUrl; // without counts the source leads to the discussion
  return (
    <p className={cn(META, "overflow-hidden")}>
      {parts.map((part, n) => (
        <Fragment key={n}>
          {n > 0 && <><Dash />{" "}</>}
          {thread && !view && n === 0
            ? <a href={thread} {...target} onClick={onOpen} className="shrink-0 transition-colors hover:text-foreground">{part}</a>
            : <span className={typeof part === "string" && part !== age ? "truncate max-[699px]:whitespace-normal" : "shrink-0"}>{part}</span>}
        </Fragment>
      ))}
    </p>
  );
}

const counted = (story: Story) => story.score !== null || story.comments !== null;

// Points and comments, which lead to the discussion.
function Counts({ story, target, onOpen }: { story: Story; target: object; onOpen: () => void }) {
  const stats = (
    <>
      {story.score !== null && <Stat icon={ArrowUpIcon} n={story.score} word="point" />}
      {story.comments !== null && <Stat icon={MessageCircleIcon} n={story.comments} word="comment" />}
    </>
  );
  const row = "inline-flex shrink-0 gap-2";
  if (!story.discussionUrl) return <span className={row}>{stats}</span>;
  return <a href={story.discussionUrl} {...target} onClick={onOpen} className={cn(row, "transition-colors hover:text-foreground")}>{stats}</a>;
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
