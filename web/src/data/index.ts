// What the interface uses of the data.
import { okaeri } from "./okaeri";

export { okaeri };
export const HERE = okaeri.home === "computer" ? "on your computer." : "in your browser.";
export { useLive } from "./use-live";
export * from "./types";
export { FIELDS, LANGUAGES, MAX_TOPICS, MEDIA, TAGS } from "./catalog";
