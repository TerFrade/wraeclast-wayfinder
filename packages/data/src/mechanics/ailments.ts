// The ailments that a skill can cause (mechanics library, rules "shock" to "damage-gained-as-extra").
// ailmentFacts is pure. The damage changes of the skill itself come from its stats.
// Supports, the passive tree and items can give more changes (parameter "changes").
// An unclear case needs a reviewed decision in ailment-decisions.ts. Without one the result is "not known".

import type { SkillObject } from "../objects/schemas.js";
import { isSupportPart } from "../rank/weapons.js";
import { AILMENT_DECISIONS, DAMAGE_DECISIONS, type AilmentDecision, type DamageDecision } from "./ailment-decisions.js";

export const AILMENTS = ["Shock", "Ignite", "Freeze", "Chill", "Poison", "Bleeding"] as const;
export type Ailment = (typeof AILMENTS)[number];

export const DAMAGE_TYPES = ["Physical", "Lightning", "Fire", "Cold", "Chaos"] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];

export type State = "yes" | "no" | "not known";

export interface DamageChange {
  from: DamageType | "All";
  to: DamageType;
  percent: number;
  kind: "convert" | "gain as extra";
  /** The game applies the changes of the skill first, then the changes of all other sources. */
  step: "skill" | "other";
  /** null: the change is always active. */
  condition: string | null;
}

/** How the result was found. "minion": only a Minion of the skill can cause it, and its damage is not in the data that this rule reads. */
export type AilmentBasis = "damage" | "chance" | "reviewed" | "stopped" | "minion" | "no source" | "no decision";

export interface AilmentFact {
  state: State;
  basis: AilmentBasis;
  /** The granted skills that cause it. The type condition of a combination applies to these parts. Empty when the state is not "yes". */
  parts: string[];
  /** What this result needs: the conditions of the damage changes and of the reviewed decisions. Empty: always. */
  conditions: string[];
  /** The reason of the reviewed decision. */
  note: string | null;
}

export interface SkillPart {
  id: string;
  types: readonly string[];
  /** The damage types of the hits of this part, with the conditions as in AilmentFact. */
  hits: Readonly<Record<DamageType, Pick<AilmentFact, "state" | "conditions">>>;
}

export interface SkillFacts {
  ailments: Readonly<Record<Ailment, AilmentFact>>;
  parts: readonly SkillPart[];
}

/** Skill record ID to the ailments that the skill can cause for sure, and those that it uses. load.ts makes it. */
export type SkillAilments = ReadonlyMap<string, { causes: readonly Ailment[]; uses: readonly Ailment[] }>;

interface RawStat {
  id?: string;
  value?: number;
}
interface RawLevel {
  damage_multiplier?: number;
  stats?: (RawStat | null)[];
}
export interface RawSkillEntry {
  active_skill?: { types?: string[] };
  stat_sets?: { static?: RawLevel; per_level?: Record<string, RawLevel> }[];
}
export type RawSkillEntries = Readonly<Record<string, RawSkillEntry | undefined>>;

/** A stat that stops an ailment for its stat set. */
const STOPS: Readonly<Record<Ailment, readonly string[]>> = {
  Shock: ["never_shock", "active_skill_never_freeze_shock_ignite"],
  Ignite: ["never_ignite", "active_skill_never_freeze_shock_ignite"],
  Freeze: ["never_freeze", "never_freeze_or_chill", "active_skill_never_freeze_shock_ignite"],
  Chill: ["never_freeze_or_chill", "cold_damage_cannot_chill"],
  Poison: ["cannot_poison"],
  Bleeding: ["cannot_cause_bleeding"],
};
const FREEZE_BUILDUP = "active_skill_hit_damage_freeze_multiplier_+%_final";

/** The damage type that causes an ailment. Poison and Bleeding need their own chance instead. */
export const CAUSED_BY: Readonly<Partial<Record<Ailment, DamageType>>> = { Shock: "Lightning", Ignite: "Fire", Freeze: "Cold", Chill: "Cold" };

const OWN_CHANCE: Readonly<Partial<Record<Ailment, readonly string[]>>> = {
  Poison: ["base_chance_to_poison_on_hit_%", "global_poison_on_hit"],
  Bleeding: ["base_chance_to_inflict_bleeding_%", "attacks_inflict_bleeding_on_hit", "global_bleed_on_hit", "arohongui_blood_moon_bleed_chance_%_per_stage"],
};

const NO_HIT = ["base_deal_no_damage", "display_statset_no_hit_damage"];
const BASE_DAMAGE = /^(?:(?:spell|secondary)_minimum_base|(main_hand_weapon|off_hand_weapon)_minimum|attack_minimum_added)_(physical|lightning|fire|cold|chaos)_damage$/;
const OWN_CHANGE = /^active_skill_base_(physical|all)_damage_%_to_(convert_to|gain_as)_(physical|lightning|fire|cold|chaos)$/;
/** A stat that can give damage of a type, but not in a form that this rule reads. */
const OTHER_DAMAGE = /gain|convert|added|_as_/;
const NOT_OTHER_DAMAGE = /maximum|_armour_and_|per_15_shield/;

const typeName = (word: string): DamageType => DAMAGE_TYPES.find((type) => type.toLowerCase() === word)!;
const record = <K extends string, V>(keys: readonly K[], value: (key: K) => V): Record<K, V> => Object.fromEntries(keys.map((key) => [key, value(key)])) as Record<K, V>;
const anyOf = (states: readonly State[]): State => (states.includes("yes") ? "yes" : states.includes("not known") ? "not known" : "no");

/** The highest value of each stat of a stat set. A level value with no ID belongs to the static stat at the same place. */
export function statValues(statSet: NonNullable<RawSkillEntry["stat_sets"]>[number]): Map<string, number> {
  const out = new Map<string, number>();
  const fixed = statSet.static?.stats ?? [];
  const put = (id: string | undefined, value: number | undefined): void => {
    if (id !== undefined) out.set(id, Math.max(out.get(id) ?? -Infinity, value ?? -Infinity));
  };
  for (const stat of fixed) put(stat?.id, stat?.value);
  for (const level of Object.values(statSet.per_level ?? {})) level.stats?.forEach((stat, place) => stat && put(stat.id ?? fixed[place]?.id, stat.value));
  return out;
}

interface HitSet {
  part: string;
  types: readonly string[];
  stats: ReadonlyMap<string, number>;
  /** The damage types with a base number. Weapon damage starts as Physical. */
  base: ReadonlySet<DamageType>;
  own: readonly DamageChange[];
  /** The damage types that only a stat of an unknown form names. */
  unread: ReadonlySet<DamageType>;
}

function hitSets(id: string, entry: RawSkillEntry): HitSet[] {
  const types = entry.active_skill?.types ?? [];
  if (!types.includes("Hit")) return [];
  return (entry.stat_sets ?? []).flatMap((statSet) => {
    const stats = statValues(statSet);
    if (NO_HIT.some((stat) => stats.has(stat))) return [];
    const base = new Set<DamageType>();
    const own: DamageChange[] = [];
    const unread = new Set<DamageType>();
    let ownWeapon = false;
    for (const [stat, value] of stats) {
      const damage = BASE_DAMAGE.exec(stat);
      const change = OWN_CHANGE.exec(stat);
      if (damage && value > 0) {
        base.add(typeName(damage[2]!));
        ownWeapon ||= damage[1] !== undefined;
      } else if (change && value > 0) {
        own.push({ from: change[1] === "all" ? "All" : "Physical", to: typeName(change[3]!), percent: value, kind: change[2] === "convert_to" ? "convert" : "gain as extra", step: "skill", condition: null });
      } else if (!damage && !change && OTHER_DAMAGE.test(stat) && !NOT_OTHER_DAMAGE.test(stat)) {
        for (const type of ["Lightning", "Fire", "Cold"] as const) if (stat.includes(type.toLowerCase()) || /element|random/.test(stat)) unread.add(type);
      }
    }
    const multiplier = Object.values(statSet.per_level ?? {}).some((level) => level.damage_multiplier !== undefined);
    if (types.includes("Attack") && !ownWeapon && (multiplier || own.length > 0)) base.add("Physical");
    return [{ part: id, types, stats, base, own, unread }];
  });
}

/** One of the two steps. Each change reads the damage at the start of the step. A type with 100% or more conversion is gone. */
function applyChanges(start: Readonly<Record<DamageType, State>>, changes: readonly DamageChange[]): Record<DamageType, State> {
  const reads = (change: DamageChange, type: DamageType): boolean => (change.from === "All" || change.from === type) && change.to !== type && change.percent > 0;
  return record(DAMAGE_TYPES, (type) => {
    const converted = changes.filter((change) => change.kind === "convert" && reads(change, type)).reduce((sum, change) => sum + change.percent, 0);
    const received = changes.filter((change) => change.to === type).flatMap((change) => DAMAGE_TYPES.filter((from) => reads(change, from)).map((from) => start[from]));
    return anyOf([converted >= 100 ? "no" : start[type], ...received]);
  });
}

const isMet = ({ condition }: { condition: string | null }, met: readonly string[]): boolean => condition === null || met.includes(condition);

const byNumber = (types: ReadonlySet<DamageType>): Record<DamageType, State> => record(DAMAGE_TYPES, (type) => (types.has(type) ? "yes" : "no"));

/** The damage of each hit after the step "skill". "more" has the changes of this step that are not in the stats of the skill. They need no type check. */
function ownDamage(sets: readonly HitSet[], decisions: readonly DamageDecision[], met: readonly string[], more: readonly DamageChange[]): Record<DamageType, State>[] {
  const numbers = sets.map(({ base, own }) => applyChanges(byNumber(base), own));
  return sets.map((set, n) =>
    record(DAMAGE_TYPES, (type) => {
      const start = byNumber(set.base);
      if (more.some((change) => change.to === type && applyChanges(start, [change])[type] === "yes")) return "yes";
      const number = numbers[n]![type] === "yes";
      if (number && applyChanges(start, [...set.own, ...more])[type] === "no") return "no";
      const named = set.types.includes(type);
      if (type === "Physical") return number ? "yes" : "no";
      const partHasNumber = sets.some((other, m) => other.part === set.part && numbers[m]![type] === "yes");
      const unclear = number ? !named : (named && !partHasNumber) || set.unread.has(type);
      const reviewed = decisions.find((entry) => entry.damage.includes(type));
      if (reviewed !== undefined && (number || unclear)) return isMet(reviewed, met) ? reviewed.decision : "no";
      return unclear ? "not known" : number ? "yes" : "no";
    }),
  );
}

const isStopped = (ailment: Ailment, { stats }: HitSet): boolean => STOPS[ailment].some((stat) => stats.has(stat)) || (ailment === "Freeze" && (stats.get(FREEZE_BUILDUP) ?? 0) <= -100);

export const isMinionPart = (types: readonly string[]): boolean => types.includes("CreatesMinion") || types.includes("CommandsMinions");

export interface SkillInput {
  id: string;
  parts: readonly { id: string; entry: RawSkillEntry }[];
}

export interface ReviewedCauses {
  damage: readonly DamageDecision[];
  ailments: readonly AilmentDecision[];
}
export const REVIEWED_CAUSES: ReviewedCauses = { damage: DAMAGE_DECISIONS, ailments: AILMENT_DECISIONS };

type CaseFacts = { ailments: Record<Ailment, AilmentFact>; hits: Record<DamageType, State>[] };

/** The facts when exactly the conditions in "met" are true. */
function factsWith(skill: SkillInput, changes: readonly DamageChange[], reviewed: ReviewedCauses, met: readonly string[]): CaseFacts {
  const sets = skill.parts.flatMap(({ id, entry }) => hitSets(id, entry));
  const inStep = (step: DamageChange["step"]): DamageChange[] => changes.filter((change) => change.step === step && isMet(change, met));
  const decisions = reviewed.damage.filter((entry) => entry.skillId === skill.id);
  const damage = ownDamage(sets, decisions, met, inStep("skill")).map((start) => applyChanges(start, inStep("other")));
  const hasMinion = skill.parts.some(({ entry }) => isMinionPart(entry.active_skill?.types ?? []));

  const fact = (ailment: Ailment): AilmentFact => {
    const result = (state: State, basis: AilmentBasis, parts: string[] = [], note: string | null = null, conditions: string[] = met.slice()): AilmentFact => ({ state, basis, parts: [...new Set(parts)], conditions, note });
    const type = CAUSED_BY[ailment];
    const caused = sets.map((set, n): State => (type !== undefined ? damage[n]![type] : OWN_CHANCE[ailment]!.some((stat) => (set.stats.get(stat) ?? 0) > 0) ? "yes" : "no"));
    const open = sets.map((set, n) => (isStopped(ailment, set) ? "no" : caused[n]!));
    const from = sets.flatMap((set, n) => (open[n] === "yes" ? [set.part] : []));
    if (from.length > 0) return result("yes", type === undefined ? "chance" : "damage", from);
    const entry = reviewed.ailments.find((item) => item.skillId === skill.id && item.ailments.includes(ailment));
    if (entry !== undefined) return result(entry.decision, "reviewed", entry.decision === "yes" ? skill.parts.map(({ id }) => id) : [], entry.reason, [...met, ...(entry.condition === null ? [] : [entry.condition])]);
    if (open.includes("not known")) {
      const unknown = decisions.find(({ decision }) => decision === "not known");
      return result("not known", unknown === undefined ? "no decision" : "reviewed", [], unknown?.reason ?? null);
    }
    if (hasMinion) return result("not known", "minion");
    return result("no", caused.some((state) => state !== "no") ? "stopped" : "no source", [], decisions.find((item) => type !== undefined && item.damage.includes(type))?.reason ?? null);
  };
  const hits = skill.parts.map(({ id }) => record(DAMAGE_TYPES, (type) => anyOf(sets.flatMap((set, n) => (set.part === id ? [damage[n]![type]] : [])))));
  return { ailments: record(AILMENTS, fact), hits };
}

const MAX_CONDITIONS = 10;

/**
 * What a skill can cause, by itself or with the changes of other sources.
 * A change or a reviewed decision can have a condition. It can add an ailment and can remove one. The result is "yes" when at least one set of met conditions gives it.
 * conditions then has the smallest such set.
 */
export function ailmentFacts(skill: SkillInput, changes: readonly DamageChange[] = [], reviewed: ReviewedCauses = REVIEWED_CAUSES): SkillFacts {
  const conditions = [...new Set([...changes, ...reviewed.damage.filter(({ skillId }) => skillId === skill.id)].flatMap(({ condition }) => condition ?? []))];
  if (conditions.length > MAX_CONDITIONS) throw new Error(`Too many conditions for the damage changes of ${skill.id}: ${conditions.length}. The limit is ${MAX_CONDITIONS}.`);
  const cases = Array.from({ length: 2 ** conditions.length }, (_, bits) => conditions.filter((_condition, n) => bits & (1 << n)))
    .sort((a, b) => a.length - b.length)
    .map((met) => ({ met, facts: factsWith(skill, changes, reviewed, met) }));
  const best = (stateOf: (facts: CaseFacts) => State): (typeof cases)[number] => cases.find(({ facts }) => stateOf(facts) === "yes") ?? cases.find(({ facts }) => stateOf(facts) === "not known") ?? cases[0]!;
  const hit = (part: number, type: DamageType): SkillPart["hits"][DamageType] => {
    const { facts, met } = best(({ hits }) => hits[part]![type]);
    return { state: facts.hits[part]![type], conditions: met };
  };
  return {
    ailments: record(AILMENTS, (ailment) => best(({ ailments }) => ailments[ailment].state).facts.ailments[ailment]),
    parts: skill.parts.map(({ id, entry }, n) => ({ id, types: entry.active_skill?.types ?? [], hits: record(DAMAGE_TYPES, (type) => hit(n, type)) })),
  };
}

/** The parts of a skill record. A support part of the record does not act by itself. */
export function skillInput(skill: Pick<SkillObject, "id" | "grantedSkills">, entries: RawSkillEntries): SkillInput {
  return { id: skill.id, parts: skill.grantedSkills.flatMap(({ id }) => (entries[id] === undefined || isSupportPart(id) ? [] : [{ id, entry: entries[id] }])) };
}
