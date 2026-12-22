import type { makeFilters } from "../../data/src/blueprint/filters.js";
import type { EquipmentPairCheck } from "../../data/src/rank/weapon-pairs.js";
import { previewSkills, type PreviewData } from "../../data/src/preview/browser.js";
import type { RankMatch } from "../../data/src/rank/rank.js";
import { requirementOf } from "../../data/src/rank/weapons.js";
import { LEVEL_POINTS } from "../../data/src/blueprint/rules.js";
import { initialChoices, toBuildIntent, type BuildChoices } from "./form.js";

type Skill = PreviewData["objects"]["skills"][number];
export type SkillOption = { skill: Skill; label: string };

export function orderAdditionalSkills(
  options: readonly SkillOption[],
  selected: ReadonlySet<string>,
  scores: ReadonlyMap<string, { score: number | null }>,
) {
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return options
    .filter(({ skill }) => !selected.has(skill.id))
    .sort(
      (a, b) =>
        (scores.get(b.skill.id)?.score ?? -1) - (scores.get(a.skill.id)?.score ?? -1) ||
        compare(a.skill.displayName, b.skill.displayName) ||
        compare(a.skill.id, b.skill.id),
    );
}

/** Score without equipment or selection filters, using the existing ranking rules. */
export function scoreAdditionalSkills(data: PreviewData, preferences: BuildChoices["preferences"]) {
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
      : match.evidence === "skill-kind"
        ? "skill type"
        : "text-based match; conditions not confirmed";
  return `${match.preference} +${match.points} (${evidence})`;
}

/** The match comes from the skill text. The page marks it with "*". */
export const isTextMatch = ({ evidence }: Pick<RankMatch, "evidence">): boolean =>
  evidence !== "tag" && evidence !== "skill-kind";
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
      skill.grantedSkills.flatMap((grant) =>
        grant.description?.trim()
          ? [
              grant.description.replace(
                /\[([^\]|]+)(?:\|([^\]]+))?\]/g,
                (_mark, key: string, display: string | undefined) => display ?? key,
              ),
            ]
          : [],
      ),
    ),
  ];
}
