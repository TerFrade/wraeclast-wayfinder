// The version and the check of the page file "tree-effects.json" (phase 4.2B). load-effects.ts makes the file.
// This file has no file access, so the page can load it with the match rule.
import { z } from "zod";
import type { EffectsData } from "./load-effects.js";

/** Change it when the format or the meaning of a field changes. */
export const EFFECTS_VERSION = "4.2b.1";

const points = z.number().int().min(0);
/** The program that writes the file checks each entry. Thus the page checks only the version and the main parts, because a check of each entry costs time. */
const file = z.looseObject({
  version: z.literal(EFFECTS_VERSION),
  texts: z.custom((value) => typeof value === "object" && value !== null),
  skills: z.custom((value) => typeof value === "object" && value !== null),
  points: z.strictObject({ passive: points, ascendancy: points }),
});

/** An error for a file of a different version. */
export function readEffects(value: unknown): EffectsData {
  file.parse(value);
  return value as EffectsData;
}
