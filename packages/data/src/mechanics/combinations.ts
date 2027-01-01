// The combinations of two skills (mechanics library, D-099, D-100). Only the four rules L1 to L4 give a link.
// Pure functions. The needs come from reviewed-lists.ts and the facts from ailments.ts (load.ts). The result never changes a score or an order.
// The page uses this file with the prepared data, so it reads only the types of the lists.
// An unknown fact gives "not known", never "no direct link".

import type { WeaponState } from "../rank/weapons.js";
import { CAUSED_BY, isMinionPart, type Ailment } from "./ailment-names.js";
import type { SkillFacts, SkillPart } from "./ailments.js";
import type { AilmentUse, EmpowerEntry, GloryAction, GloryEntry, NameEntry, TypeCondition } from "./reviewed-lists.js";

export type LinkRule = "L1" | "L2" | "L3" | "L4";

/** What one skill brings to a combination: its facts and its entries in the four lists. */
export interface CombinationSkill {
  id: string;
  name: string;
  facts: SkillFacts;
  names: readonly NameEntry[];
  uses: readonly AilmentUse[];
  empowers: readonly EmpowerEntry[];
  glory: readonly GloryEntry[];
}

/** Skill record ID to its part of a combination. */
export type CombinationSkills = ReadonlyMap<string, CombinationSkill>;

/** The combination facts of the game data. Without them no skill can have a link, so this stops. */
export function requireCombinationSkills(skills: CombinationSkills | undefined): CombinationSkills {
  if (skills === undefined) throw new Error("The game data has no combination facts. The tool cannot check which skills work well together without them.");
  return skills;
}

export interface Link {
  rule: LinkRule;
  /** The skill that names, uses, empowers or gets Glory. */
  owner: "main" | "other";
  /** What the owner does, from the reviewed entry. */
  reason: string;
  /** Why the skill that is not the owner meets this. null for L1. */
  fact: string | null;
  /** What must also be true. Empty: nothing that the tool knows. */
  conditions: string[];
}

export interface UnmetNeed {
  rule: LinkRule;
  /** What the other skill needs, from the reviewed entry. */
  reason: string;
  /** Why the main skill does not meet it. */
  fact: string;
}

/** All texts are for the player. */
export type Combination =
  /** The links are in the order L1 to L4. For one rule, the need of the other skill is first. */
  | { result: "works well"; links: Link[] }
  /** Each need of the other skill, with the reason why the main skill does not meet it. */
  | { result: "no direct link"; unmet: UnmetNeed[] }
  | { result: "not known" };

/** Can the skill be used with this weapon type? */
export type WeaponLookup = (skillId: string, weaponTypeId: string) => WeaponState;

type Check = { state: "met"; fact: string; conditions: readonly string[] } | { state: "unmet"; fact: string } | { state: "not known" };
const NOT_KNOWN: Check = { state: "not known" };

/** The words for each active skill type and weapon type that a list uses. */
export const TYPE_WORDS: Readonly<Record<string, string>> = {
  Attack: "an Attack",
  Spell: "a Spell",
  Melee: "a Melee skill",
  Slam: "a Slam",
  Strike: "a Strike",
  Projectile: "a Projectile skill",
  Hit: "a skill that hits",
  DamageOverTime: "a skill with damage over time",
  Bow: "a Bow skill",
  Spear: "a Spear skill",
  CrossbowSkill: "a Crossbow skill",
  CrossbowAmmoSkill: "Crossbow Ammunition",
  ShieldSkill: "a Shield skill",
  Barrageable: "a Repeatable skill",
  Unleashable: "a Repeatable skill",
  Cascadable: "a Cascadable skill",
  Herald: "a Herald",
  Channel: "a Channelling skill",
  Buff: "a Buff skill",
  Cooldown: "a skill with a Cooldown",
  Sustained: "a Sustained skill",
  Warstaff: "a Quarterstaff",
  "One Hand Sword": "a One Hand Sword",
  "Two Hand Sword": "a Two Hand Sword",
};
/** "Hit" is only shown when it is the one type. */
const words = (types: readonly string[], join: "and" | "or"): string => {
  const list = [...new Set((types.length > 1 ? types.filter((type) => type !== "Hit") : types).map((type) => TYPE_WORDS[type] ?? type))];
  return list.length < 2 ? list.join() : `${list.slice(0, -1).join(", ")} ${join} ${list.at(-1)}`;
};

const meetsTypes = ({ types }: SkillPart, { all = [], any, none = [] }: TypeCondition): boolean =>
  all.every((type) => types.includes(type)) && (any === undefined || any.some((type) => types.includes(type))) && !none.some((type) => types.includes(type));

/** A condition with these two types asks for a part that deals damage. */
const asksDamage = ({ any = [] }: TypeCondition): boolean => any.includes("Hit") && any.includes("DamageOverTime");
const meetsAllButDamage = (part: SkillPart, other: TypeCondition): boolean => asksDamage(other) && meetsTypes(part, { ...other, any: undefined });

/** Why no part of the skill meets the types. A type that no part has is the clearest reason. */
function typeProblem({ name, facts: { parts } }: CombinationSkill, other: TypeCondition): string {
  const { all = [], any = [], none = [] } = other;
  const has = (type: string): boolean => parts.some(({ types }) => types.includes(type));
  const absent = all.find((type) => !has(type));
  if (absent !== undefined) {
    const opposite = absent === "Attack" ? "Spell" : absent === "Spell" ? "Attack" : null;
    return opposite !== null && has(opposite) ? `${name} is ${words([opposite], "or")}, not ${words([absent], "or")}.` : `${name} is not ${words([absent], "or")}.`;
  }
  if (parts.some((part) => meetsAllButDamage(part, other))) return `${name} is ${words(all, "and")} that deals no damage itself.`;
  if (any.length > 0 && !asksDamage(other) && !any.some(has)) return `${name} is not ${words(any, "or")}.`;
  const excluded = none.filter(has);
  if (excluded.length > 0) return `${name} is ${words(excluded, "and")}.`;
  return `No part of ${name} is all of this at the same time: ${words([...all, ...any], "and")}.`;
}

function typeFact(skill: CombinationSkill, parts: readonly SkillPart[], other: TypeCondition): string {
  const { all = [], any = [] } = other;
  if (asksDamage(other)) return `${skill.name} is ${words(all, "and")} that deals damage.`;
  return `${skill.name} is ${words([...all, ...any.filter((type) => parts.some(({ types }) => types.includes(type)))], "and")}.`;
}

/** A hit or an ailment of a Minion is not in the data, so a skill with a Minion never gives "unmet" for them. */
const unmetByHit = ({ facts }: CombinationSkill, fact: string): Check => (facts.parts.some(({ types }) => isMinionPart(types)) ? NOT_KNOWN : { state: "unmet", fact });

/** Can the skill cause one of the ailments, with a part that has the types? */
function checkAilments(skill: CombinationSkill, ailments: readonly Ailment[], other: TypeCondition | null): Check {
  const partsOf = (ailment: Ailment): SkillPart[] => skill.facts.parts.filter(({ id }) => skill.facts.ailments[ailment].parts.includes(id));
  const caused = ailments.filter((ailment) => skill.facts.ailments[ailment].state === "yes");
  const met = caused.filter((ailment) => other === null || partsOf(ailment).some((part) => meetsTypes(part, other)));
  if (met.length > 0) {
    // One ailment is sufficient, so an ailment with no condition makes the others unnecessary.
    const free = met.filter((ailment) => skill.facts.ailments[ailment].conditions.length === 0);
    const shown = free.length > 0 ? free : met;
    return { state: "met", fact: `${skill.name} can cause ${words(shown, "and")}.`, conditions: shown.flatMap((ailment) => skill.facts.ailments[ailment].conditions) };
  }
  const unclearHit = (ailment: Ailment): boolean => skill.facts.parts.some((part) => CAUSED_BY[ailment] !== undefined && part.hits[CAUSED_BY[ailment]].state === "not known" && (other === null || meetsTypes(part, other)));
  if (ailments.some((ailment) => skill.facts.ailments[ailment].state === "not known" || unclearHit(ailment))) return NOT_KNOWN;
  if (caused.length === 0) return unmetByHit(skill, `${skill.name} cannot cause ${words(ailments, "or")} by itself.`);
  return unmetByHit(skill, skill.facts.parts.some((part) => meetsTypes(part, other!)) ? `The part of ${skill.name} that can cause ${words(caused, "or")} is not ${words([...(other!.all ?? []), ...(other!.any ?? [])], "and")}.` : typeProblem(skill, other!));
}

/** A part with one of these types starts by itself or stays active, so the player does not use it (keywords Trigger and Persistent). */
const NOT_USED = ["Triggered", "Persistent"];

function checkEmpower(skill: CombinationSkill, other: TypeCondition, weapon: WeaponLookup): Check {
  const matched = skill.facts.parts.filter((part) => meetsTypes(part, other));
  // A reviewed case with unknown damage can have damage that the types do not show.
  const unclearDamage = Object.values(skill.facts.ailments).some(({ state, basis }) => state === "not known" && basis === "reviewed");
  if (matched.length === 0 && unclearDamage && skill.facts.parts.some((part) => meetsAllButDamage(part, other))) return NOT_KNOWN;
  if (matched.length === 0) return { state: "unmet", fact: typeProblem(skill, other) };
  const used = matched.filter(({ types }) => !NOT_USED.some((type) => types.includes(type)));
  // Some texts say "Hits by your attacks" and not "use", so this is not a clear "no".
  if (used.length === 0) return NOT_KNOWN;
  if (other.weapons === undefined) return { state: "met", fact: typeFact(skill, used, other), conditions: [] };
  const answers = other.weapons.map((type) => weapon(skill.id, type));
  const usable = other.weapons.filter((_type, n) => answers[n] === "usable");
  if (usable.length > 0) return { state: "met", fact: `${typeFact(skill, used, other).slice(0, -1)}, and it can use ${words(usable, "or")}.`, conditions: [] };
  return answers.includes("unknown") ? NOT_KNOWN : { state: "unmet", fact: `${skill.name} cannot use ${words(other.weapons, "or")}.` };
}

function checkGlory(skill: CombinationSkill, action: GloryAction): Check {
  const { parts, ailments } = skill.facts;
  if (action.kind === "other") return NOT_KNOWN;
  if (action.kind === "ailment") return checkAilments(skill, action.ailments, null);
  if (action.kind === "hit") {
    const matched = parts.filter((part) => meetsTypes(part, action.types));
    const deals = matched.filter(({ hits }) => Object.values(hits).some(({ state }) => state === "yes"));
    if (deals.length > 0) return { state: "met", fact: typeFact(skill, deals, action.types), conditions: [] };
    return matched.length > 0 ? NOT_KNOWN : unmetByHit(skill, typeProblem(skill, action.types));
  }
  const hits = parts.flatMap((part) => action.damage.map((type) => ({ type, ...part.hits[type] }))).filter(({ state }) => state !== "no");
  const sure = hits.filter(({ state }) => state === "yes").sort((a, b) => a.conditions.length - b.conditions.length)[0];
  if (sure !== undefined) return { state: "met", fact: `${skill.name} can hit with ${sure.type} damage.`, conditions: sure.conditions };
  if (action.overTime && action.damage.includes("Chaos")) {
    // Poison is Chaos damage over time (keyword Poison). The facts do not show other damage over time.
    if (ailments.Poison.state === "yes") return { state: "met", fact: `${skill.name} can cause Poison, which is Chaos damage over time.`, conditions: ailments.Poison.conditions };
    if (ailments.Poison.state === "not known") return NOT_KNOWN;
  }
  if (hits.length > 0 || (action.overTime && parts.some(({ types }) => action.damage.some((type) => types.includes(type))))) return NOT_KNOWN;
  return unmetByHit(skill, `${skill.name} does not deal ${action.damage.join(", ").replace(/, ([^,]*)$/, " or $1")} damage by itself.`);
}

interface Need {
  rule: LinkRule;
  reason: string;
  condition: string | null;
  check: Check;
}

/** The needs of the owner in L2 to L4, each with the answer for the skill that must meet it. */
function needsOf(owner: CombinationSkill, by: CombinationSkill, weapon: WeaponLookup): Need[] {
  const unlessOther = (otherWays: string | null, check: Check): Check => (check.state === "unmet" && otherWays !== null ? NOT_KNOWN : check);
  const uses = owner.uses.filter(({ decision }) => decision !== "no");
  // The L2 entry of the same skill can have this need already. The player sees it one time.
  const inUses = (action: GloryAction | null): boolean => action?.kind === "ailment" && uses.some(({ ailments, other }) => other === null && action.ailments.every((ailment) => ailments.includes(ailment)));
  return [
    ...uses.map((entry): Need => ({ rule: "L2", reason: entry.reason, condition: entry.condition, check: entry.decision === "uses" ? unlessOther(entry.otherWays, checkAilments(by, entry.ailments, entry.other)) : NOT_KNOWN })),
    ...owner.empowers.filter(({ decision }) => decision !== "no").map((entry): Need => ({ rule: "L3", reason: entry.reason, condition: entry.condition, check: entry.decision === "empowers" && entry.other !== null ? unlessOther(entry.otherWays, checkEmpower(by, entry.other, weapon)) : NOT_KNOWN })),
    ...owner.glory.filter(({ decision, action }) => decision !== "no" && !inUses(action)).map((entry): Need => ({ rule: "L4", reason: entry.reason, condition: null, check: entry.action === null ? NOT_KNOWN : checkGlory(by, entry.action) })),
  ];
}

export function combinationOf(main: CombinationSkill, other: CombinationSkill, weapon: WeaponLookup): Combination {
  const needs = needsOf(other, main, weapon);
  const linksOf = (owner: Link["owner"], skill: CombinationSkill, by: CombinationSkill, ownNeeds: readonly Need[]): Link[] => [
    ...skill.names.filter(({ decision, target }) => decision === "names" && target === by.name).map(({ reason }): Link => ({ rule: "L1", owner, reason, fact: null, conditions: [] })),
    ...ownNeeds.flatMap(({ rule, reason, condition, check }): Link[] => (check.state === "met" ? [{ rule, owner, reason, fact: check.fact, conditions: [...new Set([...(condition === null ? [] : [condition]), ...check.conditions])] }] : [])),
  ];
  const links = [...linksOf("other", other, main, needs), ...linksOf("main", main, other, needsOf(main, other, weapon))].sort((a, b) => (a.rule < b.rule ? -1 : a.rule > b.rule ? 1 : 0));
  if (links.length > 0) return { result: "works well", links };
  const unmet = needs.flatMap(({ rule, reason, check }): UnmetNeed[] => (check.state === "unmet" ? [{ rule, reason, fact: check.fact }] : []));
  return needs.length > 0 && unmet.length === needs.length ? { result: "no direct link", unmet } : { result: "not known" };
}
