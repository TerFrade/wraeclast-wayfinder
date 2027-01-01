// Which lines of the passive tree work for one build, and why (phase 4.2B, decisions 7 to 12 and 20).
// It is pure: the input is the content of tree-effects.json, the visible nodes, one weapon set with the skills that use it, and the locked nodes.
//
// The answer of one effect is the lower of two results: the needs (does a skill of the build have the facts?) and the states (does the build get the condition?).
//   works 4 > sometimes 3 > possible 2 > unknown 1 > no 0
//   A or B: the higher result. A and B: "no" wins, then "unknown", then the lower result.
// A state gets its result from its ways (states.ts) and from the nodes that give it. A way in the build counts now. Each other way gives "possible" at most.
// A skill outside the build is a way for a state, but not for a fact that the skill itself must have (decision 21).
// States can need each other. Each step of a search gets the set of the states that are open, also from a need to the ways outside the build. An open state gives "no" for this way.
// The set grows with each state and the table has an end, so the search always ends.
// A locked node can also take a fact, a state or a subject away, or make it "not known" (decision 22). This does not change the answer for its own line.
// A locked node can also change the subject of a line ("instead"), or add a condition to lines ("limit").
// If a locked node converts a full value ("full"), a base value of it is about the new value, and a percentage of it does nothing.
// A line that gains extra damage reads the damage after the conversion of the locked nodes, and before their loss of damage and their other gains (keywords Conversion and Gain).
// If a different locked node gives the subject a second use, a removal is only "not known". The rules have no node and no text: reviewed-nodes.ts and reviewed-texts.ts have the decisions.
// All needs of an effect must be true for one part of a skill. A part that creates or commands Minions has damage of its own only with the type Hit and a number for its damage.

import { ailmentFacts, ALSO_CAUSES, DAMAGE_TYPES, isMinionPart, type Ailment, type DamageType, type SkillChange, type SkillFacts, type SkillInput } from "../mechanics/ailments.js";
import { canSupport, type CanSupportCheck, type TypedSkill } from "../mechanics/supports.js";
import { checkEquipmentPair, isOffHandItem, weaponName } from "../rank/weapon-pairs.js";
import { factSentence, factsWords, factWords, orList, subjectTopic, subjectWords, topicOf, type Limit, type Need, type Removes, type StateNeed, type SubjectId, type Subjects, type TreeEffect } from "./effects.js";
import type { EffectsData, EffectSkill } from "./load-effects.js";
import { shownName, suggestOffHand, type OffHandSuggestion, type WeaponSet } from "./off-hand.js";
import type { LineReading } from "./read-effects.js";
import type { TreeDataNode } from "./schema.js";
import { effectNames, nameKey } from "./words.js";
import { CASTER_WEAPONS, MARTIAL_WEAPONS, SHIELDS, STATES, type Defence, type HandRule, type Helps, type State, type Way, type WayNeeds } from "./states.js";

export type AnswerId = "works" | "works sometimes" | "possible" | "does not work" | "not known";
export type Subject = "main skill" | "additional skill" | "main defence" | "second defence" | "preference" | "general";

/** The build for one weapon set (decision 20). */
export interface TreeBuild {
  set: WeaponSet;
  /** Skill record IDs. The skills use this weapon set. null: no main skill is selected. */
  mainSkill: string | null;
  otherSkills: readonly string[];
  /** null: "Let the engine decide" or "None". */
  mainDefence: Defence | null;
  secondDefence: Defence | null;
  /** The names in "Preferences". */
  preferences: readonly string[];
  /**
   * The skills outside the build that can be a way (decision 21), with the recommended skill first. The caller gives the order, and leaves out each skill
   * with a "Never use" mechanic and each skill that the character cannot have. Skills of the build have no effect here.
   */
  candidates?: readonly string[];
  /** Skill record ID to the preference that the skill fits. The caller finds it with the order. */
  skillPreferences?: Readonly<Record<string, string>>;
}

/** The kinds in the order of decision 21. A unique item is last, because it is a random drop. */
export type WayKind = "tree" | "support" | "skill" | "equipment" | "choice" | "unique";
const KIND_ORDER: Readonly<Record<WayKind, number>> = { tree: 0, support: 1, skill: 2, equipment: 3, choice: 3, unique: 4 };

/** A way that is not in the build now. */
export interface FoundWay {
  kind: WayKind;
  text: string;
  name?: string;
  /** The place of a tree node. */
  node?: number;
  /** The record ID of a skill outside the build. */
  skill?: string;
  /** The skill cannot use this weapon set. */
  otherWeapons?: true;
  /** The preference that the skill fits. */
  preference?: string;
  /** This way alone is not sufficient. It also needs these states, and the build does not have them yet. */
  also?: readonly string[];
  /** The way is a skill of the build. It needs only the states in "also". */
  inBuild?: true;
}

/** The ways for one need. One of them is sufficient for this need. */
export interface WayGroup {
  need: string;
  /** All ways, sorted. The page shows the first five. */
  ways: readonly FoundWay[];
  /** Only these parts of the line need it. Not given: the full line needs it. */
  onlyFor?: readonly string[];
}

export interface LineAnswer {
  text: string;
  /** null: the line is about skills, and the build has no main skill. */
  answer: AnswerId | null;
  reason: string;
  subjects: readonly Subject[];
  /** The ways for an answer "possible". The line needs one way of each group (decision 23). */
  groups: readonly WayGroup[];
  helps?: Helps;
  /** The line makes the build worse, or a part of it does. */
  warning?: string;
  /** What the menu "Show" reads (words.ts): the names of the effects, and the skill record IDs that the line helps. Not given: the line does not work, or it only makes the build worse. */
  about?: { names: readonly string[]; skills: Readonly<Record<string, AnswerId>> };
}

export interface NodeAnswer {
  id: number;
  name: string;
  answer: AnswerId | null;
  lines: readonly LineAnswer[];
  options: readonly { id: number; name: string; answer: AnswerId | null; lines: readonly LineAnswer[] }[];
}

type MatchNode = Pick<TreeDataNode, "id" | "name" | "stats" | "options">;

export interface TreeMatch {
  suggestion: OffHandSuggestion | null;
  /** The weapon set with the suggested off-hand. */
  set: WeaponSet;
  line: (text: string) => LineAnswer;
  node: (node: MatchNode) => NodeAnswer;
  /** The answer for one state, for example for a preference with its name. */
  state: (id: string) => { answer: AnswerId | null; reason: string; ways: readonly FoundWay[] };
  /** The ways outside the build for what the build already has (decision 31). They change no answer. Each call calculates them, so a page asks only when it shows them. */
  moreWays: {
    /** Only a line that works sometimes has them: one group for each condition. */
    line: (text: string) => readonly WayGroup[];
    /** A state that the build does not have gives none. "state" has its ways. */
    state: (id: string) => readonly FoundWay[];
  };
}

type Level = 0 | 1 | 2 | 3 | 4;
const ANSWERS: readonly AnswerId[] = ["does not work", "not known", "possible", "works sometimes", "works"];
const [NO, UNKNOWN, POSSIBLE, SOMETIMES, WORKS] = [0, 1, 2, 3, 4] as const;

interface Result {
  level: Level;
  /** Why, as full sentences. */
  why: readonly string[];
  /** The sentence of the way that says when a line with the state counts. Not given: that of the state. */
  counts?: string;
  groups: readonly WayGroup[];
  helps?: Helps;
  /** The level is "unknown" only because the build has no main skill. */
  needsSkill?: true;
  /** The level is "no" or "unknown" because of these locked nodes. */
  lock?: readonly string[];
  /** Only a support, an item or a node outside the build can perhaps give the state. The build does not have the state now. */
  outside?: boolean;
  /** The level is "no" because the skill does not have a fact. Only the reason of a line with more than one effect reads it. */
  failed?: FailedNeed;
}
/** The first need that fails, its place in the needs of the effect, how many needs fail, and each need that fails with its reason. */
interface FailedNeed {
  one: BuildSkill;
  needs: readonly Need[];
  first: number;
  count: number;
  all: readonly { need: string; why: readonly string[] }[];
}
const result = (level: Level, why: string | readonly string[] = [], more: Partial<Omit<Result, "level" | "why">> = {}): Result => ({ level, why: typeof why === "string" ? [why] : why, groups: [], ...more });
const possible = (need: string, way: FoundWay, why: string | readonly string[] = []): Result => result(POSSIBLE, why, { groups: [{ need, ways: [way] }] });
const NO_SKILL = "Select a main skill to get this answer.";
const unique = <T>(list: readonly T[]): T[] => [...new Set(list)];

/** A way that needs one more state comes after the ways that need nothing more, and before the unique items. */
const needsMore = ({ kind, also }: FoundWay): number => (kind === "unique" ? 2 : also === undefined ? 0 : 1);
/** Sorts the ways by kind, after the skills of the build. The skills that can use the weapon set come first, and their other order is that of the caller. Two skills with one name are one way. */
function sortWays(ways: readonly FoundWay[]): FoundWay[] {
  const sorted = ways.map((way, place) => ({ way, place })).sort((a, b) => Number(b.way.inBuild ?? false) - Number(a.way.inBuild ?? false) || needsMore(a.way) - needsMore(b.way) || KIND_ORDER[a.way.kind] - KIND_ORDER[b.way.kind] || Number(a.way.otherWeapons ?? false) - Number(b.way.otherWeapons ?? false) || a.place - b.place);
  const found = new Map<string, FoundWay>();
  for (const { way } of sorted) {
    const id = `${way.kind}|${way.kind === "skill" ? way.name : (way.node ?? way.text)}`;
    const known = found.get(id);
    if (known === undefined || (known.also !== undefined && known.inBuild === undefined && way.also === undefined)) found.set(id, way);
  }
  return [...found.values()];
}
/** Puts groups with the same need together. */
function mergeGroups(groups: readonly WayGroup[]): WayGroup[] {
  const found = new Map<string, WayGroup>();
  for (const group of groups) {
    const known = found.get(group.need);
    found.set(group.need, known === undefined || known.ways === group.ways ? group : { ...known, ways: sortWays([...known.ways, ...group.ways]) });
  }
  return [...found.values()];
}
/** The ways of a result as ways for one need. With more than one group, each way names the other needs. */
const flat = ({ groups }: Result): readonly FoundWay[] => (groups.length === 1 ? groups[0]!.ways : groups.flatMap(({ need, ways }) => ways.map((way) => ({ ...way, also: unique([...(way.also ?? []), ...groups.map((other) => other.need).filter((other) => other !== need)]) }))));

const lower = (results: readonly Level[]): Level => (results.includes(NO) ? NO : results.includes(UNKNOWN) ? UNKNOWN : (Math.min(WORKS, ...results) as Level));
/** A and B. The reasons are those of the results that decide the level, and for a level above "no" also the other conditions. */
function both(results: readonly Result[]): Result {
  const level = lower(results.map((one) => one.level));
  if (level <= UNKNOWN) return { ...results.find((one) => one.level === level)!, helps: undefined, groups: [] };
  const helps = unique(results.flatMap((one) => one.helps ?? []));
  return result(level, unique(results.flatMap(({ why }) => why)), {
    groups: level === POSSIBLE ? mergeGroups(results.flatMap(({ groups }) => groups)) : [],
    // A kill of a Rare or Unique enemy does not help against many enemies, and it does not help before the boss dies.
    ...(helps.length === 1 ? { helps: helps[0]! } : {}),
  });
}
/** The result with the highest level. For "no" and "unknown" a reason with a locked node or the missing main skill comes first. */
const highest = (results: readonly Result[]): Result => {
  const level = Math.max(NO, ...results.map((one) => one.level)) as Level;
  const top = results.filter((one) => one.level === level);
  return (level <= UNKNOWN ? top.find((one) => one.lock || one.needsSkill) : undefined) ?? top[0] ?? result(NO);
};
/** One state from its ways: A or B. If only ways outside the build are left, the result has all of them. */
function best(results: readonly Result[], need: string, none: string): Result {
  const top = highest(results);
  if (top.level === NO) return { ...top, why: top.why.length > 0 ? top.why : [none] };
  if (top.level === UNKNOWN) return { ...top, outside: results.every(({ level, outside }) => level !== UNKNOWN || outside === true) };
  if (top.level !== POSSIBLE) {
    // The sentence of the state can say "only". A second way in the build with its own sentence would make this wrong.
    const own = results.find(({ level, counts }) => level >= SOMETIMES && counts !== undefined);
    return own === undefined ? top : { ...top, why: own.why, counts: own.counts! };
  }
  const all = results.filter(({ level }) => level === POSSIBLE);
  return { ...top, why: unique(all.flatMap(({ why }) => why)), groups: [{ need, ways: sortWays(all.flatMap(flat)) }] };
}
/** One effect for more than one skill. The result has the ways of each skill that needs no more than the best one. */
function bestSkill(results: readonly Result[]): Result {
  const top = highest(results);
  if (top.level !== POSSIBLE) return top;
  const all = results.filter(({ level }) => level === POSSIBLE);
  const least = all.reduce((a, b) => (b.groups.length < a.groups.length ? b : a));
  const same = all.filter(({ groups }) => groups.length === least.groups.length && groups.every(({ need }) => least.groups.some((group) => group.need === need)));
  return { ...least, why: unique(same.flatMap(({ why }) => why)), groups: mergeGroups(same.flatMap(({ groups }) => groups)) };
}

// ---- The facts of the skills ----

const SOME = "sometimes";
const MAYBE = "possible";
const AILMENT_STATES: Readonly<Partial<Record<Ailment, { state: string; damage: readonly DamageType[] }>>> = {
  Poison: { state: "enemy:Poisoned", damage: ["Physical", "Chaos"] },
  Bleeding: { state: "enemy:Bleeding", damage: ["Physical"] },
};
const DAMAGING: readonly Ailment[] = ["Ignite", "Poison", "Bleeding"];

export function skillInputOf(skill: EffectSkill): SkillInput {
  return {
    id: skill.id,
    parts: skill.parts.map(({ id, types, sets }) => ({
      id,
      entry: {
        active_skill: { types: [...types] },
        stat_sets: sets.map(({ stats, multiplier }) => ({ static: { stats: Object.entries(stats).map(([stat, value]) => ({ id: stat, value })) }, ...(multiplier ? { per_level: { 1: { damage_multiplier: 1 } } } : {}) })),
      },
    })),
  };
}
/** The facts of a skill without the locks. They depend only on the data, so each skill needs one calculation. */
const FACTS = new WeakMap<EffectSkill, SkillFacts>();
function factsOf(skill: EffectSkill): SkillFacts {
  const facts = FACTS.get(skill) ?? ailmentFacts(skillInputOf(skill));
  FACTS.set(skill, facts);
  return facts;
}
const typedSkillOf = ({ id, name, parts }: EffectSkill): TypedSkill => ({ id, name, parts: parts.map((part) => ({ id: part.id, types: part.types, minionTypes: part.minionTypes ?? [] })) });
/** Can the support alone support the skill with these weapons? It depends only on the data and the weapons, so each pair needs one calculation. */
const SUPPORTED = new WeakMap<EffectsData["supports"][string], WeakMap<EffectSkill, Map<string, CanSupportCheck["state"]>>>();
function supportState(support: EffectsData["supports"][string], skill: EffectSkill, hands: readonly string[]): CanSupportCheck["state"] {
  const bySkill = SUPPORTED.get(support) ?? new WeakMap<EffectSkill, Map<string, CanSupportCheck["state"]>>();
  SUPPORTED.set(support, bySkill);
  const byHands = bySkill.get(skill) ?? new Map<string, CanSupportCheck["state"]>();
  bySkill.set(skill, byHands);
  const key = hands.join("|");
  const known = byHands.get(key);
  if (known !== undefined) return known;
  const { origin: _origin, ...rest } = support;
  const { state } = canSupport(typedSkillOf(skill), [{ ...rest, stats: new Map() }], hands);
  byHands.set(key, state);
  return state;
}
/** Can the result of the state be different for two skills of one build? Only the state of the skill itself, the hands and some named skills look at the skill of the line. */
const ABOUT_SKILL = new Map<string, boolean>();
function isAboutSkill(id: string): boolean {
  const known = ABOUT_SKILL.get(id);
  if (known !== undefined) return known;
  const seen = new Set<string>();
  const reads = (one: string): boolean => {
    if (seen.has(one)) return false;
    seen.add(one);
    const { own, ways } = STATES[one]!;
    const others = (needs: readonly StateNeed[] = []): boolean => needs.some(({ any }) => any.some(reads));
    return own === true || ways.some((way) => way.kind === "hands" || (way.kind === "state" && reads(way.id)) || (way.kind === "named skill" && (way.user !== undefined || way.itself === true)) || ("and" in way && others(way.and)) || ("states" in way && others(way.states)));
  };
  const found = reads(id);
  ABOUT_SKILL.set(id, found);
  return found;
}

interface BuildSkill {
  skill: EffectSkill;
  subject: "main skill" | "additional skill";
  facts: SkillFacts;
  /** The skill after the locked conversions, and before the damage that the locked nodes gain and lose. A line that gains extra damage reads it. */
  converted?: BuildSkill;
}

const levelOf = ({ state, conditions }: { state: "yes" | "no" | "not known"; conditions: readonly string[] }): Level =>
  state === "no" ? NO : state === "not known" ? UNKNOWN : conditions.length === 0 ? WORKS : conditions.includes(MAYBE) ? POSSIBLE : SOMETIMES;

/** The facts that the locked nodes take away, and those that the build perhaps does not have. */
type Lost = Readonly<Record<"no" | "unsure", ReadonlySet<string>>>;
const NOTHING_LOST: Lost = { no: new Set(), unsure: new Set() };

/** One part of a skill, for the functions below. "forState": an ailment that only a Minion can cause also counts for a state of an enemy. */
interface PartFacts {
  facts: SkillFacts;
  part: SkillFacts["parts"][number];
  minion: boolean;
  /** The hits of the part are its own damage. A part that creates or commands Minions has them only with the type Hit and a number for its damage. */
  ownHits: boolean;
  /** A locked node changes the damage types of the skill. */
  changed: boolean;
  forState: boolean;
  lost: Lost;
  /** The reviewed facts of the part (reviewed-facts.ts). */
  reviewed?: Readonly<Record<string, boolean>> | undefined;
}
/** Does the part have a type of the game data, or a reviewed fact? A reviewed decision wins over the types. */
const typeLevel = ({ part: { types }, reviewed }: Pick<PartFacts, "part" | "reviewed">, type: string): Level => {
  const decision = reviewed?.[type];
  return decision === undefined ? (types.includes(type) ? WORKS : NO) : decision ? WORKS : UNKNOWN;
};
const highestLevel = (levels: readonly Level[]): Level => Math.max(NO, ...levels) as Level;
function causesLevel({ facts, part, minion, ownHits, forState, lost }: PartFacts, ailment: Ailment): Level {
  if (lost.no.has(`causes:${ailment}`)) return NO;
  const found = facts.ailments[ailment];
  const level = found.basis === "minion" ? (forState && minion ? UNKNOWN : NO) : (found.state === "yes" && !found.parts.includes(part.id)) || (!ownHits && !forState) ? NO : levelOf(found);
  return lost.unsure.has(`causes:${ailment}`) ? (Math.min(UNKNOWN, level) as Level) : level;
}
/** Damage over time. With "unsure[DamageOverTime]" its type is also not known. A reviewed fact "over time:Cold" gives its type. */
function overTimeLevel(at: PartFacts, type?: DamageType): Level {
  const level = !at.ownHits || at.lost.no.has("DamageOverTime") ? NO : typeLevel(at, "DamageOverTime");
  if (level === NO) return NO;
  return at.lost.unsure.has("DamageOverTime") ? UNKNOWN : type === undefined || at.part.types.includes(type) || at.reviewed?.[`over time:${type}`] === true ? level : NO;
}
const hitLevel = ({ part, ownHits }: PartFacts, type: DamageType): Level => (ownHits ? levelOf(part.hits[type]) : NO);
const hitLevels = (at: PartFacts): Level[] => DAMAGE_TYPES.map((type) => hitLevel(at, type));
/**
 * The damage that only the game text gives, because the data has no number for it: the reviewed facts "damage" and "deals:Physical".
 * If the text names no type, each type is "not known". The change of a locked node reads the numbers, so its result is also "not known".
 */
function textLevel({ reviewed, changed }: PartFacts, type?: DamageType): Level {
  const decision = (fact: string): Level | undefined => (reviewed?.[fact] === undefined ? undefined : reviewed[fact] ? WORKS : UNKNOWN);
  const damage = decision("damage");
  if (damage === undefined) return NO;
  if (changed) return UNKNOWN;
  return type === undefined ? damage : (decision(`deals:${type}`) ?? (DAMAGE_TYPES.some((other) => decision(`deals:${other}`) !== undefined) ? NO : UNKNOWN));
}
/** The damage of the text as a hit. The type Hit decides if it is one. */
const textHitLevel = (at: PartFacts, type?: DamageType): Level => lower([typeLevel(at, "Hit"), textLevel(at, type)]);
/** No text settles if such a hit can be a Critical Hit or gain extra damage. */
const unsure = (level: Level): Level => Math.min(UNKNOWN, level) as Level;
const INCREASES_USED = "applies:increases to Attack Speed";
/** The facts that are not a type of the skill and have no value after ":". */
const COMBINED_FACTS: Readonly<Record<string, (at: PartFacts) => Level>> = {
  "damage": (at) => highestLevel([...hitLevels(at), overTimeLevel(at), textLevel(at)]),
  "can crit": (at) => highestLevel([...hitLevels(at), unsure(textHitLevel(at))]),
  "ailment": (at) => highestLevel((Object.keys(at.facts.ailments) as Ailment[]).map((ailment) => causesLevel(at, ailment))),
  "damaging ailment": (at) => highestLevel(DAMAGING.map((ailment) => causesLevel(at, ailment))),
  // No other part of the skill has a duration.
  "one duration": ({ facts, part: { types } }) => (types.includes("Duration") && facts.parts.filter((other) => other.types.includes("Duration")).length === 1 ? WORKS : NO),
  "weapon attack": (at) => {
    const without = typeLevel(at, "NonWeaponAttack");
    return typeLevel(at, "Attack") === NO || without === WORKS ? NO : without === UNKNOWN ? UNKNOWN : WORKS;
  },
  // The speed stays the same, but the text gives the increases to Attack Speed a different use. It does not say this about Skill Speed.
  "fixed speed": (at) => (typeLevel(at, INCREASES_USED) === WORKS ? unsure(typeLevel(at, "fixed speed")) : typeLevel(at, "fixed speed")),
  // The texts about movement speed name only Attack Speed, so they do not settle the lines about Skill Speed.
  "movement speed for Skill Speed": (at) => unsure(typeLevel(at, "movement speed")),
  // Only the text of a skill says that its damage is unscalable. No text says if a conversion changes it.
  "unscalable conversion": (at) => unsure(typeLevel(at, "unscalable damage")),
  "fixed Attack Speed": (at) => (typeLevel(at, INCREASES_USED) === WORKS ? NO : typeLevel(at, "fixed speed")),
};

/** How sure it is that one part of a skill has a fact. */
function factLevel({ skill, facts }: Pick<BuildSkill, "skill" | "facts">, place: number, fact: string, forState: boolean, lost: Lost): Level {
  if (lost.no.has(fact)) return NO;
  const part = facts.parts[place]!;
  const minion = isMinionPart(part.types);
  const ownHits = !minion || (part.types.includes("Hit") && DAMAGE_TYPES.some((type) => part.hits[type].state === "yes"));
  const combined = COMBINED_FACTS[fact];
  const reviewed = skill.parts[place]?.reviewed;
  if (combined === undefined && !fact.includes(":")) {
    const level = fact === "Hit" && !ownHits ? NO : typeLevel({ part, reviewed }, fact);
    return lost.unsure.has(fact) ? (Math.min(UNKNOWN, level) as Level) : level;
  }
  const at: PartFacts = { facts, part, minion, ownHits, changed: facts !== factsOf(skill), forState, lost, reviewed };
  if (combined !== undefined) return combined(at);
  const [kind, value] = fact.split(":") as [string, string];
  const type = value as DamageType;
  if (kind === "deals") return highestLevel([hitLevel(at, type), overTimeLevel(at, type), textLevel(at, type)]);
  if (kind === "hit deals") return highestLevel([hitLevel(at, type), textHitLevel(at, type)]);
  if (kind === "hits with") return highestLevel(value === "any" ? [...hitLevels(at), unsure(textHitLevel(at))] : [hitLevel(at, type), unsure(textHitLevel(at, type))]);
  if (kind === "causes") return causesLevel(at, value as Ailment);
  if (kind === "applies") return typeLevel({ part, reviewed }, fact);
  if (kind === "requires") return skill.attributes.includes(value) ? WORKS : NO;
  if (kind === "can use") return skill.notWith.includes(value) ? NO : WORKS;
  // "default": the ailment comes only from the damage type that causes it by default.
  if (kind === "default") return facts.ailments[value as Ailment].basis === "damage" && !skill.parts[place]!.sets.some(({ stats }) => Object.keys(stats).some((stat) => ALSO_CAUSES[stat]?.ailment === value)) ? causesLevel(at, value as Ailment) : NO;
  return NO;
}

/** Does the effect gain extra damage? */
const isGain = ({ changes }: TreeEffect): boolean => changes?.some(({ kind }) => kind === "gain as extra") === true;
/** The facts that say that a change has no use for a skill, although the skill has what the line is about. They give the most precise reason. */
const LIMIT_FACTS: readonly string[] = ["unscalable damage", "fixed speed", "fixed Attack Speed", "movement speed", "ProjectilesNumberModifiersNotApplied"];
/** A need for damage, such as [damage] or [deals:Physical/deals:Fire]. */
const isDamage = ({ any, not }: Need): boolean => not !== true && any.every((fact) => fact === "damage" || fact.startsWith("deals:"));
const isLimit = ({ any, not }: Need): boolean => not === true && any.every((fact) => LIMIT_FACTS.includes(fact));
/** The facts of a skill that stop a line about its damage or its speed (reviewed-facts.ts). The topic of the line decides which ones, so no text of the tree has them. */
const SPEED_TOPICS: readonly string[] = ["attack-speed", "cast-speed", "skill-speed"];
function stopsOf({ topic, needs, changes }: TreeEffect): { first: readonly Need[]; last: readonly Need[] } {
  const has = (reads: (fact: string) => boolean): boolean => needs.some(({ any, not }) => !not && any.some(reads));
  const stop = (fact: string): Need => ({ any: [fact], not: true });
  return {
    // A line with this topic that needs no damage, such as "Fragments have a chance to Detonate a second time", does not change the amount of the damage.
    first: (topic === "damage" || topic === "damage-over-time") && has((fact) => fact === "damage" || fact === "DamageOverTime" || fact.startsWith("deals:")) ? [stop("unscalable damage")] : [],
    last: SPEED_TOPICS.includes(topic) ? [stop(has((fact) => fact === INCREASES_USED) ? "fixed Attack Speed" : "fixed speed"), stop(topic === "skill-speed" ? "movement speed for Skill Speed" : "movement speed")] : changes?.some(({ kind }) => kind === "convert") ? [stop("unscalable conversion")] : [],
  };
}
/** All needs of an effect: those of its text, and the facts that stop a line about its topic. They depend only on the effect, so each effect needs one calculation. */
const NEEDS = new WeakMap<TreeEffect, readonly Need[]>();
const needsOf = (effect: TreeEffect): readonly Need[] => {
  const known = NEEDS.get(effect);
  if (known !== undefined) return known;
  const { first, last } = stopsOf(effect);
  const needs = [...first, ...textNeedsOf(effect), ...last];
  NEEDS.set(effect, needs);
  return needs;
};
/**
 * The needs of the text of an effect. A hit must have the damage that the line reads, and not only the damage over time of the same part:
 * for a gain line, because damage over time cannot benefit from damage Gain (keyword Gain), and for a line about Hits.
 */
const textNeedsOf = (effect: TreeEffect): readonly Need[] => {
  const ofHit = (kind: string, any: readonly string[]): string[] => any.map((fact) => (fact === "damage" ? `${kind}:any` : fact.replace("deals:", `${kind}:`)));
  if (isGain(effect)) return [...effect.needs, ...effect.needs.filter(({ any, not }) => !not && any.every((fact) => fact === "damage" || fact.startsWith("deals:"))).map(({ any }) => ({ any: ofHit("hits with", any) }))];
  if (!effect.needs.some(({ any, not }) => !not && any.join() === "Hit")) return effect.needs;
  return effect.needs.map((need) => (!need.not && need.any.every((fact) => fact.startsWith("deals:")) ? { any: ofHit("hit deals", need.any) } : need));
};

// ---- The match ----

/** The condition that a locked change of the damage types has. */
const LOCK_CONDITION: readonly WayGroup[] = [{ need: "the condition of a locked node", ways: [{ kind: "tree", text: "Get the condition of the locked node that changes the damage" }] }];
const handsOnly = (id: string): boolean => STATES[id]!.ways.every(({ kind }) => kind === "hands");
const sentence = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}${text.endsWith(".") ? "" : "."}`;
const itemName = (id: string): string => weaponName(id).replace(/([a-z])([A-Z])/g, "$1 $2");
const WEAPONS: readonly string[] = [...MARTIAL_WEAPONS, ...CASTER_WEAPONS];
const PAIR_LEVEL = { allowed: POSSIBLE, warning: UNKNOWN, conflict: NO } as const;
const pairOf = (main: string, offHand: string): Level => PAIR_LEVEL[checkEquipmentPair(main, offHand).state];
const isWeapon = (id: string): boolean => WEAPONS.includes(id);

export function matchTree(data: EffectsData, nodes: Iterable<MatchNode>, build: TreeBuild, locks: ReadonlySet<number> = new Set()): TreeMatch {
  const skillOf = (id: string): EffectSkill => {
    const skill = data.skills[id];
    if (skill === undefined) throw new Error(`The data of the tree has no skill with the ID "${id}".`);
    return skill;
  };
  const chosen = [...(build.mainSkill === null ? [] : [{ skill: skillOf(build.mainSkill), subject: "main skill" as const }]), ...build.otherSkills.map((id) => ({ skill: skillOf(id), subject: "additional skill" as const }))];
  const main = build.mainSkill === null ? null : chosen[0]!.skill;
  const defences = [build.mainDefence, build.secondDefence];
  const suggestion = suggestOffHand(build.set, main, defences);
  const set: WeaponSet = { main: build.set.main, offHand: build.set.offHand ?? suggestion?.offHand ?? null };
  const hands = [set.main, set.offHand].filter((id) => id !== null);
  const reading = (text: string): LineReading => data.texts[text] ?? { source: "not read", effects: [], unknown: "The project did not read this text." };

  const visible = [...nodes].flatMap((node) => [{ id: node.id, name: node.name, stats: node.stats, locked: locks.has(node.id) }, ...(node.options ?? []).map((option) => ({ id: node.id, name: option.name, stats: option.stats, locked: locks.has(option.id) }))]);
  const givers = new Map<string, { node: number; name: string; locked: boolean; effect: TreeEffect }[]>();
  for (const { id, name, stats, locked } of visible) {
    for (const effect of stats.flatMap((text) => reading(text).effects)) {
      for (const state of effect.gives ?? []) givers.set(state, [...(givers.get(state) ?? []), { node: id, name, locked, effect }]);
    }
  }

  const withFacts = <T extends { skill: EffectSkill }>(one: T): T & { facts: SkillFacts } => ({ ...one, facts: factsOf(one.skill) });
  let skills: BuildSkill[] = chosen.map(withFacts);
  const hasSkill = chosen.length > 0;
  /** The skills outside the build, in the order of the caller. */
  let outside: BuildSkill[] = unique(build.candidates ?? []).filter((id) => chosen.every(({ skill }) => skill.id !== id)).map((id) => withFacts({ skill: skillOf(id), subject: "additional skill" as const }));
  /** The place of each skill outside the build in the order of the caller. */
  const places = new Map<string, number>();
  for (const { skill } of outside) if (!places.has(skill.name)) places.set(skill.name, places.size);
  const ordered = new Map<string, readonly Way[]>();
  /** The ways of the table. The skills that it names and that are outside the build change places with each other, so that they come in the order of the caller. */
  const waysInOrder = (id: string): readonly Way[] => {
    const known = ordered.get(id);
    if (known !== undefined) return known;
    const { ways } = STATES[id]!;
    const placeOf = (way: Way): number | undefined => (way.kind === "named skill" ? places.get(way.name) : undefined);
    const named = ways.filter((way) => placeOf(way) !== undefined).sort((a, b) => placeOf(a)! - placeOf(b)!);
    let next = 0;
    const found = ways.map((way) => (placeOf(way) === undefined ? way : named[next++]!));
    ordered.set(id, found);
    return found;
  };
  interface Saved {
    /** With the states that the search read. The result is the same for each search that has none of them open. */
    states: Map<string, { found: Result; read: ReadonlySet<string> }>;
    /** The levels of "gives". */
    gives: Map<BuildSkill, Map<readonly Need[], Level>>;
    /** The skills outside the build for one entry of the table. */
    skills: Map<Way, FoundWay[]>;
  }
  const emptySaved = (): Saved => ({ states: new Map(), gives: new Map(), skills: new Map() });
  /** The first pass finds the changes of the damage types from the locks. The second pass uses them. */
  let saved = emptySaved();
  /** The states that the present search read. */
  let read = new Set<string>();

  // ---- What the locked nodes take away (decision 22) ----

  interface Removal extends Removes, Pick<TreeEffect, "replaces" | "full" | "limits"> {
    name: string;
    text: string;
    needs: readonly Need[];
  }
  const lockedEffects = visible.filter(({ locked }) => locked).flatMap(({ name, stats }) => stats.flatMap((text) => reading(text).effects.map((effect) => ({ name, text, effect }))));
  const NO_SUBJECTS: Subjects = { facts: [], states: [], topics: [] };
  let removals: Removal[] = lockedEffects.flatMap(({ name, text, effect: { removes, replaces, full, limits, needs } }) => (removes === undefined && replaces === undefined && full === undefined && limits === undefined ? [] : [{ no: NO_SUBJECTS, unsure: NO_SUBJECTS, ...removes, replaces, full, limits, name, text, needs }]));
  const lostBy = (all: readonly Removal[]): Lost => ({ no: new Set(all.flatMap(({ no }) => no.facts)), unsure: new Set(all.flatMap(({ unsure }) => unsure.facts)) });
  type Taken = { removals: readonly Removal[]; lost: Lost };
  const NOTHING_TAKEN: Taken = { removals: [], lost: NOTHING_LOST };
  let takenFrom = new Map<BuildSkill, Taken>();
  /** The removals of facts and subjects that apply to this skill: it has the needs of the effect without the locks. */
  const takenOf = (one: BuildSkill): Taken => {
    if (removals.length === 0) return NOTHING_TAKEN;
    const known = takenFrom.get(one);
    if (known !== undefined) return known;
    const has = (needs: readonly Need[]): boolean => needs.length === 0 || one.facts.parts.some((_part, place) => needs.every(({ any, not }) => any.some((fact) => factLevel(one, place, fact, false, NOTHING_LOST) > NO) !== (not === true)));
    const all = removals.filter(({ needs }) => has(needs));
    const taken = { removals: all, lost: lostBy(all) };
    takenFrom.set(one, taken);
    return taken;
  };
  const NOTHING: ReadonlySet<string> = new Set();
  /** Runs without the removals of this text. A locked node does not take its own line away. */
  const withoutOwn = <T>(text: string, run: () => T): T => {
    if (removals.every((one) => one.text !== text)) return run();
    const before = { removals, takenFrom, saved };
    removals = removals.filter((one) => one.text !== text);
    takenFrom = new Map();
    saved = emptySaved();
    try {
      return run();
    } finally {
      ({ removals, takenFrom, saved } = before);
    }
  };
  const nodeNames = (all: readonly Removal[]): string => `the locked node ${unique(all.map(({ name }) => name)).join(" and the locked node ")}`;
  const namesOf = (all: readonly Removal[]): string[] => unique(all.map(({ name }) => name));
  /** The result if a locked node changes something, and the game text does not settle the effect. */
  const notSettled = (start: string | readonly string[], names: readonly string[]): Result => result(UNKNOWN, [...[start].flat(), `The locked node ${names.join(" and the locked node ")} ${names.length === 1 ? "changes" : "change"} this. It is not known if this line still helps the build.`], { lock: names });
  const subjectsOf = ({ topic, about = [] }: Pick<TreeEffect, "topic" | "about">): readonly SubjectId[] => [topic, ...about];
  const takes = (list: "no" | "unsure", subjects: readonly SubjectId[], all: readonly Removal[]): { subject: SubjectId; by: Removal[] } | undefined => subjects.map((subject) => ({ subject, by: all.filter((removal) => removal[list].topics.includes(subject)) })).find(({ by }) => by.length > 0);
  /** The locked nodes that give a subject a second use, if this use is not gone too. */
  const secondUses = lockedEffects.flatMap(({ name, effect }) => (effect.alsoUses === undefined || takes("no", subjectsOf(effect), removals.filter((removal) => removal.name !== name)) !== undefined ? [] : [{ name, subjects: effect.alsoUses }]));
  type Replaced = { from: SubjectId; to: SubjectId; by: Removal };
  type OneEffect = Pick<TreeEffect, "topic" | "about" | "amount">;
  /** What the locked nodes make of these subjects of the effect ("instead", and "full" for a base value of the topic). */
  const replacedIn = (own: readonly SubjectId[], { topic, amount }: OneEffect, all: readonly Removal[]): Replaced[] => all.flatMap((removal) => [...(removal.replaces ?? []).filter(({ from }) => own.includes(from)), ...(amount === "base" ? removal.full ?? [] : []).filter(({ from }) => from === topic)].map((replaced) => ({ ...replaced, by: removal })));
  const changeWords = ({ to, by }: Replaced): string => `The locked node ${by.name} makes it about ${subjectWords(to)}`;
  /** Does a locked node take the subject of the effect away? The answer for each other effect is "works". */
  const topicResult = (effect: OneEffect, one: BuildSkill | null): Result => {
    if (removals.length === 0) return result(WORKS);
    const all = one === null ? removals : takenOf(one).removals;
    // A full conversion moves the base value. A percentage of the first value then has nothing to change.
    const emptied = effect.amount !== "percent" ? [] : all.flatMap(({ name, full = [] }) => full.filter(({ from }) => from === effect.topic).map((change) => ({ ...change, name })));
    if (emptied.length > 0) return result(NO, emptied.map(({ name, from, to }) => `The locked node ${name} changes all ${subjectWords(from)} to ${subjectWords(to)}. A percentage of ${subjectWords(from)} then does nothing.`), { lock: emptied.map(({ name }) => name) });
    const own = subjectsOf(effect);
    const other = replacedIn(own, effect, all);
    const subjects = other.length === 0 ? own : unique([...own.filter((subject) => other.every(({ from }) => from !== subject)), ...other.map(({ to }) => to)]);
    /** The locked node that made this subject, if the effect did not have it before. */
    const changeTo = (subject: SubjectId): Replaced | undefined => other.find(({ to }) => to === subject && !own.includes(to));
    const gone = takes("no", subjects, all);
    if (gone !== undefined) {
      const by = namesOf(gone.by);
      const replaced = changeTo(gone.subject);
      if (replaced !== undefined) return result(NO, [`It is about ${subjectWords(replaced.from)}.`, `${changeWords(replaced)}, but ${nodeNames(gone.by)} takes this away.`], { lock: unique([replaced.by.name, ...by]) });
      const uses = secondUses.filter(({ name, subjects: more }) => !by.includes(name) && more.some((subject) => subjects.includes(subject)));
      if (uses.length > 0) return notSettled(`It is about ${subjectWords(gone.subject)}.`, unique([...by, ...uses.map(({ name }) => name)]));
      return result(NO, `It is about ${subjectWords(gone.subject)}, but ${nodeNames(gone.by)} takes this away.`, { lock: by });
    }
    const unsure = takes("unsure", subjects, all);
    if (unsure === undefined) return result(WORKS);
    const replaced = changeTo(unsure.subject);
    return replaced === undefined ? notSettled(`It is about ${subjectWords(unsure.subject)}.`, namesOf(unsure.by)) : notSettled([`It is about ${subjectWords(replaced.from)}.`, `${changeWords(replaced)}.`], namesOf(unsure.by));
  };

  /** The condition that a locked node adds to the lines about a subject. */
  const limitResult = ({ state, topics, facts }: Limit, name: string, one: BuildSkill | null, open: ReadonlySet<string>, onPart: boolean): Result => {
    const { level, why } = stateResult(state, one, open);
    if (level < SOMETIMES) return notSettled(onPart ? `${shownName(one!.skill.name)} ${factWords(facts[0]!, true)}.` : `It is about ${subjectWords(topics[0]!)}.`, [name]);
    return result(level, [`The locked node ${name} adds a condition: it counts only ${STATES[state]!.phrase}.`, ...why]);
  };
  const limitsOn = (applies: (limit: Limit) => boolean, one: BuildSkill | null, open: ReadonlySet<string>, onPart = false): Result[] => removals.flatMap(({ name, limits = [] }) => limits.filter(applies).map((limit) => limitResult(limit, name, one, open, onPart)));

  // ---- The needs ----

  /** The level of each fact of a need, and the level of the need. A locked node does not make a fact "not known" for "the skill does not have it". */
  const needLevel = (one: BuildSkill, place: number, { any, not }: Need, forState: boolean, lost: Lost): { levels: readonly Level[]; level: Level } => {
    const levels = any.map((fact) => factLevel(one, place, fact, forState, not ? NOTHING_LOST : lost));
    const has = highestLevel(levels);
    return { levels, level: !not ? has : has === NO ? WORKS : has === UNKNOWN ? UNKNOWN : has === WORKS ? NO : SOMETIMES };
  };
  const needResult = (one: BuildSkill, place: number, need: Need, forState: boolean, open: ReadonlySet<string>): Result => {
    const name = shownName(one.skill.name);
    const { removals, lost } = takenOf(one);
    // A part can have the type Hit and no damage. Then "does not hit" is not true, and "deals this damage only over time" is also not true.
    const noHitDamage = (): boolean => need.any.every((fact) => fact === "Hit" || fact === "can crit" || fact.startsWith("hits with:")) && one.facts.parts.some((_part, other) => factLevel(one, other, "Hit", false, lost) > NO) && one.facts.parts.every((_part, other) => factLevel(one, other, "hits with:any", false, lost) === NO);
    const words = (state: boolean): string => (!state && noHitDamage() ? `${name} has no hit that deals damage${need.any.includes("can crit") ? ", so it cannot be a Critical Hit" : ""}.` : `${name} ${factsWords(need.any, state)}.`);
    const levelsWith = (without: Lost): Level[] => need.any.map((fact) => factLevel(one, place, fact, forState, without));
    const { levels, level } = needLevel(one, place, need, forState, lost);
    if (need.not) return result(level, level === WORKS ? [] : level === UNKNOWN ? factSentence(name, need.any[0]!, false) : words(true));
    if (level === UNKNOWN && lost.unsure.size > 0) {
      const had = levelsWith({ ...lost, unsure: NOTHING }).findIndex((other) => other > UNKNOWN);
      if (had >= 0) return notSettled(`${name} ${factWords(need.any[had]!, true)}.`, namesOf(removals.filter(({ unsure }) => unsure.facts.length > 0)));
    }
    if (level === WORKS || level === UNKNOWN) return result(level, factSentence(name, need.any[levels.indexOf(level)]!, level === WORKS));
    if (level !== NO) return { ...result(level, `${name} ${factWords(need.any[levels.indexOf(level)]!, true)} only under a condition.`), groups: level === POSSIBLE ? LOCK_CONDITION : [] };
    if (lost.no.size > 0) {
      const all = levelsWith(NOTHING_LOST);
      const had = all.findIndex((other) => other > NO);
      if (had >= 0) {
        const alone = removals.filter((removal) => levelsWith(lostBy([removal])).every((other) => other === NO));
        const by = alone.length > 0 ? alone : removals.filter(({ no }) => no.facts.length > 0);
        return result(NO, `${name} ${factWords(need.any[had]!, true)}, but ${nodeNames(by)} takes this away.`, { lock: namesOf(by) });
      }
    }
    // The damage type is correct, so a chance from a different source is sufficient. The rules of the ailments read only the numbers of the data, and not the damage of a text.
    if (!forState) {
      for (const fact of need.any) {
        const ailment = fact.startsWith("causes:") ? (fact.slice(7) as Ailment) : undefined;
        const from = ailment === undefined ? undefined : AILMENT_STATES[ailment];
        if (from === undefined || !from.damage.some((type) => one.skill.parts[place]?.reviewed?.[`deals:${type}`] === undefined && factLevel(one, place, `deals:${type}`, false, lost) >= SOMETIMES)) continue;
        const ways = outsideWays(from.state, one, open);
        if (ways.length === 0) continue;
        const stopped = removals.filter(({ no }) => no.facts.includes(fact));
        if (stopped.length > 0) return result(NO, `${name} can get a chance to cause ${ailment!}, but ${nodeNames(stopped)} takes this away.`, { lock: namesOf(stopped) });
        if (lost.unsure.has(fact)) return notSettled(`${name} can get a chance to cause ${ailment!}.`, namesOf(removals.filter(({ unsure }) => unsure.facts.includes(fact))));
        return result(POSSIBLE, words(false), { groups: [{ need: `a chance to cause ${ailment!}`, ways }] });
      }
    }
    return result(NO, words(false));
  };

  /** The best part of the skill. All needs must be true for the same part. */
  const needsResult = (one: BuildSkill, needs: readonly Need[], open: ReadonlySet<string>, forState = false): Result => {
    const found = partsResult(one, needs, open, forState);
    // "unsure[each fact]": a locked node changes the full skill.
    if (found.level <= UNKNOWN || !takenOf(one).lost.unsure.has("each fact")) return found;
    return notSettled(`It is about ${shownName(one.skill.name)}.`, namesOf(takenOf(one).removals.filter(({ unsure }) => unsure.facts.includes("each fact"))));
  };
  const partsResult = (one: BuildSkill, needs: readonly Need[], open: ReadonlySet<string>, forState: boolean): Result => {
    if (needs.length === 0) return result(WORKS);
    const isLimited = (place: number) => ({ facts }: Limit): boolean => facts.some((fact) => needs.some(({ any, not }) => !not && any.includes(fact)) || factLevel(one, place, fact, false, NOTHING_LOST) > NO);
    const parts = one.facts.parts.map((_part, place) => [...needs.map((need) => needResult(one, place, need, forState, open)), ...limitsOn(isLimited(place), one, open, true)]);
    if (parts.length === 0) return result(UNKNOWN, `The data has no types for ${shownName(one.skill.name)}.`);
    const failed = (results: readonly Result[]): number => results.filter(({ level }) => level === NO).length;
    // A part that only a limit stops is nearer than a part without the facts.
    const stopped = (results: readonly Result[]): boolean => results.every(({ level }, place) => level !== NO || (needs[place] !== undefined && isLimit(needs[place])));
    // The part that deals the damage gives the reason for a line about damage. "It deals no damage" is not true for a skill with a different part that deals it.
    const noDamage = (results: readonly Result[]): boolean => needs.some((need, place) => isDamage(need) && results[place]!.level === NO);
    const nearer = (a: readonly Result[], b: readonly Result[]): boolean => failed(b) < failed(a) || (failed(b) === failed(a) && (stopped(b) === stopped(a) ? noDamage(a) && !noDamage(b) : stopped(b)));
    const top = parts.map((results) => ({ results, all: both(results), failed: failed(results) })).reduce((a, b) => (b.all.level > a.all.level || (b.all.level === a.all.level && nearer(a.results, b.results)) ? b : a));
    if (top.all.level === UNKNOWN && top.all.lock === undefined) {
      // A different part surely has the fact. Then "it is not known if it creates a Hazard" is not true for the full skill.
      const place = top.results.findIndex(({ level }) => level === UNKNOWN);
      const unsettled = needs[place];
      const sure = unsettled === undefined || unsettled.not || isDamage(unsettled) ? undefined : parts.find((results) => results[place]!.level === WORKS);
      if (sure !== undefined) return { ...top.all, why: [...sure[place]!.why, "The data does not show if this is also true for the part of the skill that the line is about."] };
    }
    if (top.all.level !== NO) return top.all;
    const first = top.results.findIndex(({ level }) => level === NO);
    const need = needs[first];
    // A different part has the fact, and it deals no damage. Then "it is not a Spell" is not true for the full skill.
    const other = need !== undefined && !need.not && !isDamage(need) && top.all.lock === undefined && needs.some(isDamage) && !noDamage(top.results) && parts.some((results) => results[first]!.level > NO);
    const why = other ? [`The part of ${shownName(one.skill.name)} that deals the damage ${factsWords(need.any, false)}.`] : top.all.why;
    return { ...top.all, why, failed: { one, needs, first, count: top.failed, all: needs.flatMap((need, place) => (top.results[place]!.level === NO ? [{ need: JSON.stringify(need), why: top.results[place]!.why }] : [])) } };
  };
  /** Does the skill have the facts that a way of a state needs? It is the level of "needsResult" for a state, without the reasons, because each entry asks it for all skills. */
  const gives = (one: BuildSkill, needs: readonly Need[]): Level => {
    const levels = saved.gives.get(one) ?? new Map<readonly Need[], Level>();
    saved.gives.set(one, levels);
    const known = levels.get(needs);
    if (known !== undefined) return known;
    const level = givesLevel(one, needs);
    levels.set(needs, level);
    return level;
  };
  const givesLevel = (one: BuildSkill, needs: readonly Need[]): Level => {
    const { lost } = takenOf(one);
    const { parts } = one.facts;
    const level = needs.length === 0 ? WORKS : parts.length === 0 ? UNKNOWN : highestLevel(parts.map((_part, place) => lower(needs.map((need) => needLevel(one, place, need, true, lost).level))));
    return lost.unsure.has("each fact") ? (Math.min(UNKNOWN, level) as Level) : level;
  };

  // ---- The states ----

  const handsText = (): string => (set.main === null ? (set.offHand === null ? "The main hand is open" : `The off-hand is ${itemName(set.offHand)}, and the main hand is open`) : `The weapon set is ${itemName(set.main)}${set.offHand === null ? "" : ` and ${itemName(set.offHand)}`}`);
  const canUse = (one: Pick<BuildSkill, "skill"> | null, weapon: string): boolean => (one === null ? chosen : [one]).every(({ skill }) => !skill.notWith.includes(weapon));
  const isMartial = (item: string | null): boolean => item !== null && MARTIAL_WEAPONS.includes(item);
  const offHandOpen = build.set.offHand === null;
  /** Can the player equip this off-hand? With an open main hand: together with a weapon that the skill can use. */
  const pairLevel = (offHand: string, one: Pick<BuildSkill, "skill"> | null): Level => highestLevel((set.main === null ? [...WEAPONS, "Unarmed"].filter((weapon) => canUse(one, weapon)) : [set.main]).map((weapon) => pairOf(weapon, offHand)));
  /** Can the player equip this weapon in the open main hand, together with a selected off-hand? */
  const mainLevel = (weapon: string): Level => (set.offHand === null ? POSSIBLE : pairOf(weapon, set.offHand));

  const handResult = (rule: HandRule, id: string, one: BuildSkill | null): Result => {
    const { name } = STATES[id]!;
    const works = result(WORKS, suggestion !== null && rule.kind !== "weapon" ? `${handsText()}. The engine suggests the off-hand.` : `${handsText()}.`);
    const wrong = result(NO, `This needs ${name}. ${handsText()}.`);
    const cannotUse = result(NO, `${shownName(one?.skill.name ?? main?.name ?? "The build")} cannot use ${name}.`);
    const use = (text: string): Result => possible(name, { kind: "equipment", text }, `This needs ${name}.`);
    const open = (level: Level, text: string): Result => (level === POSSIBLE ? use(text) : level === UNKNOWN ? result(UNKNOWN, `It is not known if the player can equip this together with ${set.main === null ? "a weapon of the skill" : `the weapon ${itemName(set.main)}`}.`) : set.main === null && offHandOpen ? cannotUse : wrong);
    if (rule.kind === "weapon") {
      if (hands.some((hand) => rule.ids.includes(hand))) return works;
      if (set.main !== null) return wrong;
      const usable = rule.ids.filter((weapon) => canUse(one, weapon));
      return usable.length === 0 ? cannotUse : open(highestLevel(usable.map(mainLevel)), `Use ${name}`);
    }
    if (rule.kind === "empty") {
      if (set.offHand === null && set.main === "Unarmed") return works;
      // The node with this rule lets a skill attack without its weapon, so the weapons of the skill do not decide it.
      return set.main === null && offHandOpen ? use("Leave both hands empty") : result(NO, `This needs two empty hands, but the build has a weapon or an off-hand item. ${handsText()}.`);
    }
    if (rule.kind === "off-hand") {
      const item = SHIELDS.every((shield) => rule.ids.includes(shield)) ? "a Shield" : `a ${orList(rule.ids.map(itemName))}`;
      if (set.offHand !== null && rule.ids.includes(set.offHand)) return works;
      if (set.offHand === "Shield" && rule.ids.some((id) => SHIELDS.includes(id))) return use(`Use ${item}`);
      return offHandOpen ? open(highestLevel(rule.ids.map((offHand) => pairLevel(offHand, one))), `Use ${item}${suggestion === null ? "" : `, not the suggested ${itemName(suggestion.offHand)}`}`) : wrong;
    }
    if (isMartial(set.main) && isMartial(set.offHand)) return works;
    if (set.main !== null) return offHandOpen && isMartial(set.main) ? open(pairOf(set.main, set.main), `Use a second ${itemName(set.main)}${suggestion === null ? "" : `, not the suggested ${itemName(suggestion.offHand)}`}`) : wrong;
    if (!offHandOpen && !isMartial(set.offHand)) return wrong;
    return open(highestLevel(MARTIAL_WEAPONS.filter((weapon) => canUse(one, weapon)).map((weapon) => pairOf(weapon, set.offHand ?? weapon))), "Use two weapons");
  };

  /** Can the player equip an item of this class with the weapon set? The drop itself is always random. */
  const itemFits = (itemClass: string): boolean => {
    const user = main === null ? null : chosen[0]!;
    if (isWeapon(itemClass)) return set.main === itemClass || (set.main === null && canUse(user, itemClass) && mainLevel(itemClass) === POSSIBLE);
    if (!isOffHandItem(itemClass)) return true;
    if (!offHandOpen) return set.offHand === itemClass || (set.offHand === "Shield" && SHIELDS.includes(itemClass));
    return pairLevel(itemClass, user) === POSSIBLE;
  };

  /** Can the skill use the weapon set? An open hand does not stop it. */
  const fitsSet = ({ notWith, offHand }: EffectSkill): boolean => {
    if (set.main !== null && notWith.includes(set.main)) return false;
    const needs = offHand.filter(({ mains }) => mains === undefined || (set.main !== null && mains.includes(set.main))).map(({ item }) => (item === "same" ? set.main : item));
    if (needs.length === 0) return true;
    if (set.offHand === null) return needs.some((item) => item === null || set.main === null || pairOf(set.main, item) === POSSIBLE);
    return needs.some((item) => item === set.offHand || (item === null ? isMartial(set.offHand) : SHIELDS.includes(item) && SHIELDS.includes(set.offHand!)));
  };

  /** The skills outside the build for one entry of the table, one time for each entry. */
  const outsideSkills = (way: Extract<Way, { kind: "skill" | "named skill" }>): FoundWay[] => {
    const known = saved.skills.get(way);
    if (known !== undefined) return known;
    const found = outside.filter((one) => (way.kind === "named skill" ? one.skill.name === way.name : gives(one, way.needs) >= SOMETIMES)).map(({ skill }): FoundWay => {
      const fits = fitsSet(skill);
      const preference = build.skillPreferences?.[skill.id];
      return { kind: "skill", skill: skill.id, name: skill.name, text: `Add the skill ${shownName(skill.name)}${way.kind === "named skill" ? `: "${way.text}"${noteOf(way)}` : `. It ${way.text}`}${fits ? "" : ". It cannot use this weapon set"}`, ...(fits ? {} : { otherWeapons: true }), ...(preference === undefined ? {} : { preference }) };
    });
    saved.skills.set(way, found);
    return found;
  };

  /** What a named skill needs in addition, if the project has no state and no fact for it. */
  const noteOf = (way: Way): string => (way.kind === "named skill" && way.note !== undefined ? `. ${way.note}` : "");
  /** Runs without this skill of the build, for a need that only a different skill can meet. */
  const withoutSkill = <T>(one: BuildSkill, run: () => T): T => {
    const before = { skills, saved };
    skills = skills.filter((other) => other !== one);
    // The levels and the skills outside the build do not depend on the other skills of the build.
    saved = { ...saved, states: new Map() };
    try {
      return run();
    } finally {
      ({ skills, saved } = before);
    }
  };

  /** A skill of the build gives the state, or a skill outside the build can give it. "users": the skills that the state can be about. "more": the ways outside the build also if the build has one. */
  const skillResult = (way: Extract<Way, { kind: "skill" | "named skill" }>, id: string, one: BuildSkill | null, open: ReadonlySet<string>, users: readonly BuildSkill[], more: boolean): Result => {
    const { name, own } = STATES[id]!;
    const { and } = way;
    const itself = way.kind === "named skill" && way.itself === true;
    /** The states that the way also needs. */
    const second = (states: readonly StateNeed[]): Result => both([result(WORKS), ...states.map(({ any }) => (any.length === 1 ? stateResult(any[0]!, one, open) : anyOf(any, one, open)))]);
    const fromOther = way.kind === "named skill" && way.other === true;
    const alsoNames = ({ groups }: Result): string[] => groups.map(({ need }) => (fromOther ? `${need} from a different skill` : need));
    /** The way of a skill of the build. If a second need is open, the skill is the first way and names the need. The ways of the second need come after it. */
    const alsoNeeds = (found: Result, user?: BuildSkill): Result => {
      if (and === undefined || found.level === NO) return found;
      const full = both([found, fromOther && user !== undefined ? withoutSkill(user, () => second(and)) : second(and)]);
      if (full.level !== POSSIBLE || user === undefined) return full;
      const its = way.kind === "named skill" ? `: "${way.text}"${noteOf(way)}` : ` ${way.text}`;
      const mine: FoundWay = { kind: "skill", inBuild: true, name: user.skill.name, text: `${shownName(user.skill.name)} of the build${its}`, also: alsoNames(full) };
      const others = more ? [] : flat({ ...full, groups: full.groups.map(({ need, ways }) => ({ need, ways: ways.map((other) => ({ ...other, text: `For ${need}: ${other.text}` })) })) });
      return { ...full, groups: [{ need: name, ways: [mine, ...others] }] };
    };
    if (way.kind === "skill" && way.needs.length === 0) return alsoNeeds(result(SOMETIMES));
    // The named skill can do it only for some skills, for example only for a Fire Spell.
    if (way.kind === "named skill" && way.user !== undefined && one !== null && gives(one, way.user) === NO) return result(NO);
    if (!hasSkill) return result(UNKNOWN, [`This needs ${name}.`, NO_SKILL], { needsSkill: true });
    const top = way.always ? WORKS : SOMETIMES;
    const count = way.kind === "skill" ? (way.count ?? 1) : 1;
    const found = way.kind === "named skill"
      ? users.filter(({ skill }) => skill.name === way.name && (!itself || one === null || one.skill.id === skill.id)).map((user) => ({ user, level: WORKS as Level }))
      : users.map((user) => ({ user, level: gives(user, way.needs) })).filter(({ level }) => level > NO).sort((a, b) => b.level - a.level);
    const inBuild = (): Result => {
      if (found.length < count) return result(NO);
      const { user, level } = found[count - 1]!;
      if (way.kind === "named skill") {
        const has = alsoNeeds(result(top, [`The build has the skill ${way.name}.`, ...(way.note === undefined ? [] : [`${way.note}.`])]), user);
        return way.counts === undefined || has.level < SOMETIMES ? has : { ...has, counts: way.counts };
      }
      if (level === UNKNOWN) return result(UNKNOWN, `The data does not show if ${shownName(user.skill.name)} ${way.text}.`);
      return alsoNeeds({ ...result(Math.min(top, level) as Level, `${shownName(user.skill.name)} ${way.text}.`), groups: level === POSSIBLE ? LOCK_CONDITION : [] }, user);
    };
    const now = inBuild();
    if (!more && now.level >= POSSIBLE || own || itself) return now;
    const mine = now.level === POSSIBLE ? now.groups.filter(({ need }) => need === name) : [];
    const ways = outsideSkills(way);
    const missing = count - found.length;
    if (ways.length < Math.max(1, missing)) return now;
    const other = second(and ?? []);
    if (other.level <= UNKNOWN) return now.level === NO ? { ...other, groups: [] } : now;
    const also = [...(missing > 1 ? [`${missing - 1} more skill of this list`] : []), ...(other.level === POSSIBLE ? alsoNames(other) : [])];
    return result(POSSIBLE, [], { groups: [...mine, { need: name, ways: also.length === 0 ? ways : ways.map((found) => ({ ...found, also })) }] });
  };

  /** No skill of the build surely has the needs of a support or an item. The data does not settle them for this skill. */
  const unsureWay = (way: WayNeeds, name: string, from: string, user: BuildSkill, open: ReadonlySet<string>): Result => {
    const { why, lock } = needsResult(user, way.needs, open, true);
    return result(UNKNOWN, [`This needs ${name}.`, `It is not known if ${from} can give it to this build.`, ...why], lock === undefined ? {} : { lock });
  };
  /** A support or an item that needs a state or a subject is a way only if the build can have it. */
  const withNeeds = (way: WayNeeds, id: string, one: BuildSkill | null, open: ReadonlySet<string>, found: FoundWay): Result => {
    const { name } = STATES[id]!;
    const needed = both([topicResult({ topic: "other", about: way.about }, null), ...way.states.map((need) => stateNeedResult(need, one, open))]);
    if (needed.level <= UNKNOWN) return { ...needed, why: [`This needs ${name}.`, ...needed.why] };
    return possible(name, needed.level === POSSIBLE ? { ...found, also: needed.groups.map(({ need }) => need) } : found);
  };

  const wayResult = (way: Way, id: string, one: BuildSkill | null, open: ReadonlySet<string>, users: readonly BuildSkill[], more = false): Result => {
    const { name } = STATES[id]!;
    const needsSkill = result(UNKNOWN, [`This needs ${name}.`, NO_SKILL], { needsSkill: true });
    switch (way.kind) {
      case "play": return result(SOMETIMES);
      // The sentence is about the other state, and not about this one.
      case "state": { const { counts: _other, ...found } = stateResult(way.id, one, open); return found; }
      case "defence": return way.any.some((defence) => defences.includes(defence)) ? result(WORKS, `You selected ${orList(way.any.filter((defence) => defences.includes(defence)))} as a defence.`) : result(NO);
      case "choice": return possible(name, { kind: "choice", text: way.text });
      case "hands": { const found = handResult(way.rule, id, one); return way.sometimes && found.level === WORKS ? { ...found, level: SOMETIMES } : found; }
      case "named skill":
      case "skill": return skillResult(way, id, one, open, users, more);
      case "support": {
        if (!hasSkill) return needsSkill;
        const record = data.supports[way.name];
        if (record === undefined) return result(NO);
        const { origin } = record;
        const levels = users.map((user) => gives(user, way.needs));
        const checksOf = (test: (level: Level) => boolean) => users.filter((_user, place) => test(levels[place]!)).map((user) => ({ user, state: supportState(record, user.skill, hands) })).filter(({ state }) => state !== "no");
        const checks = checksOf((level) => level >= SOMETIMES);
        const found = checks.find(({ state }) => state === "yes") ?? checks[0];
        if (found === undefined) {
          const [perhaps] = checksOf((level) => level === UNKNOWN);
          return perhaps === undefined ? result(NO) : unsureWay(way, name, `the support ${way.name}`, perhaps.user, open);
        }
        const notes = [...(found.state === "yes" ? [] : [`It is not known if this support can support ${shownName(found.user.skill.name)}`]), ...(origin === undefined ? [] : [origin])];
        return withNeeds(way, id, one, open, { kind: "support", name: way.name, text: [`The support ${way.name} on ${shownName(found.user.skill.name)}`, ...notes].join(". ") });
      }
      case "unique": {
        const itemClass = data.uniques[way.name];
        if (itemClass === undefined || !itemFits(itemClass)) return result(NO);
        if (way.needs.length > 0 && !hasSkill) return needsSkill;
        const levels = way.needs.length === 0 ? [WORKS] : users.map((user) => gives(user, way.needs));
        const sure = levels.some((level) => level >= SOMETIMES);
        const perhaps = sure ? undefined : users[levels.indexOf(UNKNOWN)];
        if (!sure && perhaps === undefined) return result(NO);
        // "no[unique:Amulet]": a locked node takes the unique items of this class away.
        const taken = (["no", "unsure"] as const).map((list) => removals.filter((removal) => removal[list].facts.includes(`unique:${itemClass}`)));
        if (taken[0]!.length > 0) return result(NO, `This needs ${name}. The unique item ${way.name} can give it, but ${nodeNames(taken[0]!)} takes this away.`, { lock: namesOf(taken[0]!) });
        if (taken[1]!.length > 0) return notSettled(`This needs ${name}. The unique item ${way.name} can give it.`, namesOf(taken[1]!));
        if (perhaps !== undefined) return unsureWay(way, name, `the unique item ${way.name}`, perhaps, open);
        return withNeeds(way, id, one, open, { kind: "unique", name: way.name, text: `The unique item ${way.name} (${itemName(itemClass)}): "${way.text}". This is a random drop` });
      }
    }
  };

  /** What each node of the tree does for the state. */
  const treeResults = (id: string, open: ReadonlySet<string>, users: readonly BuildSkill[]): Result[] => (givers.get(id) ?? []).map(({ node, name, locked, effect }) => {
    const found = effectResult(effect, open, users);
    if (locked) return found.level <= UNKNOWN ? found : { ...found, why: [`The locked node ${name} gives it.`, ...found.why] };
    if (found.level === NO) return result(NO);
    if (found.level === UNKNOWN) return found.needsSkill ? found : { ...found, why: [`It is not known if the node ${name} can give it to this build.`, ...found.why] };
    return possible(STATES[id]!.name, { kind: "tree", node, name, text: `The node ${name} on the tree`, ...(found.level === POSSIBLE && found.groups.length > 0 ? { also: found.groups.map(({ need }) => need) } : {}) });
  });

  /** "open": the states of the current search. "about": the skill of the line. */
  function stateResult(id: string, about: BuildSkill | null, open: ReadonlySet<string> = NOTHING): Result {
    const state = STATES[id];
    if (state === undefined) throw new Error(`The table of states has no state "${id}".`);
    read.add(id);
    const one = about !== null && isAboutSkill(id) ? about : null;
    const taken = removals.filter(({ no }) => no.states.includes(id));
    if (taken.length > 0) return result(NO, `This needs ${state.name}, but ${nodeNames(taken)} takes this away.`, { lock: namesOf(taken) });
    if (open.has(id)) return result(NO);
    const key = `${id}|${one?.skill.id ?? ""}`;
    const known = saved.states.get(key);
    if (known !== undefined && (open.size === 0 || [...open].every((other) => !known.read.has(other)))) {
      for (const other of known.read) read.add(other);
      return known.found;
    }
    const before = read;
    read = new Set([id]);
    const found = searchState(id, state, one, open);
    // A state that is open changes the result, so only this search can use it.
    if ([...open].every((other) => !read.has(other))) saved.states.set(key, { found, read });
    for (const other of read) before.add(other);
    read = before;
    return found;
  }
  function searchState(id: string, state: State, one: BuildSkill | null, open: ReadonlySet<string>): Result {
    const inside = new Set([...open, id]);
    const users = state.own && one !== null ? [one] : skills;
    const unsure = removals.filter((removal) => removal.unsure.states.includes(id));
    // A locked node that gives the state, and that no locked node changes, settles it.
    if (unsure.length > 0 && !treeResults(id, inside, users).some(({ level }) => level >= SOMETIMES)) return notSettled(`This needs ${state.name}.`, namesOf(unsure));
    const ways = waysInOrder(id).map((way) => { const now = wayResult(way, id, one, inside, users); return now.level === UNKNOWN && (way.kind === "support" || way.kind === "unique") ? { ...now, outside: true } : now; });
    const found = best([...ways, ...treeResults(id, inside, users)], state.name, `This needs ${state.name}. No skill of the build gives it, and the project knows no support, item or node that gives it to this build.`);
    // An enemy does not always have a state, also if a locked node gives it.
    const full: Result = { ...found, level: id.startsWith("enemy:") ? (Math.min(SOMETIMES, found.level) as Level) : found.level, ...(state.helps === undefined ? {} : { helps: state.helps }) };
    return full;
  }

  /** One of these states. */
  const anyOf = (ids: readonly string[], one: BuildSkill | null, open: ReadonlySet<string>): Result => {
    const names = orList(ids.map((id) => STATES[id]!.name));
    return best(ids.map((id) => stateResult(id, one, open)), names, `This needs ${names}.`);
  };

  /** The ways for a state that change this skill: supports, items and the tree. */
  function outsideWays(id: string, one: BuildSkill, open: ReadonlySet<string>): FoundWay[] {
    read.add(id);
    if (open.has(id)) return [];
    const inside = new Set([...open, id]);
    const found = [...STATES[id]!.ways.filter(({ kind }) => kind === "support" || kind === "unique").map((way) => wayResult(way, id, one, inside, [one])), ...treeResults(id, inside, [one])];
    return sortWays(found.flatMap(({ groups }) => groups.flatMap(({ ways }) => ways)));
  }

  /** The ways outside the build for a state, also if the build has it. They come from the same table and in the same order as the ways of a missing state. */
  function allWays(id: string, one: BuildSkill | null, open: ReadonlySet<string> = NOTHING): FoundWay[] {
    const state = STATES[id]!;
    // A locked node takes the state away, or it is not known if a different way still gives it.
    if (open.has(id) || removals.some(({ no, unsure }) => no.states.includes(id) || unsure.states.includes(id))) return [];
    const inside = new Set([...open, id]);
    const users = state.own && one !== null ? [one] : skills;
    // A group for a different need is about a way that the build already has.
    const waysOf = ({ groups }: Result): readonly FoundWay[] => groups.flatMap(({ need, ways }) => (need === state.name ? ways : []));
    return sortWays([
      ...waysInOrder(id).flatMap((way) => (way.kind === "state" ? allWays(way.id, one, inside) : waysOf(wayResult(way, id, one, inside, users, true)))),
      ...treeResults(id, inside, users).flatMap(waysOf),
      // A second record with the name of a skill of the build tells the player nothing new.
    ].filter(({ kind, inBuild, name }) => kind !== "skill" || inBuild || chosen.every(({ skill }) => skill.name !== name)));
  }

  const stateNeedResult = ({ any, not }: StateNeed, one: BuildSkill | null, open: ReadonlySet<string>): Result => {
    if (!not) {
      const results = any.map((id) => ({ id, found: stateResult(id, one, open) }));
      const namesOf = (test: (found: Result) => boolean): string => orList(results.filter(({ found }) => test(found)).map(({ id }) => STATES[id]!.name));
      const names = namesOf(({ level }) => level === POSSIBLE);
      const all = best(results.map(({ id, found }) => {
        const { counts = STATES[id]!.counts ?? `It counts ${STATES[id]!.phrase}.`, ...rest } = found;
        return found.level <= UNKNOWN ? rest : { ...rest, why: [counts, ...rest.why] };
      }), names, "");
      if (all.needsSkill) return { ...all, why: [`This needs ${namesOf(({ needsSkill }) => needsSkill === true)}.`, NO_SKILL] };
      return all.level !== POSSIBLE ? all : { ...all, why: [`This needs ${names}. The build does not have it yet.`] };
    }
    return both(any.map((id) => {
      const { name, opposite } = STATES[id]!;
      const { level, lock, needsSkill, outside, why } = stateResult(id, one, open);
      const gone = removals.filter(({ no }) => no.states.includes(id));
      const counts = `It counts ${opposite ?? `without ${name}`}.`;
      if (gone.length > 0) return result(WORKS, [counts, `The locked node ${namesOf(gone).join(" and ")} takes ${name} away.`]);
      if (lock && level === UNKNOWN && !outside) return result(UNKNOWN, why, { lock });
      if (level === UNKNOWN && !needsSkill && !outside) return result(UNKNOWN, `It is not known if the build has ${name}.`);
      if (level === WORKS) return result(NO, `It counts only without ${name}, and the build always has ${name}.`);
      return result(handsOnly(id) && level === NO ? WORKS : SOMETIMES, counts);
    }));
  };

  // ---- The effects ----

  /** The result of an effect for one skill, or for the character if "one" is null. */
  const statesOf = (effect: TreeEffect, one: BuildSkill | null, open: ReadonlySet<string>): Result => ({ ...both([result(WORKS), ...limitsOn(({ topics }) => subjectsOf(effect).some((subject) => topics.includes(subject)), one, open), ...effect.states.map((need) => stateNeedResult(need, one, open))]), failed: undefined });
  /** The condition of the effect decides only if the skill has the facts. */
  const forSkill = (effect: TreeEffect, one: BuildSkill, open: ReadonlySet<string>): Result => {
    const subject = topicResult(effect, one);
    const needs = needsResult(isGain(effect) ? (one.converted ?? one) : one, needsOf(effect), open);
    if (subject.level === NO) return { ...subject, ...(needs.failed === undefined ? {} : { failed: needs.failed }) };
    return needs.level === NO ? needs : both([needs, withSubject(subject, statesOf(effect, one, open))]);
  };
  /** The subject and the states. If the locked node that makes the subject "not known" also takes the state away, the answer is still "not known". */
  function withSubject(subject: Result, states: Result): Result {
    return subject.level === UNKNOWN && states.level === NO && states.lock?.every((name) => subject.lock?.includes(name)) ? subject : both([subject, states]);
  }
  const onSkills = (effect: TreeEffect): boolean => topicOf(effect.topic).scope === "skill";
  /** The best result of the effect for these skills. */
  function effectResult(effect: TreeEffect, open: ReadonlySet<string> = NOTHING, users: readonly BuildSkill[] = skills): Result {
    const subject = topicResult(effect, null);
    if (!onSkills(effect) && effect.needs.length === 0) return subject.level === NO ? subject : withSubject(subject, statesOf(effect, null, open));
    if (!hasSkill) return result(UNKNOWN, NO_SKILL, { needsSkill: true });
    return bestSkill(users.map((one) => forSkill(effect, one, open)));
  }

  // ---- The changes of the damage types from the locks (decision 18) ----

  const changesFor = (one: BuildSkill): SkillChange[] => lockedEffects.flatMap(({ effect }): SkillChange[] => {
    if (effect.changes === undefined) return [];
    const parts = one.facts.parts.flatMap(({ id }, place) => (lower([WORKS, ...textNeedsOf(effect).map((need) => needResult(one, place, need, false, NOTHING).level)]) >= SOMETIMES ? [id] : []));
    const { level } = statesOf(effect, one, NOTHING);
    if (parts.length === 0 || level <= UNKNOWN) return [];
    const condition = level === WORKS ? null : level === SOMETIMES ? SOME : MAYBE;
    return effect.changes.map((change): SkillChange => (change.kind === "remove damage" ? { ...change, condition, parts } : { ...change, step: "other", condition, parts }));
  });
  if (lockedEffects.some(({ effect }) => effect.changes !== undefined)) {
    const change = (one: BuildSkill, inBuild: boolean): BuildSkill => {
      const changes = changesFor(one);
      if (changes.length === 0) return one;
      const factsWith = (some: readonly SkillChange[]): SkillFacts => ailmentFacts(skillInputOf(one.skill), some);
      return { ...one, facts: factsWith(changes), ...(inBuild ? { converted: { ...one, facts: factsWith(changes.filter(({ kind }) => kind === "convert")) } } : {}) };
    };
    const after = { skills: skills.map((one) => change(one, true)), outside: outside.map((one) => change(one, false)) };
    ({ skills, outside } = after);
    saved = emptySaved();
  }

  // ---- The lines ----

  const wanted = new Set(build.preferences.map(nameKey));

  interface EffectAnswer extends Result {
    subjects: Subject[];
    names: readonly string[];
    /** The result for each skill that the effect helps. Empty for an effect that is not for a skill. */
    skills: readonly { id: string; level: Level }[];
  }
  const effectAnswer = (effect: TreeEffect): EffectAnswer => {
    // A locked node can make the line about a different topic. The reason and the role are then those of the new one.
    const [replaced] = replacedIn([effect.topic], effect, removals);
    const topic = replaced?.to ?? effect.topic;
    const { scope, words } = subjectTopic(topic);
    const names = effectNames(effect, topic);
    const preference: Subject[] = names.some((name) => wanted.has(name)) ? ["preference"] : [];
    if (scope !== "skill") {
      const found = effectResult(effect);
      const change = replaced === undefined || found.level <= UNKNOWN ? [] : [`It is about ${subjectWords(replaced.from)}.`, `${changeWords(replaced)}.`];
      const role: Subject = scope === "general" ? "general" : build.mainDefence === scope ? "main defence" : build.secondDefence === scope ? "second defence" : "general";
      const why = scope === "general" ? (effect.topic === "other" ? "It is a rule for each build." : `It is about ${words}, for each build.`) : role === "general" ? `It is about ${words}. You did not select it as a defence.` : `You selected ${scope} as a defence.`;
      return { ...found, why: change.length > 0 ? [...found.why, ...change, ...(scope === "general" ? [] : [why])] : found.why.length === 0 || found.level >= SOMETIMES && scope !== "general" ? [...found.why, why] : found.why, subjects: found.level === NO ? [] : [role, ...preference], names, skills: [] };
    }
    if (!hasSkill) return { ...result(UNKNOWN, NO_SKILL, { needsSkill: true }), subjects: [], names, skills: [] };
    const each = skills.map((one) => ({ one, found: effect.topic === "additional-quality" ? both([needsResult(one, [], NOTHING), qualityResult(one)]) : forSkill(effect, one, NOTHING) }));
    const all = bestSkill(each.map(({ found }) => found));
    const helped = each.filter(({ found }) => found.level === all.level && all.level > NO);
    const why = all.why.length > 0 ? all.why : [`It changes ${words} for ${helped.map(({ one }) => shownName(one.skill.name)).join(" and ")}.`];
    return { ...all, why, subjects: [...unique(helped.map(({ one }) => one.subject)), ...(all.level === NO ? [] : preference)], names, skills: each.filter(({ found }) => found.level > NO).map(({ one, found }) => ({ id: one.skill.id, level: found.level })) };
  };
  const qualityResult = ({ skill }: BuildSkill): Result => (skill.quality === null ? result(UNKNOWN, `The data has no additional quality effect for ${shownName(skill.name)}.`) : result(WORKS, `The additional effect for ${shownName(skill.name)} at 20% quality: ${skill.quality.join("; ")}. The project checked the unit of these numbers in the game only for Arc.`));

  /**
   * Why no effect of a line works. A need that fails in each effect is the reason, because no effect can work without it. Then the effect that needs the least more is the reason.
   * The first one wins a tie, and a locked node comes before the others.
   * Effects that differ only in the need that fails are one reason: "deals no Physical or Fire damage".
   */
  const failedReason = (all: readonly { effect: TreeEffect; found: Result }[]): readonly string[] => {
    const shared = all.some(({ found }) => found.lock) ? undefined : all[0]!.found.failed?.all.find(({ need }) => all.every(({ found }) => found.failed?.all.some((other) => other.need === need)));
    if (all.length > 1 && shared !== undefined) return shared.why;
    const least = Math.min(...all.map(({ found }) => found.failed?.count ?? 0));
    const near = all.filter(({ found }) => (found.failed?.count ?? 0) === least);
    // An effect that only a limit stops gives the most precise reason.
    const stopped = all.find(({ found }) => found.failed !== undefined && found.failed.needs.every((need) => isLimit(need) || !found.failed!.all.some((other) => other.need === JSON.stringify(need))));
    const { effect, found } = near.find((other) => other.found.lock) ?? stopped ?? near[0]!;
    const { failed } = found;
    const need = failed?.needs[failed.first];
    if (found.lock || failed === undefined || need === undefined || need.not) return found.why;
    const { one, first } = failed;
    const rest = (needs: readonly Need[], own: TreeEffect): string => JSON.stringify([needs.map((other, place) => (place === first ? null : other)), own.states]);
    const same = near.filter((other) => {
      const its = other.found.failed;
      return !other.found.lock && its?.one === one && its.first === first && its.needs[first]?.not === undefined && rest(its.needs, other.effect) === rest(failed.needs, effect);
    });
    const facts = unique(same.flatMap((other) => other.found.failed!.needs[first]!.any));
    if (facts.length === need.any.length) return found.why;
    const name = shownName(one.skill.name);
    const already = same.flatMap((other) => other.effect.already ?? [])[0];
    const { removals: taken, lost } = takenOf(one);
    const dealt = DAMAGE_TYPES.filter((type) => one.facts.parts.some((_part, place) => factLevel(one, place, `deals:${type}`, false, lost) > NO));
    // A locked node can take away what the skill already has.
    if (already === undefined || dealt.join() !== already.damage || takes("no", [already.about], taken) || takes("unsure", [already.about], taken)) return [`${name} ${factsWords(facts, false)}.`];
    return [`${name} deals only ${already.damage} damage, and this already contributes to ${subjectWords(already.about)}.`, `The line helps if ${name} also ${factsWords(facts, true)}.`];
  };

  const lines = new Map<string, LineAnswer>();
  const line = (text: string): LineAnswer => {
    const before = lines.get(text);
    if (before !== undefined) return before;
    const { effects, unknown, breaks } = reading(text);
    const notes = unique(effects.flatMap(({ topic }) => topicOf(topic).note ?? []));
    const make = (): LineAnswer => {
      if (unknown !== undefined || effects.length === 0) return { text, answer: "not known", reason: unknown ?? "The text has no effect that the project knows.", subjects: [], groups: [] };
      const answers = effects.map((effect) => ({ words: topicOf(effect.topic).words, harm: effect.harm === true, effect, found: effectAnswer(effect) }));
      const helpful = answers.filter(({ harm }) => !harm);
      const harmful = answers.filter(({ harm, found }) => harm && found.level > NO);
      const parts = helpful.length > 0 ? helpful : answers;
      const from = parts.map(({ found }) => found);
      const top = from.reduce((a, b) => (b.level > a.level ? b : a));
      const reasonOf = (why: readonly string[]): string => unique([...why, ...notes]).map(sentence).join(" ");
      if (top.needsSkill) return { text, answer: null, reason: reasonOf(top.why), subjects: [], groups: [] };
      const same = from.filter(({ level }) => level === top.level);
      const others = from.filter(({ level }) => level === POSSIBLE && level < top.level);
      // An effect that needs all of a different effect and one more thing is one more part of the line. The line does not need this thing to help.
      const moreThan = (one: Result): string[] => {
        const needs = one.groups.map(({ need }) => need);
        const less = same.find(({ groups }) => groups.length < needs.length && groups.every(({ need }) => needs.includes(need)));
        return top.level !== POSSIBLE || less === undefined ? [] : needs.filter((need) => !less.groups.some((group) => group.need === need));
      };
      const more = [...same.flatMap(moreThan), ...others.flatMap(({ groups }) => groups.map(({ need }) => need))];
      const open = parts.filter(({ found }) => same.includes(found) || others.includes(found));
      const groups = mergeGroups(open.flatMap(({ found }) => found.groups)).map((group) => {
        const users = open.filter(({ found }) => found.groups.some(({ need }) => need === group.need));
        return users.length === open.length ? group : { ...group, onlyFor: unique(users.map(({ words }) => words)) };
      });
      const helped = helpful.map(({ found }) => found).filter(({ level }) => level > NO);
      // More than one effect of the line can help a skill. The best one is the answer for this skill.
      const skillAnswers = Object.fromEntries(helped.flatMap(({ skills: all }) => all).sort((a, b) => a.level - b.level).map(({ id, level }) => [id, ANSWERS[level]!]));
      const warning = harmful.length === 0 ? undefined : breaks !== undefined ? breaks : helpful.length === 0 ? "This line makes the build worse." : "A part of this line makes the build worse.";
      return {
        text,
        answer: ANSWERS[top.level]!,
        reason: reasonOf(top.level === NO ? failedReason(parts) : top.level === UNKNOWN ? top.why : [...same.filter((one) => moreThan(one).length === 0).flatMap(({ why }) => why), ...more.map((need) => `One more part of this line needs ${need}.`)]),
        subjects: unique(from.filter(({ level }) => level > NO).flatMap(({ subjects }) => subjects)),
        groups,
        ...(top.helps === undefined || top.level === NO ? {} : { helps: top.helps }),
        ...(warning === undefined ? {} : { warning }),
        ...(helped.length === 0 ? {} : { about: { names: unique(helped.flatMap(({ names }) => names)), skills: skillAnswers } }),
      };
    };
    const made = withoutOwn(text, make);
    lines.set(text, made);
    return made;
  };

  /** A line that only harms the build does not make the node good. */
  const answerOf = (all: readonly LineAnswer[]): AnswerId | null => {
    const good = all.filter(({ text }) => reading(text).effects.some(({ harm }) => harm !== true) || reading(text).unknown !== undefined);
    const ranks = (good.length > 0 ? good : all).flatMap(({ answer }) => (answer === null ? [] : [ANSWERS.indexOf(answer)]));
    return ranks.length === 0 ? null : ANSWERS[Math.max(...ranks)]!;
  };
  const node = ({ id, name, stats, options = [] }: MatchNode): NodeAnswer => {
    const own = stats.map(line);
    const choices = options.map((option) => { const all = option.stats.map(line); return { id: option.id, name: option.name, answer: answerOf(all), lines: all }; });
    return { id, name, answer: answerOf([...own, ...choices.flatMap((option) => option.lines)]), lines: own, options: choices };
  };
  const state = (id: string): ReturnType<TreeMatch["state"]> => { const { level, why, groups, needsSkill } = stateResult(id, null); return { answer: needsSkill ? null : ANSWERS[level]!, reason: why.map(sentence).join(" "), ways: groups.flatMap(({ ways }) => ways) }; };
  const moreWays: TreeMatch["moreWays"] = {
    line: (text) => line(text).answer !== ANSWERS[SOMETIMES] ? [] : withoutOwn(text, () => mergeGroups(reading(text).effects.filter(({ harm }) => harm !== true).flatMap((effect) => {
      const users = onSkills(effect) || effect.needs.length > 0 ? skills.filter((one) => forSkill(effect, one, NOTHING).level === SOMETIMES) : [null];
      return users.flatMap((one) => effect.states.filter((need) => !need.not && stateNeedResult(need, one, NOTHING).level === SOMETIMES).flatMap(({ any }): WayGroup[] => {
        const found = any.map((id) => ({ name: STATES[id]!.name, ways: allWays(id, one) })).filter(({ ways }) => ways.length > 0);
        return found.length === 0 ? [] : [{ need: orList(found.map(({ name }) => name)), ways: sortWays(found.flatMap(({ ways }) => ways)) }];
      }));
    }))),
    state: (id) => (stateResult(id, null).level >= SOMETIMES ? allWays(id, null) : []),
  };

  return { suggestion, set, line, node, state, moreWays };
}

/**
 * Can a lock of this node change an answer? Only an effect that gives, takes away or changes something acts on other lines.
 * A page uses it to keep the answers after a lock of a different node.
 */
export const lockChangesAnswers = ({ texts }: Pick<EffectsData, "texts">, { stats }: Pick<MatchNode, "stats">): boolean =>
  stats.some((text) => texts[text]?.effects.some(({ gives, removes, replaces, full, limits, alsoUses, changes }) => [gives, removes, replaces, full, limits, alsoUses, changes].some((one) => one !== undefined)));

/** The states with this name, for a preference such as "Low Life" (decision 11). A state can have more names, for example "Ambushing". */
export function statesWithName(name: string): string[] {
  const found = Object.entries(STATES).flatMap(([id, state]) => ([state.name, ...(state.preferences ?? [])].some((one) => nameKey(one) === nameKey(name)) ? [id] : []));
  // A state that comes only from other states of this list has the same answer and the same ways.
  return found.filter((id) => { const { ways } = STATES[id]!; return ways.length === 0 || !ways.every((way) => way.kind === "state" && found.includes(way.id)); });
}
