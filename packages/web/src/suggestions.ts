import { mapIntent, type Mapped } from "../../data/src/intent/map.js";
import { isMechanicTagName, type Blueprint } from "../../data/src/blueprint/blueprint.js";
import { makeFilters } from "../../data/src/blueprint/filters.js";
import {
  byText,
  canBeRule,
  mechanicTagIds,
  preferenceTarget,
  type Evidence,
} from "../../data/src/blueprint/rules.js";
import { reviewedDecisionReason } from "../../data/src/blueprint/skill-rules.js";
import { previewSkills, type PreviewData } from "../../data/src/preview/browser.js";
import { checkSkillAscendancies } from "../../data/src/preview/character.js";
import { skillOptionLabels } from "../../data/src/preview/skill-labels.js";
import { offeredSkills } from "../../data/src/preview/skill-visibility.js";
import { EVIDENCE_LABEL, type Ranking, type RankRow } from "../../data/src/rank/rank.js";
import { isTextMatch, type SkillOption } from "./additional-skills.js";
import { initialChoices, toBuildIntent, type BuildChoices, type SkillSelection } from "./form.js";

export { skillOptionLabels };

/** Finds the game records that the page choices mean. */
export const mapChoices = (choices: BuildChoices, data: PreviewData, mainSkillIds: ReadonlySet<string>) =>
  mapIntent(toBuildIntent(choices), data.objects, undefined, data.modifiers, {
    ...offeredSkills(data.objects.skills, data),
    mainSkillIds,
  });

export function reconcileSkillChoices(
  choices: BuildChoices,
  data: PreviewData,
  mainSkillIds: ReadonlySet<string>,
  mainSkillChanged = false,
) {
  const open: BuildChoices = {
    ...choices,
    characterClass: choices.inferredCharacter.characterClass ? "" : choices.characterClass,
    ascendancy: choices.inferredCharacter.ascendancy ? "" : choices.ascendancy,
    inferredCharacter: { characterClass: false, ascendancy: false },
  };
  const mapped = mapChoices(open, data, mainSkillIds);
  const suggested = skillSuggestions(
    [mapped.hard.mainSkill, ...mapped.hard.requiredSkills, ...mapped.inspiration.skills],
    data,
  );
  const suggestedKeys = suggested.map((name) => mechanicKey(name, data));
  open.preferences = choices.preferences.filter((preference) => {
    if (preference.source !== "skill") return true;
    const preferenceKey = mechanicKey(preference.mechanic, data);
    return suggestedKeys.some((key) => sameMechanic(key, preferenceKey));
  });
  const { main, common, compatible } = checkSkillAscendancies(mapped, data);
  const switchCharacter = mainSkillChanged && main?.sources.length === 1 && common.length === 1;
  const source = switchCharacter ? common[0] : compatible.length === 1 ? compatible[0] : undefined;
  const updated = source
    ? {
        ...open,
        ...source,
        inferredCharacter: {
          characterClass: open.characterClass !== source.characterClass,
          ascendancy: open.ascendancy !== source.ascendancy,
        },
      }
    : open;
  const changed = updated.characterClass !== choices.characterClass || updated.ascendancy !== choices.ascendancy;
  const notice = !changed
    ? ""
    : switchCharacter
      ? `${main!.message} Character selection updated automatically.`
      : source
        ? `Character updated to ${source.characterClass} / ${source.ascendancy} to match the required skills.`
        : "Automatically filled character choices reopened because the required skills changed.";
  return { choices: updated, notice };
}

/**
 * True when two mapped choices are the same skill. Two records are the same only with the same ID.
 * An ambiguous choice still needs a source, so it is not a duplicate of a choice that has a record. The order does not matter.
 * A refused choice has its own message, so it is not a duplicate.
 */
export function sameSkill(a: Mapped, b: Mapped): boolean {
  if (a.requestedName === null || b.requestedName === null || a.refused || b.refused) return false;
  if (a.resolvedId !== null && b.resolvedId !== null) return a.resolvedId === b.resolvedId;
  if ((a.status === "ambiguous" && b.resolvedId !== null) || (b.status === "ambiguous" && a.resolvedId !== null))
    return false;
  return a.requestedName.trim().toLowerCase() === b.requestedName.trim().toLowerCase();
}

/** The first choice that is the same skill as an earlier one. */
export const duplicateSkill = (skills: readonly Mapped[]): Mapped | undefined =>
  skills.find((skill, index) => skills.slice(0, index).some((previous) => sameSkill(previous, skill)));

export function mainSkillConflicts(
  name: string,
  choices: Pick<BuildChoices, "additionalSkills">,
  data: PreviewData,
  mainSkillIds: ReadonlySet<string>,
  selection?: SkillSelection,
): boolean {
  if (!name.trim() || choices.additionalSkills.length === 0) return false;
  const mapped = mapChoices(
    {
      ...initialChoices,
      additionalSkills: choices.additionalSkills,
      mainSkill: name,
      mainSkillSelection: selection,
    },
    data,
    mainSkillIds,
  );
  return [...mapped.hard.requiredSkills, ...mapped.inspiration.skills].some((skill) =>
    sameSkill(mapped.hard.mainSkill, skill),
  );
}

/** The names and labels, in lower case, that the main skill cannot have because they are additional skills. */
export function blockedMainSkillNames(
  additionalSkills: BuildChoices["additionalSkills"],
  { main, mainSkillIds }: Pick<SkillMenus, "main" | "mainSkillIds">,
  data: PreviewData,
): Set<string> {
  const names = new Set(additionalSkills.map((skill) => skill.name.trim().toLowerCase()));
  const conflicts = (name: string, selection?: SkillSelection) =>
    mainSkillConflicts(name, { additionalSkills }, data, mainSkillIds, selection);
  const entries = main.filter(
    ({ skill }) =>
      names.has(skill.displayName.toLowerCase()) &&
      conflicts(skill.displayName, { recordId: skill.id, snapshotId: data.snapshotId }),
  );
  return new Set([...[...names].filter((name) => conflicts(name)), ...entries.map(({ label }) => label.toLowerCase())]);
}

/** The names of the skills that also have a hidden record from a unique item. */
export const uniqueVariantNames = (data: Pick<PreviewData, "objects" | "hiddenSkillVariants" | "rules">): Set<string> =>
  new Set(
    data.objects.skills
      .filter((skill) => data.hiddenSkillVariants.has(skill.id) && data.rules.itemSources.get(skill.id)?.uniqueModifier)
      .map((skill) => skill.displayName),
  );

/** The page shows this text for each main skill entry that an item or an effect triggers. */
export const TRIGGERED_NOTE = "The item or effect uses this skill. You do not press it.";

export interface SkillMenus {
  mainSkillIds: ReadonlySet<string>;
  labels: ReadonlyMap<string, string>;
  main: SkillOption[];
  additional: SkillOption[];
}

/** The records of the two skill menus. The main skill menu leaves out the hidden variants. */
export function skillMenus(data: PreviewData): SkillMenus {
  const { mainSkillIds, refusal } = offeredSkills(data.objects.skills, data);
  const labels = skillOptionLabels(data);
  const byId = new Map(data.objects.skills.map((skill) => [skill.id, skill]));
  const additional = [...labels]
    .map(([id, label]) => ({ skill: byId.get(id)!, label }))
    .filter(({ skill }) => refusal(skill) === null);
  return { mainSkillIds, labels, main: additional.filter(({ skill }) => mainSkillIds.has(skill.id)), additional };
}

/** blocked holds labels in lower case. */
export function mainSkillOptions(
  entries: readonly SkillOption[],
  data: Pick<PreviewData, "rules" | "skillSources">,
  ascendancy: string,
  blocked: ReadonlySet<string>,
) {
  const linked: string[] = [];
  const others: string[] = [];
  const descriptions = new Map<string, string>();
  for (const { skill, label } of entries) {
    if (blocked.has(label.trim().toLowerCase())) continue;
    const grants = data.rules.ascendancyLinks.get(skill.id) ?? [];
    (grants.includes(ascendancy) ? linked : others).push(label);
    const notes = [
      ...(grants.length > 0 && label === skill.displayName ? [`${grants.join(", ")} skill`] : []),
      ...(data.skillSources.get(skill.id)?.use === "triggered" ? [TRIGGERED_NOTE] : []),
    ];
    if (notes.length > 0) descriptions.set(label, notes.join(" · "));
  }
  return { options: [...linked, ...others], dividerBefore: linked.length > 0 ? others[0] : undefined, descriptions };
}

export function mechanicKey(name: string, data: PreviewData): string[] {
  const match = name.trim() === "" ? undefined : mapMechanics([name], data)[0];
  return match === undefined ? [] : mappedKey(match, data);
}

/** All names in one mapper run, in the same order. One run for each name is slow. */
function mapMechanics(names: readonly string[], data: PreviewData): Mapped[] {
  const intent = toBuildIntent({
    ...initialChoices,
    preferences: names.map((mechanic) => ({ mechanic, weight: "medium" })),
  });
  return mapIntent(intent, data.objects, undefined, data.modifiers).preferences.mechanics;
}

function mappedKey(match: Mapped, data: PreviewData): string[] {
  if (match.status !== "resolved" || match.resolvedId === null)
    return [`name:${(match.requestedName ?? "").trim().toLowerCase()}`];
  if (match.rule === "modifier") return [`modifier:${match.resolvedId}`];
  return [`id:${match.resolvedId}`, ...mechanicTagIds(match.resolvedId, data.objects).map((id) => `tag:${id}`)];
}

/**
 * The name of a mechanic in a "Must" or a "Never use". null when the engine cannot check the mechanic for each skill.
 * A mechanic with one skill tag gets the name of that tag, so that "projectiles" shows as "Projectile".
 */
export function ruleName(name: string, data: PreviewData): string | null {
  const match = name.trim() === "" ? undefined : mapMechanics([name], data)[0];
  if (match === undefined || !canBeRule(match, data.objects)) return null;
  const { tagIds } = preferenceTarget(match, data.objects);
  const tag = tagIds.length === 1 ? data.objects.tags.find(({ id }) => id === tagIds[0]) : undefined;
  return tag?.display ?? name.trim();
}

/** For each name, true when it can be a "Must" or a "Never use". */
export const canBeRules = (names: readonly string[], data: PreviewData): boolean[] =>
  mapMechanics(names, data).map((match) => canBeRule(match, data.objects));

/** The game data has a mechanic or a modifier with this name. */
export const isKnownMechanic = (name: string, data: PreviewData): boolean =>
  isMechanicTagName(name, data.objects) || mapMechanics([name], data)[0]?.status === "resolved";

export interface MechanicCheck {
  name: string;
  /** The page refuses two names that share a key (sameMechanic). */
  key: string[];
  /** How the name scores alone, without another choice. null when no skill gets points. */
  evidence: Evidence | null;
  /** The game data has this mechanic or modifier, also when it cannot score. */
  known: boolean;
  isModifier: boolean;
  /** The name can be a "Must" or a "Never use". */
  canBeRule: boolean;
  /** Some skills match the tag by a decision on their text, not by the tag. */
  someByText: boolean;
  /** The skill tags that the name scores by. */
  tagNames: string[];
}

/** What each mechanic name does to the score. The target and the match come from the ranking rules (blueprint/rules.ts). */
export function checkMechanics(names: readonly string[], data: PreviewData): MechanicCheck[] {
  const { listed, matchOf } = makeFilters(data.objects, data.rules);
  const tags = data.objects.tags.filter((tag) => tag.class === "mechanic");
  const tagName = new Map(tags.map((tag) => [tag.id, tag.display ?? tag.id]));
  // Only a skill that names the keyword can match by text. This keeps the check of many names fast.
  const skillsByKeyword = new Map<string, typeof listed>();
  for (const skill of listed)
    for (const { id } of skill.keywords) {
      const skills = skillsByKeyword.get(id);
      if (skills === undefined) skillsByKeyword.set(id, [skill]);
      else skills.push(skill);
    }
  return mapMechanics(names, data).map((match, index) => {
    const name = names[index]!;
    const target = preferenceTarget(match, data.objects);
    const isModifier = match.rule === "modifier";
    const kind: Evidence = isModifier ? "skill-kind" : byText(target) ? "text" : "tag";
    const skills = kind === "text" ? (skillsByKeyword.get(target.keywordId!) ?? []) : listed;
    return {
      name,
      isModifier,
      key: mappedKey(match, data),
      canBeRule: canBeRule(match, data.objects),
      evidence: skills.some((skill) => matchOf(skill, kind, target) !== null) ? kind : null,
      someByText:
        kind === "tag" && skills.some((skill) => !["tag", null].includes(matchOf(skill, kind, target))),
      known: match.status === "resolved" || isMechanicTagName(name, data.objects),
      tagNames: target.tagIds.map((id) => tagName.get(id) ?? id),
    };
  });
}

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** True when the name contains the full name of a skill or a support, for example "Spark Projectile Speed". */
export function skillNameFinder(data: PreviewData): (name: string) => boolean {
  const skillNames = new Set(
    [...data.objects.skills, ...data.objects.supports].map((skill) => wordsOf(skill.displayName).join(" ")),
  );
  return (name) => {
    const words = wordsOf(name);
    return words.some((_, start) =>
      words.some((_, end) => end >= start && skillNames.has(words.slice(start, end + 1).join(" "))),
    );
  };
}

/** The names that the mechanic search offers. Each one can score. menu holds the mechanic tags, for the empty field. */
export function mechanicSearch(data: PreviewData): { menu: MechanicCheck[]; search: MechanicCheck[] } {
  const { tags, keywords } = data.objects;
  const mechanicTags = tags.filter((tag) => tag.class === "mechanic");
  const tagNames = mechanicTags.flatMap((tag) => tag.display ?? []).sort();
  const keywordNames = keywords
    .filter((keyword) => keyword.class === "mechanic")
    .map((keyword) => keyword.term || keyword.id)
    .sort();
  // The mapper resolves a modifier only when it has an unscoped stat, and the modifier scores only by a tag word in its name.
  // The mapper searches the full list for each name. So leave out the modifiers that cannot score before that.
  const starts = [
    ...new Set(mechanicTags.flatMap((tag) => [tag.id, tag.display ?? ""]).flatMap((text) => wordsOf(text)[0] ?? [])),
  ];
  const namesSkill = skillNameFinder(data);
  const modifiers = data.modifiers.modifiers.filter(
    ({ name, stats }) =>
      stats.some((stat) => stat.scope !== "scoped") &&
      starts.some((start) => name.toLowerCase().includes(start)) &&
      !namesSkill(name),
  );
  const modifierNames = modifiers.map((modifier) => modifier.name).sort();
  const seen = new Set<string>();
  const search = checkMechanics([...new Set([...tagNames, ...keywordNames, ...modifierNames])], {
    ...data,
    modifiers: { ...data.modifiers, modifiers },
  }).filter(({ evidence, key }) => {
    if (evidence === null || key.some((item) => seen.has(item))) return false;
    for (const item of key) seen.add(item);
    return true;
  });
  const menuNames = new Set(tagNames);
  return { menu: search.filter(({ name }) => menuNames.has(name)), search };
}

/** The reviewed reason for a match, or null when the snapshot or the match has none. */
export function reviewedReason(
  match: RankRow["matches"][number],
  skillId: string,
  { preferences, snapshot }: Pick<Ranking, "preferences" | "snapshot">,
): string | null {
  const decision = match.evidence === "added" ? "add" : match.evidence === "uses" ? "uses" : null;
  if (decision === null) return null;
  const tags = preferences.find((preference) => preference.requestedName === match.preference)?.tagIds ?? [];
  return reviewedDecisionReason(skillId, tags, decision, snapshot.snapshotId);
}

export const evidenceLabel = (evidence: Evidence): string =>
  evidence === "tag" ? "matches a skill tag" : EVIDENCE_LABEL[evidence];

/** The text that the search shows after a name. */
export function mechanicMatchText({ name, evidence, someByText, tagNames }: MechanicCheck): string {
  if (evidence === null) return "";
  if (evidence === "skill-kind") {
    const counted =
      tagNames.length === 1 ? `${tagNames[0]} skills` : `skills that have all these tags: ${tagNames.join(", ")}`;
    return `${evidenceLabel(evidence)}. The score counts ${counted}. It does not measure ${name}.`;
  }
  if (evidence === "tag") return someByText ? "Skill tag, some by text *" : "Skill tag";
  return `${evidenceLabel(evidence)}. The conditions are not confirmed.`;
}

export const NO_EFFECT_MESSAGE = "This has no effect on the score.";

/** The selected names that the game data has, but that cannot score. An unknown name has its own message in the preview. */
export function mechanicsWithoutEffect(names: readonly string[], data: PreviewData): ReadonlySet<string> {
  return new Set(
    checkMechanics(names, data)
      .filter(({ known, evidence }) => known && evidence === null)
      .map(({ name }) => name),
  );
}

export const sameMechanic = (a: string[], b: string[]): boolean => a.some((key) => b.includes(key));

export function duplicatePreferences(names: string[], data: PreviewData): Map<number, number> {
  const seen: { keys: string[]; index: number }[] = [];
  const duplicates = new Map<number, number>();
  names.forEach((name, index) => {
    const key = mechanicKey(name, data);
    if (key.length === 0) return;
    const previous = seen.find((item) => sameMechanic(item.keys, key));
    if (previous === undefined) seen.push({ keys: key, index });
    else duplicates.set(index, previous.index);
  });
  return duplicates;
}

export function skillSuggestions(matches: readonly Mapped[], data: PreviewData): string[] {
  const byId = new Map(data.objects.skills.map((skill) => [skill.id, skill]));
  const tags = new Set<string>();
  for (const match of matches) {
    const ids = match.resolvedId !== null ? [match.resolvedId] : match.status === "ambiguous" ? match.candidates : [];
    const first = ids[0] === undefined ? undefined : byId.get(ids[0]);
    for (const tag of first?.tags ?? []) {
      if (ids.every((id) => byId.get(id)?.tags.includes(tag))) tags.add(tag);
    }
  }
  const names = data.objects.tags
    .flatMap((tag) => {
      if (tag.class !== "mechanic" || tag.display === null || !tags.has(tag.id)) return [];
      const preference = toBuildIntent({
        ...initialChoices,
        preferences: [{ mechanic: tag.display, weight: "medium" }],
      });
      const resolved = mapIntent(preference, data.objects, undefined, data.modifiers).preferences.mechanics[0];
      return resolved?.status === "resolved" &&
        resolved.resolvedId !== null &&
        mechanicTagIds(resolved.resolvedId, data.objects).includes(tag.id)
        ? [tag.display]
        : [];
    })
    .sort();
  const duplicates = duplicatePreferences(names, data);
  return names.filter((_, index) => !duplicates.has(index));
}

/** The page shows this number of suggestions first, and adds this number with each "Show more". */
export const SUGGESTION_STEP = 15;

/** The preview with all ranked skills. suggestionList needs all of them to count the matches. */
export function previewAllSkills(input: unknown, data: PreviewData) {
  return previewSkills(input, data, Math.max(1, data.objects.skills.length));
}

export interface SuggestionList {
  /** The suggestions to show, in the order of the ranking. */
  rows: RankRow[];
  /** All skills that match a preference, shown or not. Without a score, all skills that have the "Must" mechanics. */
  total: number;
  /** The skills of total that are not shown. */
  more: number;
  /** The part of more that has the score of the last shown row. */
  sameScore: number;
  /** The preferences that match a skill, shown or not. */
  matched: ReadonlySet<string>;
  /** A shown row has a text match, so the page explains the "*". */
  hasTextMatch: boolean;
  /** Why there is no list. undefined when there is one. */
  message: string | undefined;
  /** The "Must" mechanics that the ranking applied. */
  must: string[];
  /** false when no preference can score, so a "Must" alone makes the list. */
  scored: boolean;
  /** The skills that have the "Must" mechanics but match no preference. */
  unmatched: number;
}

type ListRanking = Pick<Ranking, "rows" | "preferences"> &
  Partial<Pick<Ranking, "requirements" | "exclusions" | "weapon">>;

/** The choices that removed skills from the list, in words for the player. A rule that changes nothing is not one of them. */
function removers(effects: readonly RuleEffect[], weapon: ListRanking["weapon"]): string[] {
  const removing = effects.filter(({ removed }) => removed > 0);
  const active = removing.filter((effect) => effect.active);
  return [
    ...(active.length > 0 ? active : removing).map(({ rule }) => rule),
    ...(weapon !== undefined && weapon.notUsable > 0 ? ["your weapon choice"] : []),
  ];
}

/** Why there is no list. A text without a rule stays the same as before the rules. */
function noListMessage(
  { rows: ranked, preferences, exclusions = [], weapon }: ListRanking,
  { must, scored, total }: Pick<SuggestionList, "must" | "scored" | "total">,
  effects: readonly RuleEffect[],
): string | undefined {
  if (total > 0) return undefined;
  if (!scored && must.length === 0) {
    if (preferences.length > 0)
      return "The preview cannot score your preferences. Add a different preference to see matching skills.";
    return exclusions.length > 0
      ? "Add a preference or a Must to see skills. “Never use” alone gives no list."
      : "Add a preference to see matching skills.";
  }
  const removed = effects.length > 0 ? removers(effects, weapon).join(", ") : "";
  if (ranked.length === 0 && removed !== "")
    return `No skill is left. These choices removed the skills: ${removed}. Change one of them.`;
  return `No suggested skill matches your preferences. Change a preference or another choice.${removed === "" ? "" : ` These choices removed skills: ${removed}.`}`;
}

/**
 * What the page shows from a full ranking. A skill with score zero is not a suggestion, unless only a "Must" makes the list.
 * effects (ruleEffects) gives the names of the rules for the message of an empty list.
 */
export function suggestionList(
  ranking: ListRanking,
  limit = SUGGESTION_STEP,
  effects: readonly RuleEffect[] = [],
): SuggestionList {
  const { rows: ranked, preferences, requirements = [] } = ranking;
  const must = requirements.filter(({ applied }) => applied).map(({ requestedName }) => requestedName);
  const scored = preferences.some((preference) => preference.used);
  const matching = scored
    ? ranked.filter((row) => row.score !== null && row.score > 0)
    : must.length > 0
      ? ranked.map((row) => ({ ...row, score: null }))
      : [];
  const rows = matching.slice(0, limit);
  const hidden = matching.slice(limit);
  const last = rows[rows.length - 1];
  const total = matching.length;
  return {
    rows,
    total,
    more: hidden.length,
    sameScore: hidden.filter((row) => row.score === last?.score).length,
    matched: new Set(matching.flatMap((row) => row.matches.map((match) => match.preference))),
    hasTextMatch: rows.some((row) => row.matches.some(isTextMatch)),
    message: noListMessage(ranking, { must, scored, total }, effects),
    must,
    scored,
    unmatched: scored && must.length > 0 ? ranked.length - total : 0,
  };
}

const and = new Intl.ListFormat("en-GB");

/** "1 skill has Lightning", "20 more skills have Lightning and Curse". */
export const skillsWithMust = (count: number, must: readonly string[], more = ""): string =>
  `${count} ${more}${count === 1 ? "skill has" : "skills have"} ${and.format(must)}`;

/** The text above "Show more". undefined when no more skills match. */
export function moreSuggestionsText({
  more,
  sameScore,
  scored = true,
  must = [],
}: Pick<SuggestionList, "more" | "sameScore"> & Partial<Pick<SuggestionList, "scored" | "must">>): string | undefined {
  if (more === 0) return undefined;
  if (!scored) return `${skillsWithMust(more, must, "more ")}.`;
  if (more === 1)
    return `1 more skill matches. It has ${sameScore === 1 ? "the same" : "a lower"} score ${sameScore === 1 ? "as" : "than"} the last skill shown.`;
  const same =
    sameScore === 0
      ? "None of them has"
      : sameScore === more
        ? "All of them have"
        : sameScore === 1
          ? "1 of them has"
          : `${sameScore} of them have`;
  return `${more} more skills match. ${same} the same score as the last skill shown.`;
}

/** The skills that a "Must" keeps and that no preference finds. undefined when there are none. */
export function unmatchedText({
  unmatched,
  must,
  total,
}: Pick<SuggestionList, "unmatched" | "must" | "total">): string | undefined {
  if (unmatched === 0) return undefined;
  return `${skillsWithMust(unmatched, must, total > 0 ? "more " : "")} but ${unmatched === 1 ? "matches" : "match"} no preference.`;
}

export interface RuleEffect {
  /** The rule in the words of the page, for example "Never use Minion". */
  rule: string;
  /** The rule changes the list now. */
  active: boolean;
  /**
   * The number of skill records that the rule removes. A "Never use" counts without the other rules.
   * A "Must" counts the records that are left after each "Never use", without the other "Must" rules.
   */
  removed: number;
  text: string;
  /** The skills that a "Never use" removed without a skill tag, with the number of records. */
  withoutTag: { name: string; count: number }[];
}

/** One line for each "Must" and "Never use". The numbers count skill records, and they come from the ranking. */
export function ruleEffects({ blueprint, ranking }: { blueprint: Blueprint; ranking: Ranking }): RuleEffect[] {
  const effect = (
    rule: string,
    { state, reason }: { state: string; reason: string | null },
    removed: number,
    withoutTag: RuleEffect["withoutTag"],
  ): RuleEffect =>
    state === "used"
      ? { rule, active: true, removed, text: `removed ${removed} ${removed === 1 ? "skill" : "skills"}.`, withoutTag }
      : { rule, active: false, removed, text: reason ?? "This rule changes nothing now.", withoutTag: [] };
  return [
    ...ranking.requirements.map(({ requestedName, dropped }, index) =>
      effect(`Must ${requestedName}`, blueprint.hardRequirements.items[index]!, dropped, []),
    ),
    ...ranking.exclusions.map(({ requestedName, removed, removedNames }, index) =>
      effect(`Never use ${requestedName}`, blueprint.exclusions.items[index]!, removed, removedNames),
    ),
  ];
}
