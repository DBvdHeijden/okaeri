// The data the interface runs on. While developing, ?sample in the address switches to made-up data; sample.ts has its scenes.
import { okaeri as engine } from "./engine/okaeri";
import type { Okaeri } from "./types";

const made = import.meta.env.DEV && new URLSearchParams(location.search).has("sample");
export const okaeri: Okaeri = made ? (await import("./sample")).okaeri : engine;
