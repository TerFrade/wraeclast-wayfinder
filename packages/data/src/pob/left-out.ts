// The checks for effects that are missing in the values of Path of Building (PoB) (decision 8 of docs/phases/04.6-brief.md).
// Check 1: stats with no entry in the stat map of PoB. Check 2: texts that PoB does not understand. Check 3: the values with and without each support.
// Check 4 is an addition: the other parts of a skill in the pinned data, and the text of the skill.

import { REVIEWED_SUPPORTS } from "../guide/samples.js";
import { DAMAGE_TYPES, type DamageType, type HitRange } from "./expected.js";
import type { Effect, SetupResult, SetupValues } from "./format.js";
import type { Change, LineRule, Review } from "./reviewed.js";
import { REVIEWED_PARTS, REVIEWED_SKILL_TEXTS, REVIEWED_STATS, REVIEWED_SUPPORT_LINES } from "./reviewed.js";

/** The reviewed list. A test can give a list with one entry less. */
export interface ReviewedList {
  stats: Readonly<Record<string, Review>>;
  parts: Readonly<Record<string, Review>>;
  skillTexts: Readonly<Record<string, readonly (Review & { quote: string })[]>>;
  supportLines: Readonly<Record<string, LineRule>>;
}
export const REVIEWED_LIST: ReviewedList = { stats: REVIEWED_STATS, parts: REVIEWED_PARTS, skillTexts: REVIEWED_SKILL_TEXTS, supportLines: REVIEWED_SUPPORT_LINES };

export interface PobStat {
  skillId: string;
  stat: string;
  value: number;
  /** none: PoB has no entry. empty: the entry has no effect. */
  map: "none" | "empty";
}
export interface PobText {
  source: string;
  line: string;
}
export interface Findings {
  leftOut: SetupResult["leftOut"];
  accepted: SetupResult["accepted"];
}

const NOT_REVIEWED: Review = { answer: "missing", basis: "PoB source", reason: "The reviewed list has no entry for this effect." };

function reviewedLines(supportId: string): readonly string[] {
  const reviewed = REVIEWED_SUPPORTS.find((support) => support.supportId === supportId);
  return reviewed === undefined ? [] : [...reviewed.gains, ...reviewed.costs, ...reviewed.howItWorks];
}

export const noFindings = (): Findings => ({ leftOut: [], accepted: [] });

function add(findings: Findings, check: Effect["check"], source: string, effect: string, { answer, basis, reason }: Review): void {
  if (answer === "missing" || answer === "not known") findings.leftOut.push({ check, source, effect, answer, reason });
  else findings.accepted.push({ check, source, effect, answer, basis, reason });
}

export function checkStats(findings: Findings, stats: readonly PobStat[], list: ReviewedList): void {
  for (const { skillId, stat, value } of stats) add(findings, 1, skillId, `${stat} = ${value}`, list.stats[stat] ?? NOT_REVIEWED);
}

export function checkTexts(findings: Findings, texts: readonly PobText[]): void {
  for (const { source, line } of texts) add(findings, 2, source, line, { answer: "missing", basis: "PoB source", reason: "PoB does not understand the full line, so it does not use it." });
}

/**
 * Both file paths use this check. A lost passive has no effect in PoB, and PoB gives no error.
 * wrongAttributes: the attribute passives, and in an export also the passives with more than one effect. PoB reads no such effect from a .build file.
 */
export function checkLostPassives(findings: Findings, lost: { unknownPassives: readonly string[]; disconnectedPassives: readonly string[]; wrongAttributes: readonly string[] }): void {
  const lose = (effect: string, reason: string): void => add(findings, 2, "file passive", effect, { answer: "missing", basis: "PoB source", reason });
  for (const id of lost.unknownPassives) lose(id, "PoB does not know this passive.");
  for (const id of lost.disconnectedPassives) lose(id, "PoB does not allocate this passive.");
  for (const text of lost.wrongAttributes) lose(text, "PoB does not use the choice of the file for this passive, or the file has no choice.");
}

export interface FileSkill {
  id: string;
  /** false: PoB has no such skill, or it does not read it. */
  known: boolean;
  enabled: boolean;
  /** A text of the skill in the file that PoB does not read. */
  missingText?: { effect: string; reason: string } | undefined;
}

/**
 * Both file paths use this check. Check 1 reads only the stats of the selected skill, so each other skill needs an entry.
 * Each skill in the file gives at most one entry. engine.lua refuses a file with two copies of the selected skill.
 * adapter.ts names the supports that PoB does not know in a .build file.
 */
export function checkFileSkills(findings: Findings, selectedId: string, fileSkills: readonly FileSkill[]): void {
  for (const { id, known, enabled, missingText } of fileSkills) {
    const found = (effect: string, review: Review): void => add(findings, 2, `file skill ${id}`, effect, review);
    if (!enabled) found("all of the skill", { answer: "off", basis: "PoB source", reason: "The skill is off in the file." });
    else if (!known) found("all of the skill", { answer: "missing", basis: "PoB source", reason: "PoB does not read this skill." });
    else if (missingText !== undefined) found(missingText.effect, { answer: "missing", basis: "PoB source", reason: missingText.reason });
    else if (id !== selectedId) found("the effects on the selected skill", { answer: "not known", basis: "PoB source", reason: "Nobody checked if PoB includes the effects of this skill and its supports on the selected skill." });
  }
}

/** partIds: the other stat sets and the other granted skills of the gem or support. */
export function checkParts(findings: Findings, sourceId: string, partIds: readonly string[], list: ReviewedList): void {
  for (const id of partIds) add(findings, 4, sourceId, `part ${id}`, list.parts[id] ?? NOT_REVIEWED);
}

export function checkSkillText(findings: Findings, skillId: string, list: ReviewedList): void {
  const entries = list.skillTexts[skillId];
  if (entries === undefined) add(findings, 4, skillId, "the text of the skill", { ...NOT_REVIEWED, reason: "No person compared the text of the skill with PoB." });
  else for (const { quote, ...review } of entries) add(findings, 4, skillId, quote, review);
}

export type NumberValue = { [K in keyof SetupValues]: SetupValues[K] extends number | null ? K : never }[keyof SetupValues];

/** PoB rounds these values. The difference of a correct value can be up to: factor * share + fixed. */
const ROUNDING: Partial<Record<NumberValue, { share: number; fixed: number }>> = {
  // One game step is 0.033 seconds, and PoB rounds a time up to a full step.
  cooldown: { share: 0, fixed: 0.07 },
  duration: { share: 0, fixed: 0.07 },
  // PoB rounds the regeneration to 0.1, before and after the change (src/Modules/CalcDefence.lua).
  manaRegen: { share: 0, fixed: 0.11 },
};
// PoB rounds the factor of a length for the area down to 1%, and the length down to 0.1 metres.
const AREA_ROUNDING = { share: 0.01, fixed: 0.1 };

const close = (value: number, expected: number, tolerance: number): boolean => Math.abs(value - expected) <= tolerance + 1e-9;

/**
 * The cost with the rounding of PoB (src/Modules/CalcOffence.lua): first the cost multipliers of the supports together, rounded down to 4 digits,
 * then the cost rounded down, and then each "less Cost" rounded up. A cost each second has 2 digits before the multipliers.
 */
export function expectedCost(base: number, supports: readonly { id: string; costMultiplier: number }[], list: ReviewedList): number {
  const multiplier = supports.reduce((product, { costMultiplier }) => (product * costMultiplier) / 100, 1);
  const start = Math.floor((Math.round(base * 100) / 100) * (Math.floor(multiplier * 1e4 + 1e-6) / 1e4) + 1e-9);
  const less = supports.flatMap(({ id }) => reviewedLines(id).flatMap((line) => (list.supportLines[line]?.times ?? []).flatMap(([name, factor]) => (name === "manaCost" ? [factor] : []))));
  return less.reduce((cost, factor) => Math.ceil(cost * factor - 1e-9), start);
}

/** Compare the values with and without the support. cost: the exact cost with the support, if we know it. null: the change is as the text says. */
export function compareChange(change: Change, before: SetupValues, after: SetupValues, cost: number | null = null): string | null {
  for (const [name, factor] of change.times ?? []) {
    // A channelled skill has its cost each second and no cost for one use.
    const key = name === "manaCost" && (before.manaCost ?? 0) === 0 ? "manaCostPerSecond" : name;
    const [old, value] = [before[key], after[key]];
    if (old === null || value === null) return `PoB gives no value for ${key}`;
    if (name === "manaCost" && cost !== null) {
      if (!close(value, cost, 0)) return `${key} must be ${cost}, and PoB gives ${value}`;
      continue;
    }
    const expected = old * factor;
    // PoB rounds a cost down, before and after the support.
    const tolerance = name === "manaCost" ? 1 + factor : (ROUNDING[key]?.fixed ?? 0) + old * (ROUNDING[key]?.share ?? 0.005 * factor);
    if (!close(value, expected, tolerance)) return `${key} must change from ${old} to about ${expected.toFixed(3)}, and PoB gives ${value}`;
  }
  if (change.areaLength !== undefined) {
    const areas = (["primaryArea", "secondaryArea"] as const).filter((name) => before[name] !== null || after[name] !== null);
    if (areas.length === 0) return "PoB gives no value for the area";
    for (const name of areas) {
      const [old, value] = [before[name]?.metres ?? 0, after[name]?.metres ?? 0];
      const expected = old * change.areaLength;
      if (!close(value, expected, AREA_ROUNDING.fixed + old * AREA_ROUNDING.share)) return `${name} must change from ${old} to about ${expected.toFixed(3)} metres, and PoB gives ${value}`;
    }
  }
  if (change.equals !== undefined) {
    const [name, expected] = change.equals;
    const value = after[name];
    if (value === null || !close(value, expected, ROUNDING[name]?.fixed ?? 0)) return `${name} must be ${expected}, and PoB gives ${value ?? "no value"}`;
  }
  if (change.higher !== undefined) {
    const [old, value] = [before[change.higher], after[change.higher]];
    if (old === null || value === null || value <= old) return `${change.higher} must become higher, and PoB gives ${value ?? "no value"}`;
  }
  return null;
}

/** missing: a value is wrong. not known: the check cannot tell if a value is correct. */
export interface Problem {
  answer: "missing" | "not known";
  text: string;
}
const wrong = (text: string): Problem => ({ answer: "missing", text });
const notKnown = (text: string): Problem => ({ answer: "not known", text });

const factorOf = (rule: Change["hit"], type: DamageType): number => (rule?.[0].includes(type) === true ? rule[1] : 1);
const show = (value: number): string => String(Number(value.toFixed(3)));

/**
 * All damage changes of one support together. null: the hits, the damage over time and the Ignite are as the texts say.
 * A text about "Hits" must not change the damage over time. A text about all damage must change it.
 */
export function compareDamage(changes: readonly Change[], before: SetupValues, after: SetupValues, otherModifiers = false): Problem | null {
  const hit = compareHit(changes, before, after, otherModifiers);
  const problems = [hit === null ? null : wrong(hit), compareDamageOverTime(changes, before, after), compareIgnite(changes, before, after)].filter((problem) => problem !== null);
  if (problems.length === 0) return null;
  return { answer: problems.some(({ answer }) => answer === "missing") ? "missing" : "not known", text: problems.map(({ text }) => text).join(". Also, ") };
}

function compareDamageOverTime(changes: readonly Change[], before: SetupValues, after: SetupValues): Problem | null {
  const [old, value] = [before.damageOverTimeDps ?? 0, after.damageOverTimeDps ?? 0];
  if (old === 0 && value === 0) return null;
  const factors = DAMAGE_TYPES.map((type) => changes.reduce((product, { damage }) => product * factorOf(damage, type), 1));
  // PoB gives one value for all types.
  if (new Set(factors).size > 1 || changes.some(({ gain }) => gain !== undefined)) return notKnown("the damage over time has no value for each type, so the check cannot compare it");
  const expected = old * factors[0]!;
  if (close(value, expected, expected * 0.005)) return null;
  return wrong(factors[0] === 1 ? `damageOverTimeDps must stay ${show(old)}, and PoB gives ${show(value)}` : `damageOverTimeDps must change from ${show(old)} to about ${show(expected)}, and PoB gives ${show(value)}`);
}

/** An Ignite follows the Fire hit damage that causes it (data/keywords.json, Hit). We have no exact number, because its chance and its uptime also change. */
function compareIgnite(changes: readonly Change[], before: SetupValues, after: SetupValues): Problem | null {
  const [old, value] = [before.igniteDps ?? 0, after.igniteDps ?? 0];
  if (old === 0 && value === 0) return null;
  const changed = `igniteDps changes from ${show(old)} to ${show(value)}`;
  if (changes.some(({ gain }) => gain !== undefined)) return notKnown(`${changed}. The support adds damage, and the check has no expected value`);
  const factor = changes.reduce((product, { hit, damage }) => product * factorOf(hit, "fire") * factorOf(damage, "fire"), 1);
  if (factor === 1) {
    if (before.usesPerSecond !== after.usesPerSecond) return notKnown(`${changed}. The uses each second also change, and the check has no expected value`);
    return close(value, old, old * 0.005) ? null : wrong(`igniteDps must stay ${show(old)}, and PoB gives ${show(value)}`);
  }
  return (value - old) * (factor - 1) > 0 ? null : wrong(`igniteDps must become ${factor > 1 ? "higher" : "lower"} than ${show(old)}, and PoB gives ${show(value)}`);
}

/**
 * First the gained damage, and then the multipliers. null: the hit damage is as the texts say.
 * otherModifiers: the setup has passives and items. PoB rounds the product of all "more" values to 2 digits (src/Classes/ModDB.lua), before and after the support.
 */
export function compareHit(changes: readonly Change[], before: SetupValues, after: SetupValues, otherModifiers = false): string | null {
  const ranges = (values: SetupValues): HitRange[] => Object.values(values.hit ?? {}).filter((range) => range !== undefined);
  const total = ranges(before).reduce((sum, { min, max }) => ({ min: sum.min + min, max: sum.max + max }), { min: 0, max: 0 });
  if (total.max === 0) return "PoB gives no hit damage";
  for (const type of DAMAGE_TYPES) {
    const gained = changes.reduce((sum, { gain }) => sum + (gain?.[0] === type ? gain[1] / 100 : 0), 0);
    const factor = changes.reduce((product, { hit, damage }) => product * factorOf(hit, type) * factorOf(damage, type), 1);
    // PoB rounds each hit value to a whole number, before and after the support.
    const tolerance = 0.5 + 0.5 * (1 + gained) * factor;
    for (const end of ["min", "max"] as const) {
      const expected = ((before.hit?.[type]?.[end] ?? 0) + total[end] * gained) * factor;
      const value = after.hit?.[type]?.[end] ?? 0;
      if (!close(value, expected, tolerance + (otherModifiers ? expected * 0.01 : 0))) return `the ${end} ${type} hit must be about ${expected.toFixed(1)}, and PoB gives ${value}`;
    }
  }
  return null;
}

/** The value of a setup with one PoB setting that is off in the setup. */
export type WithSetting = (setting: NonNullable<LineRule["setting"]>) => Promise<SetupValues>;

export interface SupportRun {
  supportId: string;
  /** Percent, from the pinned data. */
  costMultiplier: number;
  /** The exact cost of the setup. null: the setup has passives and items, so the checks of the cost and the hits permit more rounding. */
  cost: number | null;
  /** The values of the setup without this support, and with it. */
  before: SetupValues;
  after: SetupValues;
  withSetting: WithSetting;
}

export async function checkSupport(findings: Findings, run: SupportRun, list: ReviewedList): Promise<void> {
  const { supportId, before, after, cost } = run;
  const judge = (effect: string, problem: Problem | null, accepted: Review): void =>
    add(findings, 3, supportId, effect, problem === null ? accepted : { answer: problem.answer, basis: "support on and off", reason: `${problem.text}.` });
  const change = (...args: Parameters<typeof compareChange>): Problem | null => {
    const problem = compareChange(...args);
    return problem === null ? null : wrong(problem);
  };
  const works: Review = { answer: "calculated in a different place", basis: "support on and off", reason: "" };

  if (!REVIEWED_SUPPORTS.some((support) => support.supportId === supportId)) return add(findings, 3, supportId, "the text of the support", { ...NOT_REVIEWED, reason: "No person compared the text of the support with PoB." });
  const rules = reviewedLines(supportId).map((line) => ({ line, rule: list.supportLines[line] }));
  // A setup shows the damage changes of all lines together.
  const damageRules = rules.flatMap(({ rule }) => (rule !== undefined && rule.setting === undefined && rule.review === undefined && (rule.hit ?? rule.damage ?? rule.gain) !== undefined ? [rule] : []));
  const damageProblem = compareDamage(damageRules, before, after, cost === null);
  if (damageRules.length === 0 && damageProblem !== null) judge("damage", damageProblem, works);

  for (const { line, rule } of rules) {
    if (rule === undefined) add(findings, 3, supportId, line, NOT_REVIEWED);
    else if (rule.review !== undefined) add(findings, 3, supportId, line, rule.review);
    else if (rule.setting !== undefined) {
      const changed = await run.withSetting(rule.setting);
      const problem = change(rule, after, changed) ?? compareDamage([rule], after, changed, cost === null);
      judge(line, problem, { answer: "off", basis: "support on and off", reason: `PoB has the setting ${rule.setting[0]}. It is off in this setup. The value changes correctly when it is on.` });
    } else {
      const problem = change(rule, before, after, cost) ?? (damageRules.includes(rule) ? damageProblem : null);
      // A correct change needs no entry in the result, because no effect is in doubt.
      if (problem !== null) judge(line, problem, works);
    }
    if (rule?.also !== undefined) add(findings, 3, supportId, line, rule.also);
  }
  if (run.costMultiplier !== 100) {
    const problem = change({ times: [["manaCost", run.costMultiplier / 100]] }, before, after, cost);
    if (problem !== null) judge(`Cost multiplier ${run.costMultiplier}%`, problem, works);
  }
}
