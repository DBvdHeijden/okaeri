import tags from "../../../catalog/tags.json";
import type { Medium } from "./types";

export const MAX_TOPICS = 6;
export const LANGUAGES: Record<string, string> = tags.languages;
export const MEDIA = Object.entries(tags.media).map(([id, { label }]) => ({ id: id as Medium, label }));
export const FIELDS: Record<string, Record<string, string>> = tags.topics; // group -> tag -> what it's about
export const TAGS = Object.values(tags.topics).flatMap((group) => Object.keys(group));
