import type { makeFilters } from "../../data/src/blueprint/filters.js";
import type { SkillRule } from "../../data/src/blueprint/skill-rules.js";
import type { EquipmentPairCheck } from "../../data/src/rank/weapon-pairs.js";
import { previewSkills, withoutLinkMarks, type PreviewData } from "../../data/src/preview/browser.js";
import type { checkSkillAscendancies } from "../../data/src/preview/character.js";
import { isTriggeredSkill, skillSourceWays } from "../../data/src/rank/needs.js";
import type { MappedIntent } from "../../data/src/intent/map.js";
import { effectText, type RankMatch } from "../../data/src/rank/rank.js";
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

export function orderAdditionalSkills(
  options: readonly SkillOption[],
  selected: ReadonlySet<string>,
  scores: ReadonlyMap<string, { score: number | null }>,
  groups: ReadonlyMap<string, Pick<RuleGroup, "group">> = new Map(),
) {
  const groupOf = ({ skill }: SkillOption) => groups.get(skill.id)?.group ?? 2;
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return options
    .filter(({ skill }) => !selected.has(skill.id))
    .sort(
      (a, b) =>
        groupOf(a) - groupOf(b) ||
        (scores.get(b.skill.id)?.score ?? -1) - (scores.get(a.skill.id)?.score ?? -1) ||
        compare(a.skill.displayName, b.skill.displayName) ||
        compare(a.skill.id, b.skill.id),
    );
}

/** Score without equipment or selection filters, using the existing ranking rules. A "Must" gives no points and removes no skill here. */
export function scoreAdditionalSkills(data: PreviewData, selected: BuildChoices["preferences"]) {
  const preferences = selected.filter(({ weight }) => weight !== MUST);
  const result = previewSkills(
    toBuildIntent({ ...initialChoices, preferences }),
    data,
    Math.max(1, data.objects.skills.length),
    { includeAllSkillRecords: true },
  );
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
  };
}

export function additionalWeaponCheck(
  skill: Skill,
  data: PreviewData,
  filters: ReturnType<typeof makeFilters>,
  weaponId: string | null,
  offHandId: string | null,
  pair: EquipmentPairCheck | null,
  equipmentPending: boolean,
) {
  if (equipmentPending || pair?.state === "conflict")
    return { unavailable: false, reason: "Weapon compatibility not checked" };
  if (filters.mayUseHollowPalm(skill, weaponId, offHandId))
    return { unavailable: false, reason: "Unarmed: may need Hollow Palm; passive not checked" };
  const answer = filters.lockedAnswerOf(skill, weaponId, offHandId, pair);
  const requirement = data.rules.weaponRequirements.get(skill.id);
  if (weaponId !== "Unarmed" && answer?.state === "not-usable" && requirement) {
    const parsed = requirementOf(requirement);
    const reason =
      parsed.kind === "weapons" && parsed.equipment === undefined
        ? `Requires weapon change: ${requirement}`
        : `Selected equipment cannot use this skill. Requires: ${requirement}`;
    return { unavailable: true, reason };
  }
  if (answer?.state === "unknown" || answer?.state === "not-usable")
    return { unavailable: false, reason: "Weapon compatibility not checked" };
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
        : "text-based match; conditions not confirmed";
  return `${match.preference} +${match.points} (${evidence})`;
}

/** The match comes from the skill text. The page marks it with "*". */
export const isTextMatch = ({ evidence }: Pick<RankMatch, "evidence">): boolean =>
  evidence !== "tag" && evidence !== "effect";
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
    scores,
  }: {
    data: PreviewData | undefined;
    mapped: MappedIntent | undefined;
    characterSources: CharacterSources | undefined;
    labels: ReadonlyMap<string, string>;
    checks: ReadonlyMap<string, { reason: string | undefined }>;
    scores: ReturnType<typeof scoreAdditionalSkills>["rows"];
  },
) {
  return additionalSkillRecords(skills, mapped, characterSources).map(
    ({ skill: { name, mode }, record, requirement }) => {
      const skill = data?.objects.skills.find((item) => item.id === record?.resolvedId);
      const label = skill ? (labels.get(skill.id) ?? name) : name;
      const match = skill ? scores.get(skill.id) : undefined;
      return {
        name,
        mode,
        /** The source part of the label. A plain name has none. */
        source: label.startsWith(`${name} · `) ? label.slice(name.length + 3) : null,
        triggered: skill !== undefined && isTriggeredSkill(skill),
        requirement,
        weaponReason: checks.get(label)?.reason,
        score: match?.score ?? null,
        matches: (match?.matches ?? []).map(describePreferenceMatch),
        sources:
          skill && data
            ? skillSourceWays(
                skill,
                {
                  grants: data.rules.itemGrants,
                  links: data.rules.ascendancyLinks,
                  sources: data.rules.itemSources,
                },
                data.uncutGemSources,
              )
            : [],
      };
    },
  );
}
