import type { Settings, Topic } from "@/data";

// The topics to show, hidden ones too. With a single topic All would be the same list twice, so it's only there when you
// follow something outside that topic.
export function topicsOf({ topics, following }: Settings): Topic[] {
  const own = topics.filter((t) => !t.builtin);
  const same = own.length === 1 && own[0].sources.length > 0 && following.every((id) => own[0].sources.includes(id));
  return same ? topics.filter((t) => t.builtin !== "all") : topics;
}
