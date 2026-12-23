// The rules of the skill list: the groups, the filters, the search menu and the lines below the list.
// The scores, the order and the removed skills come from the engine. Nothing here changes the build.

import type { makeFilters } from "../../data/src/blueprint/filters.js";
import { skillRules } from "../../data/src/blueprint/skill-rules.js";
import { previewSkills, type PreviewData } from "../../data/src/preview/browser.js";
import { exclusiveSources } from "../../data/src/preview/character.js";
import { isAscendancyGem } from "../../data/src/rank/needs.js";
import type { Ranking, RankRow } from "../../data/src/rank/rank.js";
import { WEAPON_SOURCE_LABEL } from "../../data/src/rank/weapons.js";
import {
  additionalWeaponCheck,
  ascendancyFirst,
  isTextMatch,
  orderAdditionalSkills,
  type RuleGroup,
  type SkillOption,
} from "./additional-skills.js";
import { otherWarnings, ruleProblemText, ruleWarningLabel, type PreviewResult } from "./feedback.js";
import { noListMessage, ruleEffects, SUGGESTION_STEP, type RuleEffect } from "./suggestions.js";

const and = new Intl.ListFormat("en-GB");
const or = new Intl.ListFormat("en-GB", { type: "disjunction" });
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** The full ranking for the list. The selected additional skills stay in it. */
export const previewSkillList = (input: unknown, data: PreviewData) =>
  previewSkills(input, data, Math.max(1, data.objects.skills.length), { keepSelectedSkills: true });

/** The kinds of source that the player can filter. "all" is no filter. */
export const SOURCE_FILTERS = [
  { source: "all", label: "All sources" },
  { source: "gem", label: "Skill gems" },
  { source: "ascendancy", label: "Ascendancies" },
  { source: "item", label: "Items" },
  { source: "unknown", label: "Source unknown" },
] as const;
export type SourceFilter = (typeof SOURCE_FILTERS)[number]["source"];
export type SourceKind = Exclude<SourceFilter, "all">;

/** The source of one skill in a row and in the search menu. */
export const SOURCE_NAME: Record<SourceKind, string> = {
  gem: "Skill gem",
  ascendancy: "Ascendancy",
  item: "Item",
  unknown: "Source unknown",
};

/** The kind of source of one record. It agrees with the source in the label of the record (skill-labels.ts). */
export function sourceKind(skillId: string, data: Pick<PreviewData, "skillSources" | "rules">): SourceKind {
  const kind = data.skillSources.get(skillId)?.kind;
  if (kind === "gem" || kind === "ascendancy") return kind;
  if (kind === "unique-item" || kind === "base-item") return "item";
  if (isAscendancyGem(skillId)) return "ascendancy";
  return data.rules.itemSources.get(skillId)?.otherModifier ? "item" : "unknown";
}

export interface ListedSkill {
  id: string;
  /** The label that names one record. */
  label: string;
  /** The row of the engine. */
  row: RankRow;
  source: SourceKind;
  /** The skill is an additional skill of the build. */
  added: boolean;
  /** The ascendancies that can have the skill, when the selected one cannot. Empty when the player can add the skill. */
  needs: string[];
}

/** The ascendancies that a skill needs, when the build has a different one. Without an ascendancy in the build, no skill needs one. */
function otherAscendancies(skillId: string, { mapped }: Pick<PreviewResult, "mapped">, data: PreviewData): string[] {
  const { mode, resolvedName } = mapped.hard.ascendancy;
  if (mode !== "must_use" || resolvedName === null) return [];
  const names = (exclusiveSources(skillId, data) ?? []).map(({ ascendancy }) => ascendancy);
  return names.includes(resolvedName) ? [] : names;
}

const selectedIds = ({ mapped }: Pick<PreviewResult, "mapped">): Set<string> =>
  new Set([...mapped.hard.requiredSkills, ...mapped.inspiration.skills].flatMap(({ resolvedId }) => resolvedId ?? []));

/** The ascendancies in the row and in the search menu: "Needs Blood Mage". */
export const needsText = (needs: readonly string[]): string => `Needs ${or.format(needs)}`;

/** Each skill that the engine ranks, in the order of the engine. result comes from previewSkillList. */
export function listedSkills(
  result: PreviewResult,
  data: PreviewData,
  labels: ReadonlyMap<string, string>,
): ListedSkill[] {
  const added = selectedIds(result);
  return result.ranking.rows.map((row) => ({
    id: row.id,
    label: labels.get(row.id) ?? row.name,
    row,
    source: sourceKind(row.id, data),
    added: added.has(row.id),
    needs: otherAscendancies(row.id, result, data),
  }));
}

export interface ListFilters {
  /** The names of the preferences that each shown skill must match. */
  mechanics: readonly string[];
  source: SourceFilter;
  /** Show also the skills of other ascendancies. */
  otherAscendancies: boolean;
}

export const initialListFilters: ListFilters = { mechanics: [], source: "all", otherAscendancies: false };

const usedPreferences = ({ preferences }: Pick<Ranking, "preferences">) => preferences.filter(({ used }) => used);

/** The filters without the mechanics that are no longer a preference that can score. */
export function currentFilters(filters: ListFilters, ranking: Pick<Ranking, "preferences">): ListFilters {
  const names = new Set(usedPreferences(ranking).map(({ requestedName }) => requestedName));
  return { ...filters, mechanics: filters.mechanics.filter((mechanic) => names.has(mechanic)) };
}

export type GroupId = "full" | "strong" | "partial" | "none" | "must";

export interface SkillGroup {
  id: GroupId;
  title: string;
  /** All skills of the group, in the order of the engine. */
  skills: ListedSkill[];
  /** null in the group "must", which has no scores. */
  scores: { lowest: number; highest: number } | null;
  /** The group is open until the player changes that. */
  openAtStart: boolean;
}

const GROUP_ORDER: readonly GroupId[] = ["must", "full", "strong", "partial", "none"];

/** The group of one skill. maximum is the sum of the points of all preferences that can score, and used is their number. */
function groupOf({ score, matches }: RankRow, used: number, maximum: number): GroupId {
  if (used === 0) return "must";
  if (matches.length === used) return "full";
  if (score === null || score === 0) return "none";
  return score * 2 >= maximum ? "strong" : "partial";
}

/** The groups that have a skill. must holds the "Must" mechanics that the engine applied. */
export function skillGroups(
  skills: readonly ListedSkill[],
  ranking: Pick<Ranking, "preferences">,
  must: readonly string[],
): SkillGroup[] {
  const used = usedPreferences(ranking);
  if (used.length === 0 && must.length === 0) return [];
  const maximum = used.reduce((sum, { points }) => sum + points, 0);
  const titles: Record<GroupId, string> = {
    must: `Has ${and.format(must)}`,
    full: used.length === 1 ? `Has ${used[0]!.requestedName}` : `Matches all ${used.length}`,
    strong: "Strong match",
    partial: "Partial match",
    none:
      must.length > 0 ? `Has ${and.format(must)}, but nothing else that you like` : "No match, but you can add them",
  };
  return GROUP_ORDER.map((id) => ({
    id,
    skills: skills.filter(({ row }) => groupOf(row, used.length, maximum) === id),
  }))
    .filter((group) => group.skills.length > 0)
    .map(({ id, skills: members }, index) => {
      const scores = members.map(({ row }) => row.score ?? 0);
      return {
        id,
        title: titles[id],
        skills: members,
        scores: id === "must" ? null : { lowest: Math.min(...scores), highest: Math.max(...scores) },
        openAtStart: index < 2 && id !== "none",
      };
    });
}

/** The text after the title of a group: "14 skills · score 5 to 8". */
export function groupSummary({ skills, scores }: Pick<SkillGroup, "skills" | "scores">): string {
  const count = plural(skills.length, "skill", "skills");
  if (scores === null) return count;
  const { lowest, highest } = scores;
  return `${count} · score ${lowest === highest ? lowest : `${lowest} to ${highest}`}`;
}

/** The part of a group that the page shows. left is undefined when it shows all skills. */
export function groupPage(
  { skills }: Pick<SkillGroup, "skills">,
  limit = SUGGESTION_STEP,
): { skills: ListedSkill[]; left: { count: number; text: string } | undefined } {
  const count = Math.max(0, skills.length - limit);
  return {
    skills: skills.slice(0, limit),
    left: count === 0 ? undefined : { count, text: `${plural(count, "more skill", "more skills")} in this group.` },
  };
}

export interface SkillList {
  /** false when no choice makes a list, or when the choices leave no skill. The page then shows no part of a list. */
  hasList: boolean;
  groups: SkillGroup[];
  /** The skills in all groups. */
  total: number;
  /** One filter button for each preference that can score. count does not depend on the other filters. */
  mechanics: { name: string; count: number; selected: boolean }[];
  sources: { source: SourceFilter; label: string; count: number; selected: boolean }[];
  /** The skills of other ascendancies that the filters let through. The list hides them until the player shows them. */
  otherAscendancies: number;
  /** The page says this when no skill matches all preferences. */
  noFullMatch: string | undefined;
  /** Why there is no group. undefined when there is one. */
  message: string | undefined;
  /** The preferences that give no points, with the reason. */
  unscored: { name: string; reason: string }[];
  /** A skill in a group has a text match, so the page explains the "*". */
  hasTextMatch: boolean;
}

const NO_FILTER_RESULT = "No skill matches these filters. Change a filter.";
const ONLY_OTHER_ASCENDANCIES = "Each skill that is left needs a different ascendancy.";

/** What the list shows. skills comes from listedSkills. The filters change only what the list shows. */
export function makeSkillList(
  result: PreviewResult,
  skills: readonly ListedSkill[],
  chosen: ListFilters = initialListFilters,
): SkillList {
  const { ranking, blueprint } = result;
  const used = usedPreferences(ranking);
  const filters = currentFilters(chosen, ranking);
  const must = ranking.requirements.filter(({ applied }) => applied).map(({ requestedName }) => requestedName);
  const matches = ({ row }: ListedSkill, name: string) => row.matches.some(({ preference }) => preference === name);
  const passes = (skill: ListedSkill) =>
    filters.mechanics.every((name) => matches(skill, name)) &&
    (filters.source === "all" || skill.source === filters.source);
  const isOther = ({ added, needs }: ListedSkill) => needs.length > 0 && !added;

  // The ascendancy rule comes first. The numbers on the filter buttons count the skills that it leaves.
  const allowed = skills.filter((skill) => filters.otherAscendancies || !isOther(skill));
  const groups = skillGroups(allowed.filter(passes), ranking, must);
  const total = groups.reduce((sum, group) => sum + group.skills.length, 0);
  const hasList = (used.length > 0 || must.length > 0) && skills.length > 0;
  const hasFullMatch = allowed.some(({ row }) => row.matches.length === used.length);
  return {
    hasList,
    groups,
    total,
    mechanics: used.map(({ requestedName: name }) => ({
      name,
      count: allowed.filter((skill) => matches(skill, name)).length,
      selected: filters.mechanics.includes(name),
    })),
    sources: SOURCE_FILTERS.map(({ source, label }) => ({
      source,
      label,
      count: allowed.filter((skill) => source === "all" || skill.source === source).length,
      selected: filters.source === source,
    })),
    otherAscendancies: hasList ? skills.filter((skill) => isOther(skill) && passes(skill)).length : 0,
    noFullMatch:
      used.length === 0 || allowed.length === 0 || hasFullMatch
        ? undefined
        : used.length === 1
          ? `No skill has ${used[0]!.requestedName}.`
          : `No skill matches all ${used.length} preferences.`,
    message:
      total > 0
        ? undefined
        : !hasList
          ? noListMessage(ranking, ruleEffects(result))
          : allowed.length === 0
            ? ONLY_OTHER_ASCENDANCIES
            : NO_FILTER_RESULT,
    unscored: ranking.preferences.flatMap(({ requestedName: name, used: scores, reason }, index) =>
      scores ? [] : [{ name, reason: blueprint.preferences.items[index]?.reason ?? reason ?? "" }],
    ),
    hasTextMatch: groups.some((group) => group.skills.some(({ row }) => row.matches.some(isTextMatch))),
  };
}

/** The heading of the list and the number of skills in all groups. scored is false when only a "Must" makes the list. */
export function listTitle({ groups, total }: Pick<SkillList, "groups" | "total">): {
  title: string;
  total: string;
  scored: boolean;
} {
  const scored = groups.some(({ scores }) => scores !== null);
  const matching = groups.filter(({ id }) => id !== "none").reduce((sum, group) => sum + group.skills.length, 0);
  return {
    title: scored
      ? `${plural(matching, "skill matches", "skills match")} what you like`
      : `${plural(total, "skill", "skills")} ${total === 1 ? "has" : "have"} your Must mechanics`,
    total: `${plural(total, "skill", "skills")} in the list.`,
    scored,
  };
}

/** The place of a row whose button has the focus. */
export interface RowPlace {
  group: GroupId;
  index: number;
}

/** Where the focus goes when that button goes away. */
export type NextFocus =
  | { kind: "row"; group: GroupId; index: number }
  | { kind: "group"; group: GroupId }
  | { kind: "heading" };

/** The row that is now in the same place. Without one, the heading of the group, or the heading of the list. */
export function focusAfterRow(
  groups: readonly SkillGroup[],
  { open, limits }: { open: Partial<Record<GroupId, boolean>>; limits: Partial<Record<GroupId, number>> },
  { group: id, index }: RowPlace,
): NextFocus {
  const group = groups.find((item) => item.id === id);
  if (group === undefined) return { kind: "heading" };
  const isOpen = open[id] ?? group.openAtStart;
  return isOpen && index < groupPage(group, limits[id]).skills.length
    ? { kind: "row", group: id, index }
    : { kind: "group", group: id };
}

/** The warnings below the name of a ranked skill: an unknown weapon need, and what the "Never use" rules cannot decide. */
export function rowWarnings({ labelsById, rowProblems }: PreviewResult, { id, weapon }: RankRow): string[] {
  return [
    ...((labelsById.get(id)?.showUnknownWeapon ?? weapon === "unknown") ? ["Weapon compatibility unknown"] : []),
    ...(rowProblems.get(id) ?? []).map(ruleWarningLabel),
  ];
}

export interface SkillNotes {
  notes: string[];
  warnings: string[];
}

const UNIQUE_VARIANT_NOTE = "The snapshot records a unique-item source. Its availability is unverified.";

/** What the result says about one skill and the snapshot text does not: the weapon evidence and the warnings. */
export function skillNotes(
  result: PreviewResult,
  skillId: string,
  variantNames: ReadonlySet<string>,
): SkillNotes & { weaponSource: RankRow["weaponSource"] } {
  const { ranking, ruleProblems, rowProblems } = result;
  const row = ranking.locked?.id === skillId ? ranking.locked : ranking.rows.find(({ id }) => id === skillId);
  const problems = [
    ...ruleProblems.filter((problem) => problem.skillId === skillId && !problem.blocking),
    ...(rowProblems.get(skillId) ?? []),
  ];
  return {
    weaponSource: row?.weaponSource ?? null,
    notes: [
      ...(row !== undefined && variantNames.has(row.name) ? [UNIQUE_VARIANT_NOTE] : []),
      ...(row === undefined || row.weaponSource === null
        ? []
        : [`Weapon evidence ${WEAPON_SOURCE_LABEL[row.weaponSource]}`]),
    ],
    warnings: [
      ...new Set([...problems.map(ruleProblemText), ...otherWarnings(row?.warnings ?? [], ranking.exclusions)]),
    ],
  };
}

export interface MainSkillStatus extends SkillNotes {
  id: string;
  label: string;
  source: SourceKind;
  /** null when the build has no weapon. */
  weapon: { ok: boolean; text: string } | null;
  /** null when the build has no off-hand item. */
  offHand: { ok: boolean; text: string } | null;
}

/** The main skill above the list. null when the build has none. */
export function mainSkillStatus(
  result: PreviewResult,
  data: PreviewData,
  labels: ReadonlyMap<string, string>,
  variantNames: ReadonlySet<string>,
): MainSkillStatus | null {
  const { locked } = result.ranking;
  if (locked === null) return null;
  const unknown = result.labelsById.get(locked.id)?.showUnknownWeapon ?? locked.weapon === "unknown";
  const { notes, warnings } = skillNotes(result, locked.id, variantNames);
  return {
    id: locked.id,
    label: labels.get(locked.id) ?? locked.name,
    source: sourceKind(locked.id, data),
    weapon: unknown
      ? { ok: false, text: "Weapon compatibility unknown" }
      : locked.weapon === "usable"
        ? { ok: true, text: "Works with your equipment" }
        : null,
    offHand: offHandStatus(result.ranking),
    // The information box shows the weapon evidence.
    notes: notes.filter((note) => note === UNIQUE_VARIANT_NOTE),
    warnings,
  };
}

function offHandStatus({ weapon: { equipmentPair, offHand } }: Pick<Ranking, "weapon">): MainSkillStatus["offHand"] {
  if (offHand?.requestedName == null || equipmentPair?.state === "conflict") return null;
  const state = equipmentPair?.state;
  const word = state === "allowed" ? "applied" : state === "warning" ? "warning" : "not applied";
  const reason = equipmentPair?.message ?? offHand.reason;
  return { ok: state === "allowed", text: `Off-hand ${word}.${reason ? ` ${reason}` : ""}` };
}

export interface MenuEntry {
  id: string;
  label: string;
  /** null when no preference can score. */
  score: number | null;
  source: SourceKind;
  /** Why the player cannot select the skill. null when the player can. */
  reason: string | null;
  /** The skill belongs to the selected ascendancy. */
  ofAscendancy: boolean;
  /**
   * What the player must check. Only for a skill of the ascendancy that the engine removed. It does not stop the player.
   * For an added skill, it also has the problem that would stop the player.
   */
  warnings: string[];
  /** The first entry of a new part of the menu: after the skills of the ascendancy, and before the entries with a reason. */
  startsPart: boolean;
}

/** "Quarterstaves", or "One Hand Maces and Shields" when the engine also checks the off-hand. */
function equipmentName({ mapped, ranking }: Pick<PreviewResult, "mapped" | "ranking">): string {
  const { weapon, offHand } = mapped.hard;
  const names = [weapon, ...(ranking.weapon.equipmentPair === null || offHand === undefined ? [] : [offHand])];
  return and.format(names.flatMap(({ resolvedName, requestedName }) => resolvedName ?? requestedName ?? []));
}

/**
 * The entries of "Find and add a skill". First the skills of the ascendancy that the player can add, then the other
 * skills that the player can add, then the skills that the player cannot add, with the reason.
 * In each part, the order is that of the additional-skill menu: score, then name.
 * A hidden duplicate has no reason that the player can use, so it is not an entry.
 * The player can always select a skill of the ascendancy, as in the form: a "Must" and a weapon that the form allows
 * give only a warning. "Never use" and a weapon that the form refuses give a reason.
 * scores comes from scoreAdditionalSkills, because the engine gives no score to a skill that it removed.
 */
export function searchMenu(
  result: PreviewResult,
  skills: readonly ListedSkill[],
  {
    data,
    options,
    filters,
    scores,
  }: {
    data: PreviewData;
    /** The additional-skill menu (skillMenus). */
    options: readonly SkillOption[];
    filters: ReturnType<typeof makeFilters>;
    scores: ReadonlyMap<string, { score: number | null }>;
  },
): MenuEntry[] {
  const { blueprint, mapped, ranking } = result;
  const listed = new Map(skills.map((skill) => [skill.id, skill]));
  const added = selectedIds(result);
  const rules = skillRules(mapped, data.objects);
  const equipment = equipmentName(result);
  const weaponId = filters.requiredWeapon(blueprint.weapon);
  const offHandId = blueprint.offHand === null ? null : filters.requiredWeapon(blueprint.offHand);
  const removedBy = (names: readonly string[]) =>
    names.length === 0 ? null : `Removed by ${and.format(names.map((name) => `“${name}”`))}`;

  const { mode, resolvedName } = mapped.hard.ascendancy;
  const ascendancy = mode === "must_use" ? (resolvedName ?? "") : "";
  const ofAscendancy = (id: string) => (data.rules.ascendancyLinks.get(id) ?? []).includes(ascendancy);
  const pair = blueprint.equipmentPair;
  // These are the filters of the engine, so the reason agrees with the list.
  const weaponRemoves = (skill: SkillOption["skill"]) =>
    !filters.weaponKeeps(filters.answerOf(skill, weaponId, offHandId, pair));
  const missingMusts = (skill: SkillOption["skill"]) =>
    rules.filter(({ kind, target }) => kind === "must" && !filters.meets(skill, target)).map(({ mechanic }) => mechanic);
  const brokenNevers = (skill: SkillOption["skill"]) =>
    rules.filter(({ kind, target }) => kind === "never" && filters.excluded(skill, target)).map(({ mechanic }) => mechanic);
  const formCheck = (skill: SkillOption["skill"]) =>
    additionalWeaponCheck(skill, data, filters, weaponId, offHandId, pair, false);

  const reasonOf = ({ skill }: SkillOption): string | null => {
    if (skill.id === ranking.locked?.id) return "Your main skill";
    if (added.has(skill.id)) return "Added";
    const needs = listed.get(skill.id)?.needs ?? otherAscendancies(skill.id, result, data);
    if (needs.length > 0) return needsText(needs);
    if (listed.has(skill.id)) return null;
    // The engine removed the skill.
    const always = ofAscendancy(skill.id);
    if (weaponRemoves(skill) && (!always || formCheck(skill).unavailable)) return `Not usable with ${equipment}`;
    return (
      removedBy(brokenNevers(skill).map((mechanic) => `Never use ${mechanic}`)) ??
      (always ? null : removedBy(missingMusts(skill).map((mechanic) => `Must ${mechanic}`)))
    );
  };
  const warningsOf = ({ skill }: SkillOption): string[] => {
    if (!ofAscendancy(skill.id) || listed.has(skill.id) || skill.id === ranking.locked?.id) return [];
    const weapon = weaponRemoves(skill) ? formCheck(skill) : undefined;
    const missing = missingMusts(skill);
    // The reason of an added skill is "Added", so the problem goes here.
    const isAdded = added.has(skill.id);
    const never = isAdded ? brokenNevers(skill) : [];
    return [
      ...(weapon?.unavailable && isAdded ? [`Not usable with ${equipment}`] : []),
      ...(weapon?.reason === undefined || weapon.unavailable ? [] : [weapon.reason]),
      ...(never.length === 0 ? [] : [`Has your Never use: ${and.format(never)}`]),
      ...(missing.length === 0 ? [] : [`Does not have your Must: ${and.format(missing)}`]),
    ];
  };

  const reasons = new Map(options.map((option) => [option.skill.id, reasonOf(option)]));
  const warnings = new Map(options.map((option) => [option.skill.id, warningsOf(option)]));
  const offered = options.filter(
    ({ skill: { id } }) => listed.has(id) || reasons.get(id) !== null || warnings.get(id)!.length > 0,
  );
  const parts = new Map(
    offered.map(({ skill }): [string, Pick<RuleGroup, "group">] => [
      skill.id,
      { group: reasons.get(skill.id) === null ? 1 : 3 },
    ]),
  );
  const scored = usedPreferences(ranking).length > 0;
  const { options: ordered, dividerBefore } = ascendancyFirst(
    orderAdditionalSkills(offered, new Set(), scores, parts),
    data.rules.ascendancyLinks,
    ascendancy,
    parts,
  );
  const firstWithReason = ordered.find(({ skill }) => reasons.get(skill.id) !== null)?.label;
  return ordered.map(({ skill, label }) => ({
    id: skill.id,
    label,
    score: scored ? (scores.get(skill.id)?.score ?? null) : null,
    source: sourceKind(skill.id, data),
    reason: reasons.get(skill.id) ?? null,
    ofAscendancy: ofAscendancy(skill.id),
    warnings: warnings.get(skill.id) ?? [],
    startsPart: label === dividerBefore || label === firstWithReason,
  }));
}

export interface AscendancySkill extends Pick<MenuEntry, "id" | "label" | "score" | "source" | "warnings"> {
  matches: RankRow["matches"];
  added: boolean;
  /** Why the player cannot add the skill. null when the player can, or when the skill is in the build. */
  reason: string | null;
}

/**
 * The skills of the selected ascendancy, for the part that is always on the page. No filter, no match and no "Must"
 * removes a skill here. entries comes from searchMenu. The order is score, then name, so a row stays at its place
 * when the player adds it. undefined when the build has no ascendancy, or when no skill belongs to it.
 */
export function ascendancySkills(
  result: PreviewResult,
  entries: readonly MenuEntry[],
  options: readonly SkillOption[],
  scores: ReadonlyMap<string, Pick<RankRow, "score" | "matches">>,
): { title: string; skills: AscendancySkill[] } | undefined {
  const added = selectedIds(result);
  const rows = new Map(result.ranking.rows.map((row) => [row.id, row]));
  const mainSkill = result.ranking.locked?.id;
  const own = new Map(
    entries.filter(({ id, ofAscendancy }) => ofAscendancy && id !== mainSkill).map((entry) => [entry.id, entry]),
  );
  if (own.size === 0) return undefined;
  const ordered = orderAdditionalSkills(options.filter(({ skill }) => own.has(skill.id)), new Set(), scores);
  return {
    title: `${result.mapped.hard.ascendancy.resolvedName} skills`,
    skills: ordered.map(({ skill: { id } }) => {
      const { label, score, source, reason, warnings } = own.get(id)!;
      const row = rows.get(id);
      return {
        id,
        label,
        score,
        source,
        matches: scores.get(id)?.matches ?? [],
        added: added.has(id),
        reason: added.has(id) ? null : reason,
        warnings: row === undefined ? warnings : rowWarnings(result, row),
      };
    }),
  };
}

export interface LeftOut {
  /** The skills that the equipment removes. undefined when it removes none, or when the player selected no weapon. */
  equipment: { removed: number; text: string } | undefined;
  /** One line for each "Must" and "Never use". */
  rules: RuleEffect[];
}

/** The lines below the list: what the list leaves out, and why. */
export function leftOut(result: PreviewResult): LeftOut {
  const { applied, notUsable } = result.ranking.weapon;
  return {
    equipment:
      applied && notUsable > 0
        ? {
            removed: notUsable,
            text: `${plural(notUsable, "skill is", "skills are")} not in the list, because you cannot use ${notUsable === 1 ? "it" : "them"} with ${equipmentName(result)}.`,
          }
        : undefined,
    rules: ruleEffects(result),
  };
}
