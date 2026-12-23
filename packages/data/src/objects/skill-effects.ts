// The links from a skill to the modifiers that it gives or changes (D-090).
// A link needs a stat ID of the modifier and a text for that stat ID in the stat_text of the skill (repoe skills.json).
// It is not a text comparison: the text is only the reason for the player, and its words give only the direction.
// skillEffectsFromData is pure. loadSkillEffects reads the file. The page data and the command-line tools both use it.

import { withoutLinkMarks } from "../preview/browser.js";
import { readSnapshotJson, type LoadedSnapshotSet } from "../set.js";
import { cleanTemplate, reduceTemplate, type Direction, type Reduced } from "./modifier-name.js";
import type { ModifierObject, ModifierSet, ModifierStat } from "./modifier-schemas.js";
import type { ObjectSet, SkillObject } from "./schemas.js";

/** The gem levels that the player sees. The direction of a line uses the second one. */
const FIRST_LEVEL = 1;
const LAST_LEVEL = 20;

export interface EffectLine {
  /** The game text without link marks. It keeps the line breaks of the game, which can be in the middle of a sentence. levels holds the shown gem levels that have it. It is empty when the text has no level. */
  texts: { levels: number[]; text: string }[];
  /** false: a clear disadvantage or an unknown direction. The page shows the line, but it gives no points. */
  helps: boolean;
}

/** Skill record ID to modifier ID to the lines of that skill for that modifier. */
export type SkillEffects = ReadonlyMap<string, ReadonlyMap<string, readonly EffectLine[]>>;

interface RawStat {
  id?: string;
  value?: number;
}
interface RawPart {
  stats?: (RawStat | null)[];
  stat_text?: Record<string, string>;
}
interface RawSkill {
  stat_sets?: { static?: RawPart; per_level?: Record<string, RawPart> }[];
}

/** One text line of a skill: one key of stat_text in one stat set. */
export interface SkillLine {
  statIds: string[];
  /** null: the text has no gem level. */
  texts: { level: number | null; text: string; values: ReadonlyMap<string, number> }[];
}

/** The value of a stat at one level: the entry with the ID, or the entry at the place of the static stat, or the static value. */
function valueOf(id: string, fixed: RawPart, level: RawPart): number | undefined {
  const place = fixed.stats?.findIndex((stat) => stat?.id === id) ?? -1;
  const byPlace = place < 0 || level.stats?.[place]?.id !== undefined ? undefined : level.stats?.[place]?.value;
  return level.stats?.find((stat) => stat?.id === id)?.value ?? byPlace ?? fixed.stats?.[place]?.value;
}

/** The text lines of one entry of skills.json. An empty text is no line. */
export function skillLines(entry: RawSkill | undefined): SkillLine[] {
  return (entry?.stat_sets ?? []).flatMap(({ static: fixed = {}, per_level: levels = {} }) => {
    const lines = new Map<string, SkillLine>();
    const add = (level: number | null, part: RawPart): void => {
      for (const [key, text] of Object.entries(part.stat_text ?? {})) {
        if (text.trim() === "") continue;
        const statIds = key.split("\n").filter((id) => id !== "");
        const line = lines.get(key) ?? { statIds, texts: [] };
        const values = statIds.flatMap((id): [string, number][] => {
          const value = valueOf(id, fixed, part);
          return value === undefined ? [] : [[id, value]];
        });
        line.texts.push({ level, text, values: new Map(values) });
        lines.set(key, line);
      }
    };
    add(null, fixed);
    for (const level of Object.keys(levels).map(Number).sort((a, b) => a - b)) add(level, levels[level]!);
    return [...lines.values()];
  });
}

const only = (directions: readonly Direction[]): Direction | null => (new Set(directions).size === 1 ? directions[0]! : null);

/**
 * The direction of a game text for one modifier. null when it is unknown.
 * The parser reads a text with one value, so each number becomes the value in turn. Results for the name of the modifier come first.
 * A text with no clear direction uses the sign of the value, when the template of the stat has the direction "increase".
 */
export function lineDirection(text: string, core: string, stats: readonly { direction: Direction; value: number | undefined }[]): Direction | null {
  const cleaned = cleanTemplate(text);
  const results = [...cleaned.matchAll(/[+-]?\d+(?:\.\d+)?/g)]
    .map((number) => reduceTemplate(`${cleaned.slice(0, number.index)}{0}${cleaned.slice(number.index + number[0].length)}`, 1))
    .filter((result): result is Reduced => result.ok);
  const named = results.filter((result) => result.core === core);
  return (
    only((named.length > 0 ? named : results).map(({ direction }) => direction)) ??
    only(stats.flatMap(({ direction, value }) => (direction !== "increase" || !value ? [] : [value > 0 ? "increase" : "decrease"])))
  );
}

/** The texts at the two shown gem levels. A line with neither of them shows its lowest level. Equal texts show one time. */
function shownTexts({ texts }: SkillLine): EffectLine["texts"] {
  const shown = texts.filter(({ level }) => level === null || level === FIRST_LEVEL || level === LAST_LEVEL);
  const out = new Map<string, number[]>();
  for (const { level, text } of shown.length > 0 ? shown : texts.slice(0, 1)) {
    const plain = withoutLinkMarks(text).trim().replace(/\s*\n\s*/g, "\n");
    out.set(plain, [...(out.get(plain) ?? []), ...(level === null ? [] : [level])]);
  }
  return [...out].map(([text, levels]) => ({ levels, text }));
}

/** Flat values and "taken" effects count in both directions. The others count only when the line increases the effect. */
function effectLine(line: SkillLine, modifier: ModifierObject, stats: readonly ModifierStat[]): EffectLine {
  const { text, values } = line.texts.find(({ level }) => level === LAST_LEVEL) ?? line.texts.at(-1)!;
  const helps =
    modifier.taken ||
    stats.some(({ kind }) => kind === "FLAT") ||
    lineDirection(text, modifier.core, stats.map(({ statId, direction }) => ({ direction, value: values.get(statId) }))) === "increase";
  return { texts: shownTexts(line), helps };
}

export function skillEffectsFromData(entries: Readonly<Record<string, unknown>>, skills: readonly Pick<SkillObject, "id" | "grantedSkills">[], { modifiers }: Pick<ModifierSet, "modifiers">): SkillEffects {
  const byStat = new Map(modifiers.flatMap((modifier) => modifier.stats.map((stat) => [stat.statId, { modifier, stat }] as const)));
  const out = new Map<string, Map<string, EffectLine[]>>();
  for (const skill of skills) {
    const effects = new Map<string, EffectLine[]>();
    for (const line of skill.grantedSkills.flatMap(({ id }) => skillLines(entries[id] as RawSkill | undefined))) {
      const linked = line.statIds.flatMap((id) => byStat.get(id) ?? []);
      const modifier = linked[0]?.modifier;
      if (modifier === undefined) continue;
      if (linked.some((other) => other.modifier !== modifier)) throw new Error(`Source data is not valid: one text of ${skill.id} has stats of two modifiers: ${line.statIds.join(", ")}.`);
      const effect = effectLine(line, modifier, linked.map(({ stat }) => stat));
      const lines = effects.get(modifier.id) ?? [];
      // Two parts of a skill can have the same line.
      if (!lines.some((other) => JSON.stringify(other) === JSON.stringify(effect))) effects.set(modifier.id, [...lines, effect]);
    }
    if (effects.size > 0) out.set(skill.id, effects);
  }
  return out;
}

export function loadSkillEffects(set: LoadedSnapshotSet, objects: Pick<ObjectSet, "skills">, modifiers: ModifierSet): SkillEffects {
  return skillEffectsFromData(readSnapshotJson(set, "repoe-poe2", "data/skills.json") as Record<string, unknown>, objects.skills, modifiers);
}
