// The rules of the skill list: the groups, the filters, the skills of the ascendancy and the lines below the list.
// The scores, the order and the removed skills come from the engine. Nothing here changes the build.

import type { makeFilters } from "../../data/src/blueprint/filters.js";
import { skillRules } from "../../data/src/blueprint/skill-rules.js";
import {
  combinationOf,
  requireCombinationSkills,
  type Combination,
  type WeaponLookup,
} from "../../data/src/mechanics/combinations.js";
import { previewSkills, UNKNOWN_WEAPON, type PreviewData } from "../../data/src/preview/browser.js";
import { exclusiveSources } from "../../data/src/preview/character.js";
import { isAscendancyGem } from "../../data/src/rank/needs.js";
import type { Ranking, RankRow } from "../../data/src/rank/rank.js";
import { WEAPON_SOURCE_LABEL, weaponAnswer } from "../../data/src/rank/weapons.js";
import {
  additionalWeaponCheck,
  isTextMatch,
  orderAdditionalSkills,
  type SkillOption,
} from "./additional-skills.js";
import { linkReason } from "./skill-info.js";
import { lostFocus } from "./press.js";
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

/** The source of one skill in a row. */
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

/** The ascendancies in the row: "Needs Blood Mage". */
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

type Filters = ReturnType<typeof makeFilters>;

/** The combinations of the main skill. */
export interface Combinations {
  mainSkill: { id: string; name: string };
  /** The record ID of each other skill to its combination with the main skill. */
  bySkill: ReadonlyMap<string, Combination>;
}

export function mainSkillCombinations(mainSkillId: string, data: PreviewData, filters: Filters): Combinations | undefined {
  const facts = requireCombinationSkills(data.combinationSkills);
  const main = facts.get(mainSkillId);
  if (main === undefined) return undefined;
  const skills = new Map(data.objects.skills.map((skill) => [skill.id, skill]));
  const weapon: WeaponLookup = (id, type) => weaponAnswer(skills.get(id)!, type, filters.weaponData).state;
  const others = [...facts.values()].filter(({ id }) => id !== mainSkillId);
  return {
    mainSkill: { id: mainSkillId, name: main.name },
    bySkill: new Map(others.map((other) => [other.id, combinationOf(main, other, weapon)])),
  };
}

/** The text of the label and of the title of the form list. */
export const worksWellText = ({ mainSkill }: Combinations): string => `Works well with ${mainSkill.name}`;

/** The label of a skill in the list. undefined when the skill gets none. */
export const worksWellLabel = (combinations: Combinations | undefined, skillId: string): string | undefined =>
  combinations?.bySkill.get(skillId)?.result === "works well" ? worksWellText(combinations) : undefined;

/**
 * Tells if another skill can use a weapon that this skill can use. A weapon type counts when the data does not exclude it,
 * so an unknown weapon need has each type in common.
 */
export function commonWeaponCheck(skillId: string, data: PreviewData, filters: Filters): (otherId: string) => boolean {
  const records = new Map(data.objects.skills.map((skill) => [skill.id, skill]));
  const weapons = data.objects.weaponTypes.filter(({ inGame }) => inGame.state !== "not-in-game");
  const canUse = (id: string) => (type: { id: string }) =>
    weaponAnswer(records.get(id)!, type.id, filters.weaponData).state !== "not-usable";
  const own = weapons.filter(canUse(skillId));
  return (otherId) => own.some(canUse(otherId));
}

export interface CombinationRow extends Pick<ListedSkill, "id" | "label" | "source" | "added"> {
  reason: string;
  /** The same warnings as in the skill list. */
  warnings: string[];
}

/** The form list shows this number of skills first. */
export const FIRST_COMBINATIONS = 3;

/**
 * The skills of the form list. skills comes from listedSkills, so the choices of the player already removed some.
 * The order is that of the first link rule, then that of the engine: score, then name.
 */
export function combinationRows(
  result: PreviewResult,
  skills: readonly ListedSkill[],
  { mainSkill, bySkill }: Combinations,
  data: PreviewData,
  filters: Filters,
): CombinationRow[] {
  const { blueprint, mapped } = result;
  // With a selected weapon, the engine already removed the skills that cannot use it.
  const fits = filters.requiredWeapon(blueprint.weapon) === null ? commonWeaponCheck(mainSkill.id, data, filters) : () => true;
  const { mode, resolvedName } = mapped.hard.ascendancy;
  const canHave = ({ id, source }: ListedSkill): boolean => {
    if (source === "unknown") return false;
    const exclusive = exclusiveSources(id, data);
    if (exclusive !== null) return mode === "must_use" && exclusive.some(({ ascendancy }) => ascendancy === resolvedName);
    // No source says which ascendancy has the skill.
    return source !== "ascendancy" || data.rules.ascendancyLinks.has(id);
  };
  return skills
    .flatMap((skill) => {
      const combination = bySkill.get(skill.id);
      return combination?.result === "works well" && canHave(skill) ? [{ skill, link: combination.links[0]! }] : [];
    })
    .filter(({ skill: { id } }) => fits(id))
    .sort((a, b) => (a.link.rule < b.link.rule ? -1 : a.link.rule > b.link.rule ? 1 : 0))
    .map(({ skill: { id, label, source, added, row }, link }) => ({
      id,
      label,
      source,
      added,
      reason: linkReason(link, mainSkill.name),
      warnings: rowWarnings(result, row),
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

/** The ascendancy rule of the list. An added skill always stays. */
export const withoutOtherAscendancies = (skills: readonly ListedSkill[], { otherAscendancies }: Pick<ListFilters, "otherAscendancies">): ListedSkill[] =>
  skills.filter((skill) => otherAscendancies || !isOther(skill));
const isOther = ({ added, needs }: ListedSkill) => needs.length > 0 && !added;

const appliedRequirements = ({ requirements }: PreviewResult["ranking"]) => requirements.filter(({ applied }) => applied);
/** The page shows a list only when a choice makes one and the choices leave a skill. */
export const makesList = ({ ranking }: PreviewResult): boolean =>
  (usedPreferences(ranking).length > 0 || appliedRequirements(ranking).length > 0) && ranking.rows.length > 0;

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
  const must = appliedRequirements(ranking).map(({ requestedName }) => requestedName);
  const matches = ({ row }: ListedSkill, name: string) => row.matches.some(({ preference }) => preference === name);
  const passes = (skill: ListedSkill) =>
    filters.mechanics.every((name) => matches(skill, name)) &&
    (filters.source === "all" || skill.source === filters.source);

  // The ascendancy rule comes first. The numbers on the filter buttons count the skills that it leaves.
  const allowed = withoutOtherAscendancies(skills, filters);
  const groups = skillGroups(allowed.filter(passes), ranking, must);
  const total = groups.reduce((sum, group) => sum + group.skills.length, 0);
  const hasList = makesList(result);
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

type Page = { activeElement: unknown; body: unknown };

/**
 * True when the button that the player pressed is now disabled, so the keyboard lost its place.
 * Some browsers keep the focus on a disabled button, and others move it to the page.
 */
export const focusIsStuck = (
  button: Pick<HTMLButtonElement, "isConnected" | "disabled"> | null,
  { activeElement, body }: Page = document,
): boolean =>
  button !== null && button.isConnected && button.disabled && [button, body, null].includes(activeElement as typeof button);

/** The title of the form list. It takes the focus when the row of the pressed button goes away. */
export const WORKS_WELL_ID = "works-well";

/**
 * The ID of the element that must get the focus after a press in the form list. undefined when the focus is not lost.
 * The row of the pressed button can move below the shown rows or leave the list, and the complete list can go away.
 */
export const focusAfterPress = (
  button: Pick<HTMLButtonElement, "isConnected"> | null,
  hasList: boolean,
  page?: Page,
): string | undefined => (!lostFocus(button, page) ? undefined : hasList ? WORKS_WELL_ID : "additional-skill");

/** Scrolls so that the button is again at the given distance from the top of the window. The page above it can grow. */
export function keepPlace(
  button: Pick<HTMLButtonElement, "isConnected" | "getBoundingClientRect">,
  top: number,
  scroll: (options: ScrollToOptions) => void = (options) => window.scrollBy(options),
): void {
  const moved = button.isConnected ? button.getBoundingClientRect().top - top : 0;
  if (moved !== 0) scroll({ top: moved, behavior: "instant" });
}

/** The weapon warning of a row. A row without a label shows its own answer. */
function weaponWarningOf({ labelsById }: PreviewResult, { id, weapon }: Pick<RankRow, "id" | "weapon">): string | null {
  const labels = labelsById.get(id);
  return labels === undefined ? (weapon === "unknown" ? UNKNOWN_WEAPON : null) : labels.weaponWarning;
}

/** The warnings below the name of a ranked skill: an unknown weapon need, and what the "Never use" rules cannot decide. */
export function rowWarnings(result: PreviewResult, row: RankRow): string[] {
  const weapon = weaponWarningOf(result, row);
  return [...(weapon === null ? [] : [weapon]), ...(result.rowProblems.get(row.id) ?? []).map(ruleWarningLabel)];
}

export interface SkillNotes {
  notes: string[];
  warnings: string[];
}

const UNIQUE_VARIANT_NOTE = "The snapshot records a unique-item source. Its availability is unverified.";

/**
 * What the result says about one skill and the snapshot text does not: the weapon evidence and the warnings.
 * withoutRules gives the result without "Must" and "Never use". It is for a skill that one of them removed.
 */
export function skillNotes(
  result: PreviewResult,
  skillId: string,
  variantNames: ReadonlySet<string>,
  withoutRules: () => PreviewResult | undefined = () => undefined,
): SkillNotes & { weaponSource: RankRow["weaponSource"] } {
  const { ranking, ruleProblems, rowProblems } = result;
  const rowIn = ({ locked, rows }: Ranking) => (locked?.id === skillId ? locked : rows.find(({ id }) => id === skillId));
  const before = rowIn(ranking) === undefined ? withoutRules() : undefined;
  const row = rowIn(ranking) ?? (before && rowIn(before.ranking));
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
  const weaponWarning = weaponWarningOf(result, locked);
  const { notes, warnings } = skillNotes(result, locked.id, variantNames);
  return {
    id: locked.id,
    label: labels.get(locked.id) ?? locked.name,
    source: sourceKind(locked.id, data),
    weapon: weaponWarning !== null
      ? { ok: false, text: weaponWarning }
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

/** "Quarterstaves", or "One Hand Maces and Shields" when the engine also checks the off-hand. */
function equipmentName({ mapped, ranking }: Pick<PreviewResult, "mapped" | "ranking">): string {
  const { weapon, offHand } = mapped.hard;
  const names = [weapon, ...(ranking.weapon.equipmentPair === null || offHand === undefined ? [] : [offHand])];
  return and.format(names.flatMap(({ resolvedName, requestedName }) => resolvedName ?? requestedName ?? []));
}

export interface AscendancySkill {
  id: string;
  label: string;
  /** null when no preference can score. */
  score: number | null;
  source: SourceKind;
  matches: RankRow["matches"];
  added: boolean;
  /** Why the player cannot add the skill. null when the player can, or when the skill is in the build. */
  reason: string | null;
  /**
   * What the player must check. It does not stop the player.
   * For an added skill, it also has the problem that would stop the player.
   */
  warnings: string[];
}

/**
 * The skills of the selected ascendancy, for the part that is always on the page. No filter, no match and no "Must"
 * removes a skill here. The order is score, then name, so a row stays at its place when the player adds it.
 * The player can always add a skill, as in the form: a "Must" and a weapon that the form allows give only a warning.
 * "Never use" and a weapon that the form refuses give a reason.
 * undefined when the build has no ascendancy, or when no skill belongs to it.
 * skills comes from listedSkills. scores comes from scoreAdditionalSkills, because the engine gives no score to a skill
 * that it removed.
 */
export function ascendancySkills(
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
    filters: Filters;
    scores: ReadonlyMap<string, Pick<RankRow, "score" | "matches">>;
  },
): { title: string; skills: AscendancySkill[] } | undefined {
  const { blueprint, mapped, ranking } = result;
  const { mode, resolvedName } = mapped.hard.ascendancy;
  if (mode !== "must_use" || resolvedName === null) return undefined;
  const listed = new Map(skills.map((skill) => [skill.id, skill]));
  const selected = selectedIds(result);
  const rules = skillRules(mapped, data.objects);
  const equipment = equipmentName(result);
  const weaponId = filters.requiredWeapon(blueprint.weapon);
  const offHandId = blueprint.offHand === null ? null : filters.requiredWeapon(blueprint.offHand);
  const pair = blueprint.equipmentPair;
  const scored = usedPreferences(ranking).length > 0;

  const own = orderAdditionalSkills(
    options.filter(
      ({ skill: { id } }) =>
        id !== ranking.locked?.id && (data.rules.ascendancyLinks.get(id) ?? []).includes(resolvedName),
    ),
    new Set(),
    scores,
  ).flatMap(({ skill, label }): AscendancySkill[] => {
    const { id } = skill;
    const added = selected.has(id);
    const row = listed.get(id);
    const entry = (reason: string | null, warnings: string[]) => ({
      id,
      label,
      score: scored ? (scores.get(id)?.score ?? null) : null,
      source: sourceKind(id, data),
      matches: scores.get(id)?.matches ?? [],
      added,
      reason: added ? null : reason,
      warnings,
    });
    const needs = otherAscendancies(id, result, data);
    if (row !== undefined) return [entry(needs.length > 0 ? needsText(needs) : null, rowWarnings(result, row.row))];

    // The engine removed the skill. These are the filters of the engine, so the reason agrees with the list.
    const weapon = filters.weaponKeeps(filters.answerOf(skill, weaponId, offHandId, pair))
      ? undefined
      : additionalWeaponCheck(skill, data, filters, weaponId, offHandId, pair, false);
    const names = (kind: "must" | "never", breaks: (target: (typeof rules)[number]["target"]) => boolean) =>
      rules.filter((rule) => rule.kind === kind && breaks(rule.target)).map(({ mechanic }) => mechanic);
    const missing = names("must", (target) => !filters.meets(skill, target));
    const never = names("never", (target) => filters.excluded(skill, target));
    const reason =
      needs.length > 0
        ? needsText(needs)
        : weapon?.unavailable
          ? `Not usable with ${equipment}`
          : never.length > 0
            ? `Removed by ${and.format(never.map((mechanic) => `“Never use ${mechanic}”`))}`
            : null;
    const warnings = [
      ...(weapon?.unavailable && added ? [`Not usable with ${equipment}`] : []),
      ...(weapon?.reason === undefined || weapon.unavailable ? [] : [weapon.reason]),
      ...(never.length > 0 && added ? [`Has your Never use: ${and.format(never)}`] : []),
      ...(missing.length === 0 ? [] : [`Does not have your Must: ${and.format(missing)}`]),
    ];
    // Without a reason and a warning, the skill is a hidden duplicate. The player can use the other record.
    return reason === null && warnings.length === 0 && !added ? [] : [entry(reason, warnings)];
  });
  return own.length === 0 ? undefined : { title: `${resolvedName} skills`, skills: own };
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
