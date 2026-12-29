// The separate calculation (decision 11 of docs/phases/04.6-brief.md). It reads only our pinned data, and no file or result of Path of Building.
// Label of the formula: COMMUNITY EVIDENCE, with these parts that a game text in the pinned data proves:
// - An attack uses the critical hit chance of the weapon, and a spell has its own (data/keywords.json, "Critical").
// - Gained damage scales with the modifiers to its new type (data/keywords.json, "Gain").

import { readSnapshotJson, type LoadedSnapshotSet } from "../set.js";
import type { SetupInput } from "./format.js";
import { readBaseItems, type WeaponBase } from "./setups.js";

export const DAMAGE_TYPES = ["physical", "lightning", "cold", "fire", "chaos"] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];
export type HitRange = { min: number; max: number };

export interface ExpectedValues {
  /** Not rounded. A type with no entry deals no hit damage. */
  hit: Partial<Record<DamageType, HitRange>>;
  /** Percent. */
  critChance: number;
  /** Casts or attacks each second. For a skill with a cooldown, this is the speed of one use. */
  rate: number;
  /** Mana for one use, rounded down. For a skill with a cost over time: Mana each second, not rounded. */
  cost: number;
  costPerSecond: boolean;
}

interface StatEntry {
  id?: string | null;
  value?: number | null;
}
interface LevelStats {
  stats?: (StatEntry | null)[] | null;
  damage_multiplier?: number | null;
}
/** The text of each stat that has one. The key is the stat, or a list of stats with line breaks. */
type StatText = Record<string, string> | null;
export interface SkillRecord {
  cast_time?: number | null;
  static?: { attack_speed_multiplier?: number | null; cost_multiplier?: number | null } | null;
  per_level: Record<string, { costs?: Record<string, number> | null }>;
  stat_sets: { id?: string; static: LevelStats & { crit_chance?: number | null; stat_text?: StatText }; per_level: Record<string, LevelStats & { stat_text?: StatText }> }[];
}
export interface GemRecord {
  grants_skills?: string[] | null;
}

interface Totals {
  /** Multipliers of the hit damage: for each type, and for all types together. */
  more: Record<DamageType, number>;
  /** Percent of all hit damage that the skill gains as this type. */
  gain: Partial<Record<DamageType, number>>;
  speedMore: number;
  costMore: number;
  noCrit: boolean;
}

const more = (totals: Totals, types: readonly DamageType[], value: number): void => {
  for (const type of types) totals.more[type] *= 1 + value / 100;
};

/** The support stats that the calculation knows. A support with a different stat has no expected value. */
const SUPPORT_STATS: Readonly<Record<string, (totals: Totals, value: number) => void>> = {
  "support_controlled_destruction_spell_damage_+%_final": (totals, value) => more(totals, DAMAGE_TYPES, value),
  global_cannot_crit: (totals) => void (totals.noCrit = true),
  "support_slow_cast_spell_damage_+%_final": (totals, value) => more(totals, DAMAGE_TYPES, value),
  "support_slow_cast_cast_speed_+%_final": (totals, value) => void (totals.speedMore *= 1 + value / 100),
  "non_skill_base_all_damage_%_to_gain_as_physical": (totals, value) => void (totals.gain.physical = (totals.gain.physical ?? 0) + value),
  "support_steel_infusion_elemental_damage_+%_final": (totals, value) => more(totals, ["lightning", "cold", "fire"], value),
  // It counts only for a skill with area damage (see AREA_DAMAGE_STAT below).
  "support_area_concentrate_area_damage_+%_final": (totals, value) => more(totals, DAMAGE_TYPES, value),
  // The area is not a value of this calculation.
  "support_concentrated_effect_skill_area_of_effect_+%_final": () => undefined,
  "base_skill_area_of_effect_+%": () => undefined,
};
const AREA_DAMAGE_STAT = "support_area_concentrate_area_damage_+%_final";

/** The values of one stat set at one gem level. An entry of the level replaces the static entry with the same position. */
export function statValues(skill: SkillRecord, gemLevel: number, setIndex = 0): Map<string, number> {
  const set = skill.stat_sets[setIndex];
  if (set === undefined) throw new Error("The skill has no stat set.");
  const values = new Map<string, number>();
  const level = set.per_level[String(gemLevel)]?.stats ?? [];
  const fixed = set.static.stats ?? [];
  for (let index = 0; index < Math.max(level.length, fixed.length); index += 1) {
    const id = level[index]?.id ?? fixed[index]?.id;
    const value = level[index]?.value ?? fixed[index]?.value;
    if (id != null && value != null) values.set(id, value);
  }
  return values;
}

/** null: a support has an effect that this calculation does not know. */
export function expectedValues(skill: SkillRecord, supports: readonly SkillRecord[], gemLevel: number, weapon: WeaponBase | null): ExpectedValues | null {
  const stats = statValues(skill, gemLevel);
  const totals: Totals = {
    more: { physical: 1, lightning: 1, cold: 1, fire: 1, chaos: 1 },
    gain: {},
    speedMore: 1 + (skill.static?.attack_speed_multiplier ?? 0) / 100,
    costMore: 1,
    noCrit: false,
  };
  // Text in the pinned data: "{0}% more Attack Speed" (active_skill_gem_stat_descriptions.json).
  totals.speedMore *= 1 + (stats.get("supplementary_stat_container_attack_speed_+%_final") ?? 0) / 100;
  for (const support of supports) {
    totals.costMore *= (support.static?.cost_multiplier ?? 100) / 100;
    for (const [id, value] of statValues(support, 1)) {
      const apply = SUPPORT_STATS[id];
      if (apply === undefined) return null;
      if (id === AREA_DAMAGE_STAT && !stats.has("is_area_damage")) continue;
      apply(totals, value);
    }
  }

  // The base damage: a spell has its own, and an attack uses a part of the weapon damage.
  const base: Partial<Record<DamageType, HitRange>> = {};
  for (const type of DAMAGE_TYPES) {
    const [min, max] = [stats.get(`spell_minimum_base_${type}_damage`), stats.get(`spell_maximum_base_${type}_damage`)];
    if (min !== undefined && max !== undefined) base[type] = { min, max };
  }
  const set = skill.stat_sets[0]!;
  const part = set.per_level[String(gemLevel)]?.damage_multiplier;
  let useMs = skill.cast_time;
  let crit = set.static.crit_chance;
  if (part != null) {
    const { physical_damage_min: min, physical_damage_max: max, attack_time, critical_strike_chance } = weapon?.properties ?? {};
    if (min == null || max == null) throw new Error("The attack needs a weapon with physical damage.");
    base.physical = { min: (min * part) / 100, max: (max * part) / 100 };
    [useMs, crit] = [attack_time, critical_strike_chance];
  }
  if (useMs == null || crit == null) throw new Error("The data has no use time or no critical hit chance.");

  const all = Object.values(base).reduce((sum, { min, max }) => ({ min: sum.min + min, max: sum.max + max }), { min: 0, max: 0 });
  const hit: ExpectedValues["hit"] = {};
  for (const type of DAMAGE_TYPES) {
    const gain = (totals.gain[type] ?? 0) / 100;
    const [min, max] = [((base[type]?.min ?? 0) + all.min * gain) * totals.more[type], ((base[type]?.max ?? 0) + all.max * gain) * totals.more[type]];
    if (max > 0) hit[type] = { min, max };
  }
  const costs = skill.per_level[String(gemLevel)]?.costs ?? {};
  const [perMinute, perUse] = [costs.ManaPerMinute, costs.Mana];
  if (perMinute === undefined && perUse === undefined) throw new Error("The data has no Mana cost.");
  return {
    hit,
    critChance: totals.noCrit ? 0 : crit / 100,
    rate: (1000 / useMs) * totals.speedMore,
    // The small addition stops an error of the binary numbers: 1.15 x 20 must not become 22.
    cost: perMinute === undefined ? Math.floor(perUse! * totals.costMore + 1e-9) : (perMinute / 60) * totals.costMore,
    costPerSecond: perMinute !== undefined,
  };
}

/** The expected values of one setup, from the pinned data. */
export function expectedOf(set: LoadedSnapshotSet): (input: SetupInput) => ExpectedValues | null {
  const gems = readSnapshotJson(set, "repoe-poe2", "data/skill_gems.json") as Record<string, GemRecord>;
  const skills = readSnapshotJson(set, "repoe-poe2", "data/skills.json") as Record<string, SkillRecord>;
  const items = readBaseItems(set);
  const record = (gemId: string): SkillRecord => {
    const skill = skills[gems[gemId]?.grants_skills?.[0] ?? ""];
    if (skill === undefined) throw new Error(`The pinned data has no skill for ${gemId}.`);
    return skill;
  };
  return ({ skill, weapon }) => expectedValues(record(skill.id), skill.supports.map(record), skill.gemLevel, weapon === null ? null : (items[weapon] ?? null));
}
