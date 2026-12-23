import { mapIntent, type Mapped } from "../../data/src/intent/map.js";
import { isMechanicTagName, type Blueprint } from "../../data/src/blueprint/blueprint.js";
import { makeFilters } from "../../data/src/blueprint/filters.js";
import { AILMENTS } from "../../data/src/mechanics/ailments.js";
import {
  ailmentOf,
  byText,
  canBeRule,
  mechanicTagIds,
  requireSkillAilments,
  requireSkillEffects,
  targetOf,
  type Evidence,
  type Target,
} from "../../data/src/blueprint/rules.js";
import { reviewedDecisionReason } from "../../data/src/blueprint/skill-rules.js";
import type { PreviewData } from "../../data/src/preview/browser.js";
import { checkSkillAscendancies } from "../../data/src/preview/character.js";
import { offeredEffects, tagsInName } from "../../data/src/preview/effect-names.js";
import { skillOptionLabels } from "../../data/src/preview/skill-labels.js";
import { offeredSkills } from "../../data/src/preview/skill-visibility.js";
import { EVIDENCE_LABEL, type Ranking, type RankRow } from "../../data/src/rank/rank.js";
import { additionalSkillDescriptions, ascendancyNote, compareOptions, type SkillOption } from "./additional-skills.js";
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
  const selected = [mapped.hard.mainSkill, ...mapped.hard.requiredSkills, ...mapped.inspiration.skills];
  const suggestedKeys = mechanicKeys([...skillSuggestions(selected, data), ...ailmentSuggestions(selected, data)], data);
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

/** The records of the two skill menus, in the order of their names. The main skill menu leaves out the hidden variants. */
export function skillMenus(data: PreviewData): SkillMenus {
  const { mainSkillIds, refusal } = offeredSkills(data.objects.skills, data);
  const labels = skillOptionLabels(data);
  const byId = new Map(data.objects.skills.map((skill) => [skill.id, skill]));
  const additional = [...labels]
    .map(([id, label]) => ({ skill: byId.get(id)!, label }))
    .filter(({ skill }) => refusal(skill) === null)
    .sort(compareOptions);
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
  const skillTexts = new Map<string, string[]>();
  for (const { skill, label } of entries) {
    if (blocked.has(label.trim().toLowerCase())) continue;
    const grants = data.rules.ascendancyLinks.get(skill.id) ?? [];
    (grants.includes(ascendancy) ? linked : others).push(label);
    const note = ascendancyNote({ skill, label }, data.rules.ascendancyLinks);
    const notes = [
      ...(note === null ? [] : [note]),
      ...(data.skillSources.get(skill.id)?.use === "triggered" ? [TRIGGERED_NOTE] : []),
    ];
    if (notes.length > 0) descriptions.set(label, notes.join(" · "));
    skillTexts.set(label, additionalSkillDescriptions(skill));
  }
  return {
    options: [...linked, ...others],
    dividerBefore: linked.length > 0 ? others[0] : undefined,
    descriptions,
    skillTexts,
  };
}

/** The labels in options of the records with this name, when the menu has more than one. undefined for any other text. */
export function sameNameLabels(
  name: string,
  entries: readonly SkillOption[],
  options: readonly string[],
): string[] | undefined {
  const key = name.trim().toLowerCase();
  const labels = new Set(
    entries.filter(({ skill }) => skill.displayName.toLowerCase() === key).map(({ label }) => label),
  );
  const offered = options.filter((label) => labels.has(label));
  return labels.size > 1 && offered.length > 0 ? offered : undefined;
}

export const mechanicKey = (name: string, data: PreviewData): string[] => mechanicKeys([name], data)[0]!;

/** The key of each name, in the same order. An empty name has an empty key. */
export function mechanicKeys(names: readonly string[], data: PreviewData): string[][] {
  const given = names.filter((name) => name.trim() !== "");
  const matches = given.length === 0 ? [] : mapMechanics(given, data);
  let next = 0;
  return names.map((name) => (name.trim() === "" ? [] : mappedKey(matches[next++]!, data)));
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
  const { tagIds } = targetOf(match, data.objects);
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
  /** The skills in the menus that match by the rule of the ranking. */
  skills: number;
  /** The tags, the keyword or the modifier that the name means. */
  target: Target;
  /** Why the name has no effect on the score. null when it scores, or when the game data does not have it. */
  problem: string | null;
  /** The keys of the mechanic tags whose names are in the name of this effect. Empty for a tag or a keyword. */
  tagKeys: string[];
}

/** What each mechanic name does to the score. The target and the match come from the ranking rules (blueprint/rules.ts). */
export function checkMechanics(names: readonly string[], data: PreviewData): MechanicCheck[] {
  const { listed, matchOf, effectProblem } = makeFilters(data.objects, data.rules);
  const { refusal } = offeredSkills(data.objects.skills, data);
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
    const target = targetOf(match, data.objects);
    const isModifier = match.rule === "modifier";
    const kind: Evidence = isModifier ? "effect" : ailmentOf(target) !== null ? "causes" : byText(target) ? "text" : "tag";
    const skills = kind === "text" ? (skillsByKeyword.get(target.keywordId!) ?? []) : listed;
    const matching = skills.filter((skill) => matchOf(skill, kind, target) !== null);
    const known = match.status === "resolved" || isMechanicTagName(name, data.objects);
    return {
      name,
      isModifier,
      key: mappedKey(match, data),
      canBeRule: canBeRule(match, data.objects),
      evidence: matching.length > 0 ? kind : null,
      someByText: kind === "tag" && matching.some((skill) => matchOf(skill, kind, target) !== "tag"),
      known,
      skills: matching.filter((skill) => refusal(skill) === null).length,
      target,
      problem:
        !known || matching.length > 0
          ? null
          : isModifier
            ? `${effectProblem(listed, target, match.resolvedName!)} It has no effect on the score.`
            : NO_EFFECT_MESSAGE,
      tagKeys: isModifier ? tagsInName(match.resolvedName!, data.objects).map(({ id }) => `tag:${id}`) : [],
    };
  });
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
  // The mapper searches the full list for each name. So leave out the modifiers that the search does not offer before that.
  const { refusal } = offeredSkills(data.objects.skills, data);
  const modifierNames = offeredEffects(
    data.modifiers.modifiers,
    data.objects,
    requireSkillEffects(data.rules.skillEffects),
    data.objects.skills.filter((skill) => refusal(skill) === null).map(({ id }) => id),
  )
    .map(({ name }) => name)
    .sort();
  const seen = new Set<string>();
  const search = checkMechanics([...new Set([...tagNames, ...keywordNames, ...modifierNames])], data).filter(
    ({ evidence, key }) => {
      if (evidence === null || key.some((item) => seen.has(item))) return false;
      for (const item of key) seen.add(item);
      return true;
    },
  );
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
  evidence === "tag"
    ? "matches a skill tag"
    : evidence === "effect"
      ? `matches, because ${EVIDENCE_LABEL[evidence]}`
      : EVIDENCE_LABEL[evidence];

/** The page says this one time, near the search. */
export const EFFECT_MEANING =
  "An effect matches the skills that give or change it. It does not mean that a skill becomes stronger with it.";

/** The text that the search shows after a name. */
export function mechanicMatchText({ evidence, someByText, skills }: MechanicCheck): string {
  if (evidence === null) return "";
  if (evidence === "effect")
    return `Effect · ${skills} ${skills === 1 ? "skill changes" : "skills change"} it`;
  if (evidence === "causes") return `Ailment · ${skills} skills can cause it or use it`;
  if (evidence === "tag") return someByText ? "Skill tag, some by text *" : "Skill tag";
  return `${evidenceLabel(evidence)}. The conditions are not confirmed.`;
}

export const NO_EFFECT_MESSAGE = "This has no effect on the score.";

/** The tags of the menu that are in the name of an effect. taken holds the keys of the mechanics that the player selected. */
export const tagsToAdd = (
  { tagKeys }: Pick<MechanicCheck, "tagKeys">,
  menu: readonly MechanicCheck[],
  taken: readonly string[][],
): string[] =>
  menu
    .filter(({ key }) => sameMechanic(key, tagKeys) && !taken.some((keys) => sameMechanic(keys, key)))
    .map(({ name }) => name);

export const sameMechanic = (a: string[], b: string[]): boolean => a.some((key) => b.includes(key));

export function duplicatePreferences(names: string[], data: PreviewData): Map<number, number> {
  const seen: { keys: string[]; index: number }[] = [];
  const duplicates = new Map<number, number>();
  mechanicKeys(names, data).forEach((key, index) => {
    if (key.length === 0) return;
    const previous = seen.find((item) => sameMechanic(item.keys, key));
    if (previous === undefined) seen.push({ keys: key, index });
    else duplicates.set(index, previous.index);
  });
  return duplicates;
}

/** The records that a selected skill can be: more than one while the player must choose a source. */
const possibleIds = ({ resolvedId, status, candidates }: Mapped): string[] =>
  resolvedId !== null ? [resolvedId] : status === "ambiguous" ? candidates : [];

/** The ailments that a selected skill can cause by itself. Each record that the skill can be must cause it. */
export function ailmentSuggestions(matches: readonly Mapped[], data: PreviewData): string[] {
  const facts = requireSkillAilments(data.rules.skillAilments);
  const selected = matches.map(possibleIds).filter((ids) => ids.length > 0);
  return AILMENTS.filter((ailment) => selected.some((ids) => ids.every((id) => facts.get(id)?.causes.includes(ailment))));
}

export function skillSuggestions(matches: readonly Mapped[], data: PreviewData): string[] {
  const byId = new Map(data.objects.skills.map((skill) => [skill.id, skill]));
  const tags = new Set<string>();
  for (const match of matches) {
    const ids = possibleIds(match);
    const first = ids[0] === undefined ? undefined : byId.get(ids[0]);
    for (const tag of first?.tags ?? []) {
      if (ids.every((id) => byId.get(id)?.tags.includes(tag))) tags.add(tag);
    }
  }
  const shared = data.objects.tags.flatMap(({ id, class: tagClass, display }) =>
    tagClass === "mechanic" && display !== null && tags.has(id) ? [{ id, display }] : [],
  );
  if (shared.length === 0) return [];
  const mapped = mapMechanics(shared.map(({ display }) => display), data);
  const names = shared
    .filter(({ id }, index) => {
      const { status, resolvedId } = mapped[index]!;
      return status === "resolved" && resolvedId !== null && mechanicTagIds(resolvedId, data.objects).includes(id);
    })
    .map(({ display }) => display)
    .sort();
  const duplicates = duplicatePreferences(names, data);
  return names.filter((_, index) => !duplicates.has(index));
}

/** An open group shows this number of skills first, and adds this number with each "Show more". */
export const SUGGESTION_STEP = 15;

type ListRanking = Pick<Ranking, "preferences"> &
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

/**
 * Why the list has no skill. The page uses it only when there is none.
 * effects (ruleEffects) gives the names of the rules that removed skills.
 */
export function noListMessage(
  { preferences, requirements = [], exclusions = [], weapon }: ListRanking,
  effects: readonly RuleEffect[] = [],
): string {
  const scored = preferences.some(({ used }) => used);
  if (!scored && !requirements.some(({ applied }) => applied)) {
    if (preferences.length > 0)
      return "The preview cannot score your preferences. Add a different preference to see matching skills.";
    return exclusions.length > 0
      ? "Add a preference or a Must to see skills. “Never use” alone gives no list."
      : "Add a preference to see matching skills.";
  }
  const removed = effects.length > 0 ? removers(effects, weapon).join(", ") : "";
  return removed === ""
    ? "No suggested skill matches your preferences. Change a preference or another choice."
    : `No skill is left. These choices removed the skills: ${removed}. Change one of them.`;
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
