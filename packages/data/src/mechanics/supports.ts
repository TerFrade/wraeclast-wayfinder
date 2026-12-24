// The rules for the support gems of a set of skills. Pure functions with no file access. load-supports.ts reads the data.
// Each check answers "yes", "no" or "not known" for one game rule. A "yes" is only for that rule and never says that a build is valid.
// The engine reports. It does not remove a support and does not select a different one.
// The numbers of the game rules come from the mechanics library.

import {
  AILMENTS, ALSO_CAUSES, DAMAGE_TYPES, OWN_CHANCE, REVIEWED_CAUSES, STOPS, ailmentFacts, statValues,
  type Ailment, type AilmentFact, type DamageType, type ReviewedCauses, type SkillChange, type SkillFacts, type SkillInput, type SkillPart, type State,
} from "./ailments.js";
import { mechanicRule } from "./library.js";
import {
  DAMAGE_CHANGE_DECISIONS, GLOBAL_BENEFIT_DECISIONS, OBTAIN_DECISIONS, TEXT_LIMIT_DECISIONS,
  type DamageChangeDecision, type EvidenceLabel, type GlobalBenefitDecision, type ObtainDecision, type SupportChange,
} from "./support-decisions.js";

export const MAX_SUPPORTS = 5;
export const ATTRIBUTES = ["Strength", "Dexterity", "Intelligence"] as const;
export type Attribute = (typeof ATTRIBUTES)[number];

/** One answer with its reason, its evidence label and its source. */
export interface Answer {
  state: State;
  reason: string;
  label: EvidenceLabel;
  source: string;
}

export interface SupportRecord {
  id: string;
  name: string;
  /** The granted skill with the type rules and the stats. */
  partId: string;
  /** Expressions in postfix form. Empty: the support allows all types, or excludes none. */
  allowedTypes: readonly string[];
  excludedTypes: readonly string[];
  addedTypes: readonly string[];
  addedMinionTypes: readonly string[];
  /** Can the types of the Minions of a skill let this support in? */
  minions: Answer;
  /** null: no source has a record. An empty list: a source has a record that names no category. */
  categories: { names: readonly string[]; label: EvidenceLabel; source: string } | null;
  isLineage: boolean;
  /** "w": no attribute color. */
  color: string;
  craftingLevel: number;
  /** The weight of each attribute in the data. It is not the requirement. */
  weights: Readonly<Record<Attribute, number>>;
  /** The highest value of each stat. */
  stats: ReadonlyMap<string, number>;
  /** The support text and the stat texts, without link marks. */
  texts: readonly string[];
}

export interface TypedPart {
  id: string;
  /** null: the data does not give the types. */
  types: readonly string[] | null;
  /** The types of the skills of the Minions. Empty: the part has no such list. */
  minionTypes: readonly string[];
}
export interface TypedSkill {
  id: string;
  name: string;
  parts: readonly TypedPart[];
}

const VERIFIED = "VERIFIED DATA";
const COMMUNITY = "COMMUNITY EVIDENCE";
const UNVERIFIED = "UNVERIFIED";
const allOf = (states: readonly State[]): State => (states.includes("no") ? "no" : states.includes("not known") ? "not known" : "yes");
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const list = (words: readonly string[]): string => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);
const count = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

// ---- The type rule ----

/** The values that stay on the stack of a postfix expression. A fault in the expression is an error and never a "no". */
export function typeStack(expression: readonly string[], types: ReadonlySet<string>): boolean[] {
  const stack: boolean[] = [];
  const take = (): boolean => {
    const value = stack.pop();
    if (value === undefined) throw new Error(`The type expression "${expression.join(" ")}" is not valid: an operator has no value.`);
    return value;
  };
  for (const word of expression) {
    if (word === "NOT") stack.push(!take());
    else if (word === "AND" || word === "OR") {
      const [b, a] = [take(), take()];
      stack.push(word === "AND" ? a && b : a || b);
    } else stack.push(types.has(word));
  }
  return stack;
}

type TypeRule = Pick<SupportRecord, "allowedTypes" | "excludedTypes">;

/** If more than one value stays on the stack, one true value is sufficient. */
export function passesTypes({ allowedTypes, excludedTypes }: TypeRule, types: ReadonlySet<string>): boolean {
  return !typeStack(excludedTypes, types).includes(true) && (allowedTypes.length === 0 || typeStack(allowedTypes, types).includes(true));
}

// ---- Can support ----

type OrderSupport = TypeRule & Pick<SupportRecord, "id" | "addedTypes" | "addedMinionTypes"> & { minions: Pick<Answer, "state"> };

export interface SupportedPart {
  id: string;
  /** The support passes only with the types of the Minions. The hits of the skill itself are not supported. */
  onlyMinions: boolean;
}

export interface SetResult {
  state: State;
  /** For "yes": the first order in alphabetical order of the support IDs. */
  order: readonly string[];
  /** For "yes": the parts that each support supports at the end of this order. */
  parts: ReadonlyMap<string, readonly SupportedPart[]>;
  /** For "yes": more parts that a support can reach through the Minions. The data does not say if it does. */
  possibleMinionParts: ReadonlyMap<string, readonly string[]>;
}

const orders = <T>(items: readonly T[]): T[][] => (items.length === 0 ? [[]] : items.flatMap((item, n) => orders(items.filter((_other, m) => m !== n)).map((rest) => [item, ...rest])));

/** The model for one answer to each open question about the Minions. "minionsCount" says if the types of the Minions can let the support in. */
function setWith(parts: readonly TypedPart[], sorted: readonly OrderSupport[], minionsCount: (support: OrderSupport) => boolean): Omit<SetResult, "possibleMinionParts"> {
  /** The answer of one support for one part, with the types that the supports in "from" added to the part. */
  const support = (one: OrderSupport, part: TypedPart, from: readonly OrderSupport[]): SupportedPart | null => {
    if (part.types === null) return null;
    const own = [...part.types, ...from.flatMap(({ addedTypes }) => addedTypes)];
    if (passesTypes(one, new Set(own))) return { id: part.id, onlyMinions: false };
    if (part.minionTypes.length === 0 || !minionsCount(one)) return null;
    const all = new Set([...own, ...part.minionTypes, ...from.flatMap(({ addedMinionTypes }) => addedMinionTypes)]);
    return passesTypes(one, all) ? { id: part.id, onlyMinions: true } : null;
  };
  let withOwnTypes = false;
  for (const order of orders(sorted)) {
    const supporters = parts.map((): OrderSupport[] => []);
    // Step 1: the game tests each support when the player puts it in a socket. It does not test the support against its own types.
    const passed = order.every((one) => {
      const here = parts.flatMap((part, n) => (support(one, part, supporters[n]!) === null ? [] : [n]));
      for (const n of here) supporters[n]!.push(one);
      return here.length > 0;
    });
    if (!passed) continue;
    // Step 2: each support must also pass with the types that all other supports added.
    const atEnd = (one: OrderSupport, withOwn: boolean): SupportedPart[] =>
      parts.flatMap((part, n) => (supporters[n]!.includes(one) ? (support(one, part, supporters[n]!.filter((other) => withOwn || other !== one)) ?? []) : []));
    const end = order.map((one) => [one.id, atEnd(one, false)] as const);
    if (end.every(([, found]) => found.length > 0)) return { state: "yes", order: order.map(({ id }) => id), parts: new Map(end) };
    withOwnTypes ||= order.every((one) => atEnd(one, true).length > 0);
  }
  const unknownPart = parts.length === 0 || parts.some(({ types }) => types === null);
  return { state: withOwnTypes || unknownPart ? "not known" : "no", order: [], parts: new Map() };
}

/** Can the skill have all these supports at the same time? The function tests all orders. The order of the input has no effect. */
export function canSupportSet(parts: readonly TypedPart[], supports: readonly OrderSupport[]): SetResult {
  const sorted = [...new Map(supports.map((one) => [one.id, one])).values()].sort((a, b) => byText(a.id, b.id));
  if (sorted.length > MAX_SUPPORTS) throw new Error(`A skill can have ${MAX_SUPPORTS} supports or fewer, not ${sorted.length}.`);
  // The data does not say if the Minion types let these supports in. The answer is sure only if it is the same for each case.
  const open = sorted.filter(({ minions }) => minions.state === "not known");
  const cases = Array.from({ length: 2 ** open.length }, (_, bits) =>
    setWith(parts, sorted, (one) => one.minions.state === "yes" || (one.minions.state === "not known" && (bits & (1 << open.indexOf(one))) !== 0)),
  );
  // Case 0 uses none of the open answers.
  const [first] = cases as [(typeof cases)[number], ...typeof cases];
  if (!cases.every(({ state }) => state === first.state)) return { state: "not known", order: [], parts: new Map(), possibleMinionParts: new Map() };
  const possible = sorted.flatMap(({ id }) => {
    const more = new Set(cases.flatMap((one) => (one.parts.get(id) ?? []).filter(({ onlyMinions }) => onlyMinions).map((part) => part.id)));
    const found = [...more].filter((part) => !first.parts.get(id)?.some((one) => one.id === part));
    return found.length > 0 ? [[id, found] as const] : [];
  });
  return { ...first, possibleMinionParts: new Map(possible) };
}

export interface SupportHelp {
  id: string;
  alone: State;
  /** Alone it can support the skill, but not together with these supports. */
  stoppedBy: readonly string[];
  /** Alone it cannot support the skill, but it can together with one of these supports. */
  letInBy: readonly string[];
}

/** A help text for a "no". The answer for the set is the rule. */
function helpFor(parts: readonly TypedPart[], supports: readonly SupportRecord[]): SupportHelp[] {
  return supports.map((one) => {
    const alone = canSupportSet(parts, [one]).state;
    const others = supports.filter(({ id }) => id !== one.id).map((other) => ({ id: other.id, state: canSupportSet(parts, [one, other]).state, alone: canSupportSet(parts, [other]).state }));
    return {
      id: one.id,
      alone,
      stoppedBy: alone === "no" ? [] : others.filter((other) => other.state === "no" && other.alone !== "no").map(({ id }) => id),
      letInBy: alone === "no" ? others.filter(({ state }) => state === "yes").map(({ id }) => id) : [],
    };
  });
}

// ---- The checks ----

export const RULES = ["Can support", "Category", "Sockets", "Lineage copy", "Global benefit copy", "Kalguuran limit", "Attribute requirement", "Can be obtained"] as const;
export type RuleName = (typeof RULES)[number];

export interface Check extends Answer {
  rule: RuleName;
  /** null: the check is for all skills together, or for one support. */
  skillId: string | null;
  /** The supports that the answer names. */
  supportIds: readonly string[];
}

export interface CanSupportCheck extends Check {
  rule: "Can support";
  set: SetResult;
  /** Only for "no". */
  help: readonly SupportHelp[];
}

export interface SkillSetup {
  skill: TypedSkill;
  supports: readonly SupportRecord[];
  /** The number of support sockets, 0 to 5. */
  sockets?: number;
  /** The weapon type IDs that the player uses for the skill. Without them, the text of some supports stays "not known". */
  weapons?: readonly string[];
}

export type Character = { level?: number } & Partial<Record<Attribute, number>>;

const TYPE_SOURCE = "data/skills.json: the types of the skill and the type rules of the supports";
const unique = (supports: readonly SupportRecord[]): SupportRecord[] => [...new Map(supports.map((one) => [one.id, one])).values()].sort((a, b) => byText(a.id, b.id));
const nameOf = (supports: readonly SupportRecord[], id: string): string => supports.find((one) => one.id === id)!.name;

/** The supports of the set whose answer about the Minions changes the result of the set. */
function dependOnMinions(parts: readonly TypedPart[], supports: readonly SupportRecord[]): SupportRecord[] {
  const withAnswer = (one: SupportRecord, state: State): State => canSupportSet(parts, supports.map((other) => (other === one ? { ...one, minions: { state } } : other))).state;
  return supports.filter((one) => one.minions.state !== "yes" && withAnswer(one, "no") !== withAnswer(one, "yes"));
}

interface TextLimit {
  supportId: string;
  name: string;
  state: "no" | "not known";
  reason: string;
}

/** The supports whose types fit, but whose text asks for more than the types and the weapons show. */
function limitedByText(skill: TypedSkill, set: SetResult, weapons: readonly string[]): readonly TextLimit[] {
  // The types that let the support in are also the types that can prove its text: of the skill, or of its Minions.
  const typesOf = ({ id, onlyMinions }: SupportedPart): readonly string[] => { const part = skill.parts.find((one) => one.id === id)!; return (onlyMinions ? part.minionTypes : part.types) ?? []; };
  return TEXT_LIMIT_DECISIONS.flatMap(({ supportId, name, provenBy, weapons: allowed, reason }): TextLimit[] => {
    const parts = set.parts.get(supportId);
    if (parts === undefined || parts.some((part) => provenBy !== undefined && typesOf(part).includes(provenBy))) return [];
    if (allowed === undefined || weapons.length === 0) return [{ supportId, name, state: "not known", reason }];
    const wrong = weapons.filter((weapon) => !allowed.includes(weapon));
    if (wrong.length === 0) return [];
    return [{ supportId, name, state: wrong.length === weapons.length ? "no" : "not known", reason: `${reason} These given weapons do not fit: ${list(wrong)}.` }];
  });
}

export function canSupport(skill: TypedSkill, supports: readonly SupportRecord[], weapons: readonly string[] = []): CanSupportCheck {
  const ones = unique(supports);
  const set = canSupportSet(skill.parts, ones);
  const names = (ids: readonly string[]): string => list(ids.map((id) => nameOf(ones, id)));
  const base = { rule: "Can support" as const, skillId: skill.id, set, source: TYPE_SOURCE };
  if (ones.length === 0) return { ...base, state: "yes", label: VERIFIED, reason: "The skill has no support.", supportIds: [], help: [] };
  if (set.state === "yes") {
    const limits = limitedByText(skill, set, weapons);
    const state = allOf(limits.map((limit) => limit.state));
    const limited = limits.filter((limit) => limit.state === state);
    if (limited.length > 0) return { ...base, state, label: state === "no" ? VERIFIED : UNVERIFIED, reason: `The types of the skill fit. ${limited.map(({ name, reason }) => `${name}: ${reason}`).join(" ")}`, supportIds: limited.map(({ supportId }) => supportId), help: [] };
    const byMinions = ones.filter(({ id }) => set.parts.get(id)!.every(({ onlyMinions }) => onlyMinions));
    const order = ones.length > 1 ? ` Order: ${set.order.map((id) => nameOf(ones, id)).join(", then ")}.` : "";
    const parts = new Set([...set.parts.values()].flat().map(({ id }) => id));
    const where = skill.parts.length > 1 ? ` ${ones.map(({ id, name }) => `${name} supports ${list(set.parts.get(id)!.map((part) => part.id))}.`).join(" ")}` : ` Part: ${list([...parts])}.`;
    const minions = byMinions.length > 0 ? ` ${names(byMinions.map(({ id }) => id))}: only for the Minions. Path of Building has no mark against this.` : "";
    return { ...base, state: "yes", label: byMinions.length > 0 ? COMMUNITY : VERIFIED, reason: `The types of the skill fit.${order}${where}${minions}`, supportIds: ones.map(({ id }) => id), help: [] };
  }
  if (set.state === "not known") {
    const open = dependOnMinions(skill.parts, ones).filter(({ minions }) => minions.state === "not known");
    const noTypes = skill.parts.length === 0 || skill.parts.some(({ types }) => types === null);
    const why = open.length > 0
      ? open.map(({ name, minions }) => `${name} needs the types of the Minions. ${minions.reason}`).join(" ")
      : noTypes
        ? "The data does not give the types of each part of the skill."
        : "The result depends on when the game tests the types that a support adds itself. The data does not show this.";
    return { ...base, state: "not known", label: UNVERIFIED, reason: why, supportIds: open.length > 0 ? open.map(({ id }) => id) : ones.map(({ id }) => id), help: [] };
  }
  const help = helpFor(skill.parts, ones);
  const lines = help.flatMap(({ id, alone, stoppedBy, letInBy }) => {
    const name = nameOf(ones, id);
    const [minion] = dependOnMinions(skill.parts, ones.filter((one) => one.id === id));
    if (stoppedBy.length > 0) return [`${name} ${canSupport(skill, ones.filter((one) => one.id === id), weapons).state === "yes" ? "can support the skill alone, but not" : "cannot support the skill"} with ${names(stoppedBy)}.`];
    if (letInBy.length > 0) return [`${name} cannot support the skill alone, but its types fit with ${names(letInBy)}.`];
    if (minion !== undefined) return [`${name} needs the types of the Minions. ${minion.minions.reason}`];
    return alone === "no" ? [`${name} cannot support the skill: its types do not fit.`] : [];
  });
  const named = help.filter(({ alone, stoppedBy }) => alone === "no" || stoppedBy.length > 0).map(({ id }) => id);
  return { ...base, state: "no", label: VERIFIED, reason: lines.length > 0 ? lines.join(" ") : "Each support can support the skill alone, but no order lets all of them in.", supportIds: named.length > 0 ? named : ones.map(({ id }) => id), help };
}

/** One pair in one skill. */
export function categoryOfPair(a: SupportRecord, b: SupportRecord): Answer {
  const source = "Gems.json of Path of Building: gemFamily. Rule: keyword SupportGemCategory";
  if (a.id === b.id) return { state: "no", label: VERIFIED, source: "Rule: keyword SupportGemCategory", reason: `${a.name} is in the skill two times.` };
  const missing = [a, b].filter(({ categories }) => categories === null);
  if (missing.length > 0) return { state: "not known", label: UNVERIFIED, source, reason: `No source gives the category of ${list(missing.map(({ name }) => name))}.` };
  const shared = a.categories!.names.filter((name) => b.categories!.names.includes(name));
  const weak = [a, b].filter(({ categories }) => categories!.label !== VERIFIED);
  const label = weak.length > 0 ? COMMUNITY : VERIFIED;
  const from = weak.length > 0 ? [...new Set(weak.map(({ categories }) => categories!.source))].join("; ") : source;
  if (shared.length > 0) return { state: "no", label, source: from, reason: `${a.name} and ${b.name} have the same category: ${list(shared)}.` };
  const without = [a, b].filter(({ categories }) => categories!.names.length === 0);
  return { state: "yes", label, source: from, reason: without.length > 0 ? `The sources name no category for ${list(without.map(({ name }) => name))}.` : `${a.name} and ${b.name} have no category in common.` };
}

const weakest = (answers: readonly Answer[]): EvidenceLabel => (answers.some(({ label }) => label === UNVERIFIED) ? UNVERIFIED : answers.some(({ label }) => label === COMMUNITY) ? COMMUNITY : VERIFIED);

function categoryCheck({ skill, supports }: SkillSetup): Check {
  const sorted = [...supports].sort((a, b) => byText(a.id, b.id));
  const pairs = sorted.flatMap((a, n) => sorted.slice(n + 1).map((b) => ({ ids: [a.id, b.id], answer: categoryOfPair(a, b) })));
  const state = allOf(pairs.map(({ answer }) => answer.state));
  const named = pairs.filter(({ answer }) => answer.state === state);
  const answers = named.map(({ answer }) => answer);
  const special = answers.filter(({ label }) => label !== VERIFIED);
  return {
    rule: "Category", skillId: skill.id, state, label: weakest(answers),
    reason: pairs.length === 0 ? "The skill has no pair of supports." : state === "yes" ? ["No two supports share a category.", ...new Set(special.map(({ reason }) => reason))].join(" ") : [...new Set(answers.map(({ reason }) => reason))].join(" "),
    source: [...new Set((special.length > 0 ? special : answers).map(({ source }) => source))].join("; ") || "Rule: keyword SupportGemCategory",
    supportIds: state === "yes" ? [] : [...new Set(named.flatMap(({ ids }) => ids))],
  };
}

/** A currency item that gives a skill gem this number of support sockets (data/base_items.json). */
export const SOCKET_ORBS: Readonly<Record<number, string>> = { 3: "Lesser Jeweller's Orb", 4: "Greater Jeweller's Orb", 5: "Perfect Jeweller's Orb" };
const FIRST_SOCKETS = 2;

function socketCheck({ skill, supports, sockets }: SkillSetup): Check {
  const needs = supports.length;
  const orb = SOCKET_ORBS[needs];
  const how = orb === undefined ? `A skill starts with ${FIRST_SOCKETS} support sockets (COMMUNITY EVIDENCE).` : `For ${needs} support sockets the skill needs a ${orb}.`;
  const base = { rule: "Sockets" as const, skillId: skill.id, supportIds: [], source: "data/base_items.json: Lesser, Greater and Perfect Jeweller's Orb" };
  if (sockets === undefined) return { ...base, state: "not known", label: UNVERIFIED, reason: `The skill has ${count(needs, "support")}. The number of support sockets is not given. ${how}` };
  const reason = `The skill has ${count(needs, "support")} and ${count(sockets, "support socket")}.`;
  return needs > sockets ? { ...base, state: "no", label: VERIFIED, reason: `${reason} ${how}` } : { ...base, state: "yes", label: VERIFIED, reason };
}

interface Use {
  /** The place of the setup in the input. The player can use the same skill two times. */
  place: number;
  skill: TypedSkill;
  support: SupportRecord;
}
const usesOf = (setups: readonly SkillSetup[]): Use[] => setups.flatMap(({ skill, supports }, place) => supports.map((support) => ({ place, skill, support })));
/** Each support with the number of its uses in all skills and the names of these skills. */
const copiesOf = (uses: readonly Use[]): { support: SupportRecord; copies: number; skills: string[]; skillCount: number }[] =>
  unique(uses.map(({ support }) => support)).map((support) => {
    const found = uses.filter((use) => use.support.id === support.id);
    return { support, copies: found.length, skills: [...new Set(found.map(({ skill }) => skill.name))].sort(byText), skillCount: new Set(found.map(({ place }) => place)).size };
  });

function lineageCheck(uses: readonly Use[]): Check {
  const limit = mechanicRule("lineage-limit").values[0]!.value;
  const lineage = copiesOf(uses).filter(({ support }) => support.isLineage);
  const over = lineage.filter(({ copies }) => copies > limit);
  return {
    rule: "Lineage copy", skillId: null, label: VERIFIED, source: "Keyword LineageSupports; data/skill_gems.json: is_lineage",
    state: over.length > 0 ? "no" : "yes",
    reason: over.length > 0
      ? over.map(({ support, copies, skills }) => `${support.name} is a lineage support and is used ${copies} times (${list(skills)}). The limit is ${limit}.`).join(" ")
      : lineage.length === 0 ? "There is no lineage support." : `Each lineage support is used ${limit} time.`,
    supportIds: over.map(({ support }) => support.id),
  };
}

function globalBenefitCheck(uses: readonly Use[], decisions: readonly GlobalBenefitDecision[]): Check {
  const found = copiesOf(uses).filter(({ skillCount }) => skillCount > 1).map((item) => ({ ...item, entry: decisions.find(({ supportId }) => supportId === item.support.id) }));
  // A support with no entry is not a candidate: its types and its text name no benefit of an active persistent skill.
  const state = found.some(({ entry }) => entry?.decision === "yes") ? "no" : found.some(({ entry }) => entry?.decision === "not known") ? "not known" : "yes";
  const named = found.filter(({ entry }) => state !== "yes" && entry?.decision === (state === "no" ? "yes" : "not known"));
  return {
    rule: "Global benefit copy", skillId: null, state, label: state === "not known" ? UNVERIFIED : VERIFIED,
    source: "Keyword SupportGem; reviewed list of the global benefits",
    reason: named.length > 0
      ? named.map(({ support, skills, entry }) => `${support.name} is in more than one skill (${list(skills)}). ${entry!.reason}`).join(" ")
      : found.length === 0 ? "No support is in more than one skill." : `${list(found.map(({ support }) => support.name))}: in more than one skill, with no global benefit of an active persistent skill.`,
    supportIds: named.map(({ support }) => support.id),
  };
}

/** Kalguuran supports have no attribute color. Some lineage supports also have none, and it is not known if they count. */
export const isKalguuran = ({ isLineage, color }: Pick<SupportRecord, "isLineage" | "color">): State => (color !== "w" ? "no" : isLineage ? "not known" : "yes");

/** The number of Kalguuran supports that this character level permits. */
export function kalguuranLimit(level: number): number {
  return Math.max(...mechanicRule("kalguuran-limit").values.filter(({ fromLevel }) => fromLevel! <= level).map(({ value }) => value));
}

function kalguuranCheck(uses: readonly Use[], level: number | undefined): Check {
  const of = (state: State): SupportRecord[] => uses.map(({ support }) => support).filter((support) => isKalguuran(support) === state);
  const [sure, open] = [of("yes"), of("not known")];
  const [low, high] = [sure.length, sure.length + open.length];
  const limits = mechanicRule("kalguuran-limit").values.map(({ value }) => value);
  // Without a level, only the lowest and the highest limit can settle the answer.
  const [least, most] = level === undefined ? [Math.min(...limits), Math.max(...limits)] : [kalguuranLimit(level), kalguuranLimit(level)];
  const state: State = high <= least ? "yes" : low > most ? "no" : "not known";
  const openText = open.length === 0 ? "" : ` It is not known if ${count(open.length, "lineage support")} with no attribute color also count${open.length === 1 ? "s" : ""}: ${list(unique(open).map(({ name }) => name))}.`;
  const limitText = level === undefined ? ` The character level is not given. The limit is ${least} to ${most}.` : ` The limit at level ${level} is ${least}.`;
  return {
    rule: "Kalguuran limit", skillId: null, state,
    // The limit is verified. The list of the 7 supports comes from a data rule that poe2db agrees with.
    label: high === 0 ? VERIFIED : state === "not known" ? UNVERIFIED : COMMUNITY,
    source: "Keyword KalguuranSupportGemLimit; data rule: not lineage and no attribute color; https://poe2db.tw/us/Kalguuran_Gems, read on 2026-12-24",
    reason: high === 0 ? "There is no Kalguuran support." : `There ${low === 1 ? "is" : "are"} ${count(low, "Kalguuran support")}.${limitText}${openText}`,
    supportIds: state === "yes" ? [] : unique([...sure, ...open]).map(({ id }) => id),
  };
}

export interface RequirementTotal {
  total: number;
  /** A support with two attributes adds a value that is not known. */
  atLeast: boolean;
}

/** The attribute requirement of all supports together. Skill gems and equipment have separate requirements. */
export function requirementTotals(supports: readonly SupportRecord[]): Record<Attribute, RequirementTotal> {
  const each = mechanicRule("support-requirement").values[0]!.value;
  const totals = Object.fromEntries(ATTRIBUTES.map((attribute) => [attribute, { total: 0, atLeast: false }])) as Record<Attribute, RequirementTotal>;
  for (const { weights } of supports) {
    const used = ATTRIBUTES.filter((attribute) => weights[attribute] > 0);
    for (const attribute of used) {
      if (used.length === 1) totals[attribute].total += each;
      else totals[attribute].atLeast = true;
    }
  }
  return totals;
}

function requirementCheck(uses: readonly Use[], character: Character): Check {
  const supports = uses.map(({ support }) => support);
  const totals = requirementTotals(supports);
  const needed = ATTRIBUTES.filter((attribute) => totals[attribute].total > 0 || totals[attribute].atLeast);
  const text = needed.map((attribute) => `${totals[attribute].atLeast ? "at least " : ""}${totals[attribute].total} ${attribute}`);
  const states = needed.map((attribute): State => {
    const has = character[attribute];
    if (has === undefined) return "not known";
    return has < totals[attribute].total ? "no" : totals[attribute].atLeast ? "not known" : "yes";
  });
  const state = allOf(states);
  const low = needed.filter((_attribute, n) => states[n] === "no");
  const notGiven = needed.filter((attribute) => character[attribute] === undefined);
  const twoAttributes = unique(supports.filter(({ weights }) => ATTRIBUTES.filter((attribute) => weights[attribute] > 0).length > 1));
  return {
    rule: "Attribute requirement", skillId: null, state,
    // The value for a lineage support comes from poe2db.
    label: state === "not known" ? UNVERIFIED : supports.some(({ isLineage }) => isLineage) ? COMMUNITY : VERIFIED,
    source: "Keyword SupportGemRequirements; data/skill_gems.json: requirement_weights",
    reason: [
      needed.length === 0 ? "The supports need no attribute." : `The supports need ${list(text)} in total.`,
      ...(low.length > 0 ? [`The character has ${list(low.map((attribute) => `${character[attribute]} ${attribute}`))}.`] : []),
      ...(notGiven.length > 0 ? [`The ${list(notGiven)} of the character ${notGiven.length === 1 ? "is" : "are"} not given.`] : []),
      ...(twoAttributes.length > 0 ? [`The requirement of ${list(twoAttributes.map(({ name }) => name))} is not known.`] : []),
    ].join(" "),
    supportIds: state === "not known" ? twoAttributes.map(({ id }) => id) : [],
  };
}

/** The patch notes are above the data. A later phase must not suggest a support with "no" or "not known" here. */
export function canBeObtained(support: Pick<SupportRecord, "id" | "craftingLevel" | "isLineage" | "color">, decisions: readonly ObtainDecision[] = OBTAIN_DECISIONS): Answer {
  const entry = decisions.find(({ supportId }) => supportId === support.id);
  if (entry !== undefined) {
    return { state: entry.decision, label: entry.decision === "no" ? VERIFIED : UNVERIFIED, reason: entry.reason, source: `Patch notes 1.0.0, ${entry.lines.length === 1 ? "line" : "lines"} ${list(entry.lines.map(String))}` };
  }
  if (support.craftingLevel > 0) return { state: "yes", label: VERIFIED, reason: `The crafting level is ${support.craftingLevel}.`, source: "data/skill_gems.json: crafting_level" };
  if (isKalguuran(support) === "yes") return { state: "yes", label: COMMUNITY, reason: "The player crafts a Kalguuran support from remnants.", source: "https://poe2db.tw/us/Support_Gems, read on 2026-12-24" };
  return { state: "not known", label: UNVERIFIED, reason: `The support has no crafting level. The data does not say where this ${support.isLineage ? "lineage support" : "support"} comes from.`, source: "data/skill_gems.json: crafting_level" };
}

export interface SetupResult {
  /** All checks together. A "yes" is only for these rules. */
  state: State;
  checks: readonly Check[];
}

const isWhole = (value: number, low: number, high: number): boolean => Number.isInteger(value) && value >= low && value <= high;

export function checkSetups(setups: readonly SkillSetup[], character: Character = {}, globalBenefits: readonly GlobalBenefitDecision[] = GLOBAL_BENEFIT_DECISIONS): SetupResult {
  for (const { skill, supports, sockets } of setups) {
    if (supports.length > MAX_SUPPORTS) throw new Error(`${skill.name} has ${supports.length} supports. The highest number is ${MAX_SUPPORTS}.`);
    if (sockets !== undefined && !isWhole(sockets, 0, MAX_SUPPORTS)) throw new Error(`The number of support sockets must be 0 to ${MAX_SUPPORTS}, not ${sockets}.`);
  }
  if (character.level !== undefined && !isWhole(character.level, 1, 100)) throw new Error(`The character level must be 1 to 100, not ${character.level}.`);
  for (const attribute of ATTRIBUTES) if (character[attribute] !== undefined && !isWhole(character[attribute], 0, Infinity)) throw new Error(`${attribute} must be a whole number of 0 or more, not ${character[attribute]}.`);
  const uses = usesOf(setups);
  const checks: Check[] = [
    ...setups.flatMap((setup) => [canSupport(setup.skill, setup.supports, setup.weapons), categoryCheck(setup), socketCheck(setup)]),
    lineageCheck(uses),
    globalBenefitCheck(uses, globalBenefits),
    kalguuranCheck(uses, character.level),
    requirementCheck(uses, character),
    ...unique(uses.map(({ support }) => support)).map((support): Check => {
      const answer = canBeObtained(support);
      return { ...answer, reason: `${support.name}: ${answer.reason}`, rule: "Can be obtained", skillId: null, supportIds: [support.id] };
    }),
  ];
  return { state: allOf(checks.map(({ state }) => state)), checks };
}

// ---- The ailments of a skill with its supports ----

const PLAIN_CHANGE = /^non_skill_base_(all|physical|lightning|fire|cold|chaos)_damage_%_to_(gain_as|convert_to)_(physical|lightning|fire|cold|chaos)$/;
const REMOVED_BY: Readonly<Record<string, readonly DamageType[]>> = { deal_no_elemental_damage: ["Lightning", "Fire", "Cold"], base_deal_no_chaos_damage: ["Chaos"] };
const typeName = (word: string): DamageType => DAMAGE_TYPES.find((type) => type.toLowerCase() === word)!;

/** The changes that a stat of a support says without a doubt. An empty list: this rule does not read the stat. */
export function changesOfStat(stat: string, value: number): SupportChange[] {
  if (value <= 0) return [];
  const plain = PLAIN_CHANGE.exec(stat);
  if (plain) return [{ kind: plain[2] === "convert_to" ? "convert" : "gain as extra", from: plain[1] === "all" ? "All" : typeName(plain[1]!), to: typeName(plain[3]!), percent: value, step: "other", condition: null }];
  const also = ALSO_CAUSES[stat];
  return [
    ...(REMOVED_BY[stat] ?? []).map((damage): SupportChange => ({ kind: "remove damage", damage, condition: null })),
    ...AILMENTS.filter((ailment) => STOPS[ailment].includes(stat)).map((ailment): SupportChange => ({ kind: "stop", ailment, condition: null })),
    ...(["Poison", "Bleeding"] as const).filter((ailment) => OWN_CHANCE[ailment].includes(stat)).map((ailment): SupportChange => ({ kind: "chance", ailment, condition: null })),
    ...(also === undefined ? [] : [{ kind: "also causes" as const, ...also, condition: null }]),
  ];
}

/** A stat that can change damage, stop an ailment or give a chance. Each one needs the rule changesOfStat or a decision in support-decisions.ts. */
const CAN_CHANGE = new RegExp([
  "(?:gain|added|convert).*(?:damage|might|volatility|rare_monster_mod|abyssal_modifier|archon)", "damage.*(?:_gain_as_|gained_as|gained|convert|_added_|%_ward_cost)", "(?:bleed|poison)_chance_is",
  "deal_no_", "damage_can_", "frozen_by", "never_(?:freeze|shock|ignite)", "cannot_(?:poison|cause_bleeding|inflict_elemental|ignite|shock|freeze|chill)",
  "base_chance_to_(?:poison|inflict_bleeding|freeze|shock|ignite|chill)", "always_(?:shock|ignite|freeze|chill|poison)", "ignite_for", "freeze_to_apply_chill",
  "chills_enemies", "(?:chilled|shocked|ignited)_ground.*(?:duration|on_leap)", "forged_in_flame_on", "instability_on", "shatter_fang", "incision_on_hit", "minions_deal_no", "are_hoarfrost",
].join("|"));
/**
 * "More damage", Guard, a cooldown or a triggered skill does not add a damage type. Electrocute, Impale and Pin are not in the list AILMENTS. The skills that a support triggers are not a part of this phase (C42).
 * The results are for the hits of the skill. The Thorns damage of the player (Barbs I to III, Crackling Barrier) is not included.
 */
const NO_NEW_DAMAGE = /_damage_\+%|_of_damage_taken|damage_\+%_final_against|^support_trigger_|_to_trigger_|_can_(?:electrocute|impale|pin)$/;

export function canChangeDamage(stat: string, value: number): boolean {
  // "100% less damage" is the same as "no damage".
  if (value <= -100 && /damage.*_\+%_final$/.test(stat)) return true;
  return CAN_CHANGE.test(stat) && !NO_NEW_DAMAGE.test(stat);
}

export interface FactsWithSupports {
  /** The answer of "Can support". */
  canSupport: CanSupportCheck;
  /** null: the answer of "Can support" is not "yes". */
  facts: SkillFacts | null;
}

const hasType = (types: readonly string[], wanted: readonly string[] | undefined): boolean => wanted === undefined || wanted.some((type) => types.includes(type));

interface Effect {
  supportId: string;
  needs: Ailment | undefined;
  /** null: the changes are sure. Else the reason why they are not known. */
  unclear: string | null;
  changes: readonly SkillChange[];
}

/** The changes that can make a result of the Minions uncertain. */
const forMinions = (changes: readonly SupportChange[]): SupportChange[] => changes.flatMap((change) => (change.kind === "stop" || change.kind === "remove damage" ? [{ ...change, minionsOnly: true as const }] : []));

/** The changes of one support, with the parts of the skill that they apply to. */
function effectsOf(skill: SkillInput, support: SupportRecord, supported: readonly SupportedPart[], decisions: readonly DamageChangeDecision[], hasStat: (part: string, stats: readonly string[], inSets?: string) => boolean): Effect[] {
  // A support that passes only with the types of the Minions does not change the hits of the skill itself. Its stops can still apply to the Minions.
  const parts = supported.filter(({ onlyMinions }) => !onlyMinions).map(({ id }) => id);
  const minionParts = supported.filter(({ onlyMinions }) => onlyMinions).map(({ id }) => id);
  const decision = decisions.find(({ supportId }) => supportId === support.id);
  const typesOf = (id: string): readonly string[] => skill.parts.find((part) => part.id === id)?.entry.active_skill?.types ?? [];
  const on = (changes: readonly SupportChange[], ids: readonly string[]): SkillChange[] => (ids.length === 0 ? [] : changes.map((change) => ({ ...change, parts: ids }) as SkillChange));
  const plain = [...support.stats].filter(([stat]) => !decision?.stats.includes(stat)).flatMap(([stat, value]) => changesOfStat(stat, value));
  const base = { supportId: support.id, needs: decision?.needs };
  const effects: Effect[] = [{ ...base, needs: undefined, unclear: null, changes: [...on(plain, parts), ...on(forMinions(plain), minionParts)] }];
  if (decision !== undefined && decision.decision !== "no change") {
    // A Buff for all damage also reaches a blocked part, when a different part can meet the condition.
    const open = parts.filter((id) => hasType(typesOf(id), decision.metByTypes) && !hasStat(id, decision.blockedBy ?? [], decision.blockedSets));
    const reachesOthers = decision.reachesOtherParts === true && (parts.length === 0 || open.length > 0);
    const here = (reachesOthers ? parts : open).filter((id) => hasType(typesOf(id), decision.partTypes));
    effects.push({ ...base, unclear: decision.decision === "not known" ? decision.reason : null, changes: [...on(decision.changes, here), ...on(forMinions(decision.changes), minionParts)] });
    if (decision.possible !== undefined) effects.push({ ...base, unclear: decision.possible.reason, changes: on(decision.possible.changes, parts.filter((id) => hasType(typesOf(id), decision.partTypes))) });
    const elsewhere = skill.parts.map(({ id }) => id).filter((id) => !parts.includes(id) && hasType(typesOf(id), decision.partTypes));
    if (reachesOthers) effects.push({ ...base, unclear: `${support.name} does not support this part of the skill. The data does not show if its effect also applies there.`, changes: on(decision.changes, elsewhere) });
  }
  return effects.filter(({ changes }) => changes.length > 0);
}

/** The facts when exactly these effects are true. An effect that needs an ailment counts only when the skill causes it without this effect. "enough": the states that count as a cause. */
function factsOf(skill: SkillInput, effects: readonly Effect[], reviewed: ReviewedCauses, enough: readonly State[]): SkillFacts {
  let active = effects.filter(({ needs }) => needs === undefined);
  for (;;) {
    const facts = ailmentFacts(skill, active.flatMap(({ changes }) => changes), reviewed);
    const next = effects.filter((effect) => active.includes(effect) || (effect.needs !== undefined && enough.includes(facts.ailments[effect.needs].state)));
    if (next.length === active.length) return facts;
    active = next;
  }
}

/**
 * What the skill causes with its supports. The supports must be able to support the skill together. If not, the function gives only the reason.
 * An effect that is not known makes a result "not known" when the result depends on it. "weapons" is the list of SkillSetup.
 */
export function factsWithSupports(skill: SkillInput, typed: TypedSkill, supports: readonly SupportRecord[], reviewed: ReviewedCauses = REVIEWED_CAUSES, decisions: readonly DamageChangeDecision[] = DAMAGE_CHANGE_DECISIONS, weapons: readonly string[] = []): FactsWithSupports {
  const check = canSupport(typed, supports, weapons);
  if (check.state !== "yes") return { canSupport: check, facts: null };
  const reaches = (id: string): SupportedPart[] => [...check.set.parts.get(id)!, ...(check.set.possibleMinionParts.get(id) ?? []).map((part) => ({ id: part, onlyMinions: true }))];
  /** Does a support of this part, or each stat set of the part itself, have one of these stats? "inSets": only the stat sets with this stat count. */
  const hasStat = (part: string, stats: readonly string[], inSets?: string): boolean => {
    const own = (skill.parts.find(({ id }) => id === part)?.entry.stat_sets ?? []).filter((statSet) => inSets === undefined || statValues(statSet).has(inSets));
    return stats.some((stat) =>
      supports.some((support) => support.stats.has(stat) && check.set.parts.get(support.id)!.some(({ id, onlyMinions }) => id === part && !onlyMinions))
      || (own.length > 0 && own.every((statSet) => statValues(statSet).has(stat))));
  };
  const effects = unique(supports).flatMap((support) => effectsOf(skill, support, reaches(support.id), decisions, hasStat));
  const sure = effects.filter(({ unclear }) => unclear === null);
  const open = effects.filter(({ unclear }) => unclear !== null);
  const casesFor = (enough: readonly State[]): SkillFacts[] =>
    Array.from({ length: 2 ** open.length }, (_, bits) => factsOf(skill, effects.filter((effect) => sure.includes(effect) || (bits & (1 << open.indexOf(effect))) !== 0), reviewed, enough));
  const strict = casesFor(["yes"]);
  const [first] = strict as [SkillFacts, ...SkillFacts[]];
  // An effect can need an ailment that is itself "not known".
  const all = effects.some(({ needs }) => needs !== undefined && first.ailments[needs].state === "not known") ? [...strict, ...casesFor(["yes", "not known"])] : strict;
  /** The first open effect that changes the result by itself. */
  const reasonFor = (stateOf: (facts: SkillFacts) => State): string =>
    (open.find((_effect, n) => stateOf(strict[1 << n]!) !== stateOf(first)) ?? open[0])?.unclear ?? "An effect of a support needs an ailment, and it is not known if the skill causes it.";
  const ailment = (name: Ailment): AilmentFact => {
    const stateOf = (facts: SkillFacts): State => facts.ailments[name].state;
    return all.every((facts) => stateOf(facts) === stateOf(first)) ? first.ailments[name] : { state: "not known", basis: "reviewed", parts: [], conditions: [], note: reasonFor(stateOf) };
  };
  return {
    canSupport: check,
    facts: {
      ailments: Object.fromEntries(AILMENTS.map((name) => [name, ailment(name)])) as SkillFacts["ailments"],
      parts: first.parts.map((part, n): SkillPart => ({
        ...part,
        hits: Object.fromEntries(DAMAGE_TYPES.map((type) => [type, all.every(({ parts }) => parts[n]!.hits[type].state === part.hits[type].state) ? part.hits[type] : { state: "not known", conditions: [] }])) as SkillPart["hits"],
      })),
    },
  };
}
