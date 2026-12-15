// Quality data of skills and supports (phase 2B, task 3).
// The numbers stay as in the sources. This layer does not scale them and does not compute effects.
// Unknown is not zero: a missing key gives state "unknown", never an empty list and never 0.

import type { PobQualityStat, PobSkillQuality, QualityObject, QualitySet, QualityState, QualityStat } from "./schemas.js";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The status of the meaning of alt_quality_stats. The owner confirmed it for Arc. poe2db labels it Advanced Thaumaturgy. */
export const ALT_MEANING = "owner-confirmed for Arc; poe2db labels it Advanced Thaumaturgy for the skills it lists; unverified in game for other skills" as const;

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Read one quality list of a repoe-poe2 stat set. undefined (key missing) gives null. A list gives its entries, in source order. */
function readQualityList(value: unknown, where: string): QualityStat[] | null {
  if (value === undefined) return null;
  if (!Array.isArray(value)) throw new Error(`Source data is not valid: ${where} is not a list`);
  return value.map((x, i) => {
    if (!isObj(x) || typeof x["stat"] !== "string" || !isObj(x["stats"])) throw new Error(`Source data is not valid: ${where}[${i}] has no text "stat" and no object "stats"`);
    const stats: Record<string, number> = {};
    const raw = x["stats"];
    for (const k of Object.keys(raw).sort(cmp)) {
      const n = raw[k];
      if (typeof n !== "number") throw new Error(`Source data is not valid: ${where}[${i}].stats.${k} is not a number`);
      stats[k] = n;
    }
    return { text: x["stat"], stats };
  });
}

/**
 * The quality stat sets of one skills.json entry.
 * null means the entry has no stat_sets list. Then the quality is unknown.
 */
export function readRepoeQuality(skillId: string, entry: Record<string, unknown>): QualitySet[] | null {
  const sets = entry["stat_sets"];
  if (!Array.isArray(sets)) return null;
  return sets.map((ss, i) => {
    const st = isObj(ss) && isObj(ss["static"]) ? ss["static"] : null;
    const id = isObj(ss) && typeof ss["id"] === "string" ? ss["id"] : `(stat set ${i} has no id)`;
    const where = `skills.json[${skillId}].stat_sets[${i}].static`;
    return {
      skillId,
      statSetId: id,
      base: st === null ? null : readQualityList(st["quality_stats"], `${where}.quality_stats`),
      alternate: st === null ? null : readQualityList(st["alt_quality_stats"], `${where}.alt_quality_stats`),
    };
  });
}

function readPobList(value: unknown, where: string): PobQualityStat[] | null {
  if (value === undefined) return null;
  if (!Array.isArray(value)) throw new Error(`Source data is not valid: ${where} is not a list`);
  return value.map((x, i) => {
    if (!Array.isArray(x) || typeof x[0] !== "string" || typeof x[1] !== "number" || !Array.isArray(x[2]) || !x[2].every((n) => typeof n === "number")) {
      throw new Error(`Source data is not valid: ${where}[${i}] is not [statId, number, [numbers]]`);
    }
    return { statId: x[0], value: x[1], indexes: [...(x[2] as number[])] };
  });
}

/** The PoB quality record of one skill entry (Skills/*.json). */
export function readPobQuality(skillId: string, file: string, entry: Record<string, unknown>): PobSkillQuality {
  return {
    skillId,
    file,
    qualityStats: readPobList(entry["qualityStats"], `${file}[${skillId}].qualityStats`),
    altQualityStats: readPobList(entry["altQualityStats"], `${file}[${skillId}].altQualityStats`),
  };
}

/**
 * The state of the quality data of one gem.
 * known: at least one quality entry exists in a stat set of a granted skill.
 * none-in-source: every granted skill has an entry, a stat set list, and both lists in every stat set, and all lists are empty.
 * unknown: anything else (a key is missing). The code does not write "none" for a missing key.
 */
export function qualityState(grantedFound: number, grantedTotal: number, perSkill: (QualitySet[] | null)[]): QualityState {
  const all = perSkill.flat();
  if (all.some((s) => (s?.base?.length ?? 0) > 0 || (s?.alternate?.length ?? 0) > 0)) return "known";
  const complete =
    grantedTotal > 0 &&
    grantedFound === grantedTotal &&
    perSkill.every((p) => p !== null && p.length > 0 && p.every((s) => s.base !== null && s.alternate !== null));
  return complete ? "none-in-source" : "unknown";
}

/** The status of the unit rule (number x quality% / 1000). The owner checked it in game for Arc only (D-040). */
export const UNIT_STATUS = "owner-verified in game for Arc only; other skills unverified" as const;

/**
 * The default maximum quality from the keyword texts.
 * The text of MaximumQuality must be exactly "The default maximum [Quality] N%." and the text of Quality must hold "up to a default maximum of N%" with the same N.
 * Any other text gives null. Then the maximum is unknown, never 0.
 */
export function parseDefaultMaxQuality(maximumQualityText: string | undefined, qualityText: string | undefined): number | null {
  if (maximumQualityText === undefined || qualityText === undefined) return null;
  const a = /^The default maximum \[Quality\] (\d{1,3})%\.$/.exec(maximumQualityText.trim());
  const b = /up to a default maximum of (\d{1,3})%/.exec(qualityText);
  if (a === null || b === null || a[1] !== b[1]) return null;
  const n = Number(a[1]);
  return n > 0 ? n : null;
}

export function makeMaxQuality(defaultPercent: number | null): QualityObject["maxQuality"] {
  return { state: defaultPercent === null ? "unknown" : "known", defaultPercent, source: "keywords.json MaximumQuality", gemOverride: "unknown" };
}

export function makeQuality(
  state: QualityState,
  statSets: QualitySet[],
  pob: PobSkillQuality[] | null,
  sources: QualityObject["sources"],
  maxQuality: QualityObject["maxQuality"],
): QualityObject {
  return { state, statSets, pobQualityStats: pob, unitStatus: UNIT_STATUS, maxQuality, altMeaning: ALT_MEANING, sources };
}

/** The stat IDs of a list of quality entries, sorted and unique. */
export function statIdsOf(list: readonly { stats: Record<string, number> }[]): string[] {
  return [...new Set(list.flatMap((x) => Object.keys(x.stats)))].sort(cmp);
}
