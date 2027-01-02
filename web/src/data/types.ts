// What the interface needs from the app behind it. Three things implement it: engine/ (the hosted version: model,
// ranking, database and feeds in the browser), local.ts (the installed okaeri: Python on your own computer does all that)
// and sample.ts (made-up data, for building the interface). Every call is async.

export type Medium = "paper" | "blog" | "news" | "forum";
export type Sort = "latest" | "recommended";
export type HistoryView = "opened" | "liked" | "hidden";

export interface Source {
  id: string;
  name: string;
  medium: Medium;
  tags: string[];
  site: string;
  language: string;
  description: string;
  custom: boolean; // added by the reader
}

export interface Story {
  id: string;
  title: string;
  url: string;
  source: string;
  medium: Medium;
  at: string; // ISO date: when it was published, or in History when it was opened, liked or hidden
  alsoOn: string[];
  discussionUrl: string | null;
  score: number | null;
  comments: number | null;
  summary: string;
  liked: boolean;
}

// What a search finds, best first in each list.
export interface Found {
  topics: Record<string, Story[]>; // by topic id, without History
  history: Record<HistoryView, Story[]>;
}

export interface Topic {
  id: string; // stays the same when the topic is renamed
  name: string; // only a label
  about: string[]; // words and sentences in the reader's own words, which find its sources and start its ranking
  builtin: "all" | "history" | null;
  media?: Medium[]; // the kinds of source it looks among; all of them when it doesn't say
  sources: string[]; // empty for All and History
  hidden: boolean;
  sort: Sort;
}

export interface Weights {
  like: number;
  hidden: number;
  fresh: number;
  popular: number;
  random: number;
}

export interface Settings {
  name: string;
  links: "new" | "same";
  languages: string[];
  ranking: Weights; // each 0 to 1
  following: string[]; // source ids
  topics: Topic[]; // All first, History last
  guide: "welcome" | "done"; // welcome: a first visit, until you pick topics or skip that
}

export interface Status {
  access: "starting" | "ready"; // starting: the database is opening, or another browser tab has it
  model: { state: "waiting" | "downloading" | "ready" | "failed" | "unsupported"; progress: number; step?: "tokenizer" }; // progress: 0 to 1, where 1 is starting it; step: what downloads, if not the model; unsupported: no WebGPU
  toEmbed: number; // stories Recommended can't rank yet
  fetching: boolean;
  feedErrors: Record<string, string>; // source id -> what went wrong
  rated: number; // stories opened, liked or hidden
}

export interface Placed {
  x: number; // inside a circle of radius 1
  y: number;
  sources: { id: string; closeness: number }[]; // best first
}

export interface NewTopic {
  name: string;
  about: string[];
  media?: Medium[];
  sources: string[];
}

export interface FoundFeed {
  url: string;
  name: string;
  known: boolean; // already one of our sources
}

// The installed okaeri's version.
export interface Updates {
  version: string;
  managed: boolean; // came from the installer; a git checkout updates with git
  newer: string | null; // the release to update to
  checked: boolean; // looked for one
  failed: boolean; // you asked, and GitHub didn't answer
  updating: boolean;
  due: boolean; // time to look again
}

export type Change = "status" | "stories" | "settings" | "sources" | "updates";

export interface Okaeri {
  home: "browser" | "computer"; // where everything is kept
  // Calls back after anything changed, also by itself (new stories, a download moving on). Returns its undo.
  subscribe(listener: (change: Change) => void): () => void;

  status(): Promise<Status>;

  settings(): Promise<Settings>;
  save(changes: Partial<Settings>): Promise<void>;

  stories(topicId: string, view?: HistoryView): Promise<Story[]>; // in order, all of them; view is for History
  search(text: string, meaning: boolean): Promise<Found>; // without meaning by words alone, which doesn't wait for the model
  opened(storyId: string): Promise<void>;
  like(storyId: string, on: boolean): Promise<void>;
  hide(storyId: string, on: boolean): Promise<void>;
  clearHistory(): Promise<void>;
  startOver(): Promise<void>;

  sources(): Promise<Source[]>; // the catalog in the reader's languages, and their own feeds
  findFeed(address: string): Promise<FoundFeed>; // rejects with a message to show
  addFeed(feed: { url: string; name: string; medium: Medium }): Promise<Source>; // follows it too
  removeFeed(sourceId: string): Promise<void>;
  importFeeds(file: File): Promise<number>; // how many; OPML or glance.yml

  loadModel(): Promise<void>; // before the first topic needs it; status has the progress, also when it fails
  place(text: string, media: Medium[]): Promise<Placed>; // waits for the model
  icon(name: string, about: string[]): Promise<string | null>; // one of catalog/icons.json; waits for the model
  addTopics(topics: NewTopic[]): Promise<void>; // each becomes a card; follows its sources, closes the welcome popup

  // Only when it's all in the browser. An installed okaeri's data are files you can copy.
  backup?: {
    export(): Promise<Blob>;
    import(file: File): Promise<void>;
  };
  // Only when it's installed.
  updates?: {
    state(): Promise<Updates>;
    check(quiet: boolean): Promise<void>; // quiet: not a word when it fails
    install(): Promise<void>; // the page loads itself again once it's done
  };
}
