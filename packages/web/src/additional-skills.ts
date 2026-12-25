import type { makeFilters } from "../../data/src/blueprint/filters.js";
import type { SkillRule } from "../../data/src/blueprint/skill-rules.js";
import { compareNames, compareSkills } from "../../data/src/name-order.js";
import type { EquipmentPairCheck } from "../../data/src/rank/weapon-pairs.js";
import { previewSkills, requirementTextOf, weaponTextOf, withoutLinkMarks, type PreviewData } from "../../data/src/preview/browser.js";
import type { checkSkillAscendancies } from "../../data/src/preview/character.js";
import { isTriggeredSkill } from "../../data/src/rank/needs.js";
import type { MappedIntent } from "../../data/src/intent/map.js";
import { BUILD_SOURCE_LABEL, effectText, EVIDENCE_LABEL, type RankMatch } from "../../data/src/rank/rank.js";
import { requirementOf } from "../../data/src/rank/weapons.js";
import { LEVEL_POINTS } from "../../data/src/blueprint/rules.js";
import { initialChoices, MUST, toBuildIntent, type BuildChoices } from "./form.js";

type Skill = PreviewData["objects"]["skills"][number];
export type SkillOption = { skill: Skill; label: string };

export interface RuleGroup {
  /** 1: the skill has each "Must" mechanic. 3: it has a "Never use" mechanic. 2: all other skills. */
  group: 1 | 2 | 3;
  labels: { kind: SkillRule["kind"]; text: string }[];
}

/** The group of each skill in the menu, by record ID. The match rules are those of the ranking. */
export function ruleGroups(
  options: readonly SkillOption[],
  rules: readonly SkillRule[],
  { meets, excluded }: Pick<ReturnType<typeof makeFilters>, "meets" | "excluded">,
): Map<string, RuleGroup> {
  if (rules.length === 0) return new Map();
  const musts = rules.filter(({ kind }) => kind === "must");
  return new Map(
    options.map(({ skill }): [string, RuleGroup] => {
      const never = rules.filter(({ kind, target }) => kind === "never" && excluded(skill, target));
      if (never.length > 0)
        return [
          skill.id,
          { group: 3, labels: never.map(({ kind, mechanic }) => ({ kind, text: `Never use · ${mechanic}` })) },
        ];
      return musts.length > 0 && musts.every(({ target }) => meets(skill, target))
        ? [skill.id, { group: 1, labels: musts.map(({ kind, mechanic }) => ({ kind, text: `Must · ${mechanic}` })) }]
        : [skill.id, { group: 2, labels: [] }];
    }),
  );
}

/** The name order of the skill menus. The record that the plain name means comes before the other records of that name. */
export function compareOptions(a: SkillOption, b: SkillOption): number {
  const plain = ({ skill, label }: SkillOption) => (label === skill.displayName ? 0 : 1);
  const named = ({ skill }: SkillOption) => ({ name: skill.displayName, id: skill.id });
  return compareNames(a.skill.displayName, b.skill.displayName) || plain(a) - plain(b) || compareSkills(named(a), named(b));
}

export function orderAdditionalSkills(
  options: readonly SkillOption[],
  selected: ReadonlySet<string>,
  scores: ReadonlyMap<string, { score: number | null }>,
  groups: ReadonlyMap<string, Pick<RuleGroup, "group">> = new Map(),
) {
  const groupOf = ({ skill }: SkillOption) => groups.get(skill.id)?.group ?? 2;
  return options
    .filter(({ skill }) => !selected.has(skill.id))
    .sort(
      (a, b) =>
        groupOf(a) - groupOf(b) ||
        (scores.get(b.skill.id)?.score ?? -1) - (scores.get(a.skill.id)?.score ?? -1) ||
        compareOptions(a, b),
    );
}

type AscendancyLinks = PreviewData["rules"]["ascendancyLinks"];

/** The ascendancies that give the skill. null when there are none, or when the label already names the source. */
export function ascendancyNote({ skill, label }: SkillOption, links: AscendancyLinks): string | null {
  const grants = links.get(skill.id) ?? [];
  return grants.length > 0 && label === skill.displayName ? `${grants.join(", ")} skill` : null;
}

/**
 * Puts the skills of the selected ascendancy first, as in the main skill menu. Each part keeps its order.
 * A skill with a "Never use" mechanic stays in the last group.
 */
export function ascendancyFirst(
  ordered: readonly SkillOption[],
  links: AscendancyLinks,
  ascendancy: string,
  groups: ReadonlyMap<string, Pick<RuleGroup, "group">> = new Map(),
): { options: SkillOption[]; dividerBefore: string | undefined } {
  const isFirst = ({ skill }: SkillOption) =>
    (links.get(skill.id) ?? []).includes(ascendancy) && groups.get(skill.id)?.group !== 3;
  const first = ordered.filter(isFirst);
  const others = ordered.filter((option) => !isFirst(option));
  return { options: [...first, ...others], dividerBefore: first.length > 0 ? others[0]?.label : undefined };
}

/** Score without equipment or selection filters, using the existing ranking rules. A "Must" gives no points and removes no skill here. */
export function scoreAdditionalSkills(data: PreviewData, selected: BuildChoices["preferences"]) {
  const preferences = selected.filter(({ weight }) => weight !== MUST);
  const rank = (scored: BuildChoices["preferences"]) =>
    previewSkills(
      toBuildIntent({ ...initialChoices, preferences: scored }),
      data,
      Math.max(1, data.objects.skills.length),
      { includeAllSkillRecords: true },
    );
  const result = rank(preferences);
  // The information box needs the snapshot also when the preferences are not a valid intent.
  const base = result.ok ? result : rank([]);
  const unscored = result.ok
    ? result.ranking.preferences.filter((preference) => !preference.used).map((preference) => preference.requestedName)
    : preferences.map((preference) => preference.mechanic);
  const noUsablePreferences = preferences.length > 0 && unscored.length === preferences.length;
  return {
    rows: new Map(
      result.ok
        ? result.ranking.rows.map(
            (row) => [row.id, { score: noUsablePreferences ? null : row.score, matches: row.matches }] as const,
          )
        : [],
    ),
    unscored,
    ranking: base.ok ? base.ranking : undefined,
  };
}

export interface WeaponCheck {
  unavailable: boolean;
  reason: string | undefined;
  /** The reason is information and not a warning. */
  isNeutral?: boolean;
}

export function additionalWeaponCheck(
  skill: Skill,
  data: PreviewData,
  filters: ReturnType<typeof makeFilters>,
  weaponId: string | null,
  offHandId: string | null,
  pair: EquipmentPairCheck | null,
  equipmentPending: boolean,
): WeaponCheck {
  if (equipmentPending || pair?.state === "conflict")
    return { unavailable: false, reason: "Weapon compatibility not checked" };
  if (filters.mayUseHollowPalm(skill, weaponId, offHandId))
    return { unavailable: false, reason: "Unarmed: may need Hollow Palm; passive not checked" };
  const answer = filters.lockedAnswerOf(skill, weaponId, offHandId, pair);
  const requirement = data.rules.weaponRequirements.get(skill.id);
  if (weaponId !== "Unarmed" && answer?.state === "not-usable" && requirement) {
    const parsed = requirementOf(requirement);
    const needText = requirementTextOf(skill.id, data.rules);
    const reason =
      parsed.kind === "weapons" && parsed.equipment === undefined
        ? `Requires weapon change: ${needText}`
        : `Selected equipment cannot use this skill. Requires: ${needText}`;
    return { unavailable: true, reason };
  }
  if (answer?.state === "unknown" || answer?.state === "not-usable") {
    const known = weaponTextOf(skill.id, answer.state, { weaponId, offHandId }, data);
    if (known === undefined) return { unavailable: false, reason: "Weapon compatibility not checked" };
    return { unavailable: false, reason: known.text, ...(known.isNeutral ? { isNeutral: true } : {}) };
  }
  return { unavailable: false, reason: undefined };
}

/** Exact labels or unambiguous names resolve to the same record for typed input. */
export function resolveAdditionalOption(value: string, options: readonly SkillOption[]) {
  const key = value.trim().toLowerCase();
  const labels = options.filter(({ label }) => label.toLowerCase() === key);
  if (labels.length === 1) return labels[0];
  const names = options.filter(({ skill }) => skill.displayName.toLowerCase() === key);
  return names.length === 1 ? names[0] : undefined;
}

export function describePreferenceMatch(match: RankMatch): string {
  const evidence =
    match.evidence === "tag"
      ? "skill tag"
      : match.evidence === "effect"
        ? (match.lines ?? []).map(effectText).join("; ")
        : match.evidence === "causes"
          ? EVIDENCE_LABEL.causes
          : match.source !== undefined
            ? BUILD_SOURCE_LABEL[match.source]
            : "text-based match; conditions not confirmed";
  return `${match.preference} +${match.points} (${evidence})`;
}

/** The match comes from the skill text. The page marks it with "*". That a skill can cause an ailment is a fact of the game data. A build tag names its source. */
export const isTextMatch = ({ evidence, source }: Pick<RankMatch, "evidence" | "source">): boolean =>
  evidence === "build" ? source === "text" : evidence !== "tag" && evidence !== "effect" && evidence !== "causes";
export const TEXT_MATCH_NOTE = "* means a text match with unconfirmed conditions.";

/** Present the existing points without changing the ranking calculation. */
export function preferenceMatchLabels(matches: readonly RankMatch[]) {
  return [...matches]
    .sort((a, b) => b.points - a.points)
    .map((match) => ({
      label: `${match.preference} · ${match.points === LEVEL_POINTS.high ? "High" : match.points === LEVEL_POINTS.medium ? "Medium" : match.points === LEVEL_POINTS.low ? "Low" : "Weight unknown"} +${match.points}${isTextMatch(match) ? " (text match, unconfirmed)" : ""}`,
      shortLabel: `${match.preference}${isTextMatch(match) ? "*" : ""} · ${match.points === LEVEL_POINTS.high ? "High" : match.points === LEVEL_POINTS.medium ? "Medium" : match.points === LEVEL_POINTS.low ? "Low" : "Weight unknown"}`,
      description: describePreferenceMatch(match),
    }));
}

export function additionalSkillDescriptions(skill: Skill): string[] {
  return [
    ...new Set(
      skill.grantedSkills.flatMap((grant) => (grant.description?.trim() ? [withoutLinkMarks(grant.description)] : [])),
    ),
  ];
}

type CharacterSources = ReturnType<typeof checkSkillAscendancies>;

/**
 * The record and the character requirement of each selected skill, in the order of the page.
 * The mapped data has one list for each role, so the place in the list counts only the skills with the same role.
 */
export function additionalSkillRecords(
  skills: BuildChoices["additionalSkills"],
  mapped: MappedIntent | undefined,
  characterSources: CharacterSources | undefined,
) {
  return skills.map((skill, index) => {
    const place = skills.slice(0, index).filter((item) => item.mode === skill.mode).length;
    return skill.mode === "required"
      ? { skill, record: mapped?.hard.requiredSkills[place], requirement: characterSources?.required[place] }
      : { skill, record: mapped?.inspiration.skills[place], requirement: characterSources?.interested[place] };
  });
}

/** What the page shows for each selected additional skill. */
export function additionalSkillRows(
  skills: BuildChoices["additionalSkills"],
  {
    data,
    mapped,
    characterSources,
    labels,
    checks,
  }: {
    data: PreviewData | undefined;
    mapped: MappedIntent | undefined;
    characterSources: CharacterSources | undefined;
    labels: ReadonlyMap<string, string>;
    checks: ReadonlyMap<string, Pick<WeaponCheck, "reason" | "isNeutral">>;
  },
) {
  return additionalSkillRecords(skills, mapped, characterSources).map(
    ({ skill: { name, mode }, record, requirement }) => {
      const skill = data?.objects.skills.find((item) => item.id === record?.resolvedId);
      const label = skill ? (labels.get(skill.id) ?? name) : name;
      return {
        /** null when the name has no record, so there is no information on it. */
        id: skill?.id ?? null,
        name,
        mode,
        /** The source part of the label. A plain name has none. */
        source: label.startsWith(`${name} · `) ? label.slice(name.length + 3) : null,
        triggered: skill !== undefined && isTriggeredSkill(skill),
        /** Why the name has no record. */
        problem:
          record === undefined || record.status === "resolved" ? null : (record.reason ?? `Skill ${record.status}.`),
        requirement,
        weaponReason: checks.get(label)?.reason,
        /** The weapon reason is information and not a warning. */
        weaponIsNeutral: checks.get(label)?.isNeutral === true,
      };
    },
  );
}
