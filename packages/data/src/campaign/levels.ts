// The area level at the end of each act, and the gem levels that a player can have there. The sample guides and the campaign state use these rules.
import type { z } from "zod";
import type { worldArea } from "../schemas/repoe-poe2.js";

export type GemKind = "skill" | "support" | "spirit";
/** Gem level to the item level (drop_level) of its uncut gem. */
export type GemLevels = ReadonlyMap<number, number>;
export type WorldArea = Pick<z.infer<typeof worldArea>, "name" | "act" | "area_level" | "is_town">;

export interface ActLevels {
  /** Act to the area level at its end, in the order of the acts. The keys are the acts of the game. */
  areaLevels: ReadonlyMap<number, number>;
  gemLevels: Readonly<Record<GemKind, GemLevels>>;
}

const ACT_AREA = /^G(\d+)_/;
const UNCUT_GEM = /^Metadata\/Items\/Gems\/(Skill|Support|Reservation)GemUncut(\d+)$/;
const KINDS: Readonly<Record<string, GemKind>> = { Skill: "skill", Support: "support", Reservation: "spirit" };

/** The highest area level of each act. A town and an area with [DNT] in its name do not count. */
export function actAreaLevels(areas: Readonly<Record<string, WorldArea>>): Map<number, number> {
  const highest = new Map<number, number>();
  for (const [id, area] of Object.entries(areas)) {
    const found = ACT_AREA.exec(id);
    if (found === null || area.is_town || area.name.includes("[DNT]")) continue;
    const act = Number(found[1]);
    highest.set(act, Math.max(highest.get(act) ?? area.area_level, area.area_level));
  }
  return new Map([...highest].sort(([one], [other]) => one - other));
}

/** Reads the uncut gems that have a gem level. The entries with no number and the quest entries do not count. */
export function uncutGemLevels(items: Readonly<Record<string, { drop_level?: unknown }>>): Record<GemKind, Map<number, number>> {
  const levels: Record<GemKind, Map<number, number>> = { skill: new Map(), support: new Map(), spirit: new Map() };
  for (const [id, item] of Object.entries(items)) {
    const found = UNCUT_GEM.exec(id);
    if (found === null) continue;
    if (typeof item.drop_level !== "number") throw new Error(`Source data is not valid: data/base_items.json[${id}].drop_level is not a number`);
    levels[KINDS[found[1]!]!].set(Number(found[2]), item.drop_level);
  }
  return levels;
}

export interface HighestGemLevel {
  /** null with atLeast false: no gem level is available. null with atLeast true: not known. */
  level: number | null;
  /** The highest available gem levels have the same item level, so the data does not separate them. The level is the highest one below them. */
  atLeast: boolean;
}

export function highestGemLevel(levels: GemLevels, areaLevel: number): HighestGemLevel {
  const available = [...levels].filter(([, itemLevel]) => itemLevel <= areaLevel).sort(([one], [other]) => other - one);
  const top = available[0];
  if (top === undefined) return { level: null, atLeast: false };
  if (available.filter(([, itemLevel]) => itemLevel === top[1]).length === 1) return { level: top[0], atLeast: false };
  return { level: available.find(([, itemLevel]) => itemLevel < top[1])?.[0] ?? null, atLeast: true };
}

/** Says if a gem level is available at an area level. "not known": the data has no such gem level, or it does not separate the level from other levels. */
export function gemLevelState(levels: GemLevels, gemLevel: number, areaLevel: number): "yes" | "no" | "not known" {
  const itemLevel = levels.get(gemLevel);
  if (itemLevel === undefined) return "not known";
  if (itemLevel > areaLevel) return "no";
  return gemLevel <= (highestGemLevel(levels, areaLevel).level ?? 0) ? "yes" : "not known";
}
