import { z } from "zod";
import { makeBlueprint } from "../blueprint/blueprint.js";
import { mapIntent, snapshotIdOf } from "../intent/map.js";
import { parseBuildIntent } from "../intent/schema.js";
import { modifierSet } from "../objects/modifier-schemas.js";
import { objectSet } from "../objects/schemas.js";
import { hasSpecificHandRequirement, skillSourceWays, UNSTATED_WEAPON_NEED } from "../rank/needs.js";
import { rankSkills, type RankRow } from "../rank/rank.js";
import { unavailableSkillIds } from "./availability.js";
import { hiddenSkillVariants, isBasicWeaponAttack } from "./skill-visibility.js";
import { checkSkillAscendancies } from "./character.js";

export const PREVIEW_DATA_VERSION = "3.3";

// JSON arrays preserve the entries needed to reconstruct the ranking maps and sets.
const entries = <T extends z.ZodType>(value: T) => z.array(z.tuple([z.string(), value]));
const strings = z.array(z.string());
const previewDataSchema = z.strictObject({
  schemaVersion: z.enum(["3.1", PREVIEW_DATA_VERSION]),
  objects: objectSet,
  modifiers: modifierSet,
  negated: entries(strings),
  tagDecisions: entries(entries(z.enum(["add", "uses", "no", "unsure"]))),
  weaponRequirements: entries(z.string()),
  weaponLists: entries(strings),
  itemGrants: entries(strings),
  poe2dbRequirements: entries(z.string()),
  grantOnly: strings,
  inherentOffHandGrants: entries(entries(z.enum(["usable", "not-usable", "unknown"]))),
  ascendancyLinks: entries(strings),
  itemSources: entries(z.strictObject({
    itemClasses: strings,
    itemNames: strings.optional(),
    uniqueModifier: z.boolean(),
    otherModifier: z.boolean(),
    unspawnedModifier: z.boolean(),
  })),
  uncutGemSources: entries(z.string()).optional(),
  /** Skill record ID to its source (skill-sources.ts, SkillSource). Only version 3.1 can be without it. */
  skillSources: entries(z.strictObject({
    kind: z.enum(["gem", "unique-item", "base-item", "ascendancy", "unknown"]),
    names: strings,
    use: z.enum(["cast", "triggered", "unknown"]),
  })).optional(),
}).refine((data) => data.schemaVersion !== PREVIEW_DATA_VERSION || data.skillSources !== undefined, "The preview data has no skill sources.");

export type PreviewDataFile = z.infer<typeof previewDataSchema>;

export function readPreviewData(value: unknown) {
  const data = previewDataSchema.parse(value);
  const snapshotId = snapshotIdOf(data.objects);
  if (snapshotIdOf(data.modifiers) !== snapshotId || data.modifiers.hasUnverifiedPatch !== data.objects.hasUnverifiedPatch) {
    throw new Error("Preview objects and modifiers must use the same snapshot and patch verification status.");
  }
  const rules = {
    negated: new Map(data.negated.map(([id, tags]) => [id, new Set(tags)])),
    tagDecisions: new Map(data.tagDecisions.map(([id, tags]) => [id, new Map(tags)])),
    weaponRequirements: new Map(data.weaponRequirements),
    weaponLists: new Map(data.weaponLists),
    itemGrants: new Map(data.itemGrants.map(([id, items]) => [id, new Set(items)])),
    poe2dbRequirements: new Map(data.poe2dbRequirements),
    grantOnly: new Set(data.grantOnly),
    inherentOffHandGrants: new Map(data.inherentOffHandGrants.map(([id, grants]) => [id, new Map(grants)])),
    ascendancyLinks: new Map(data.ascendancyLinks),
    itemSources: new Map(data.itemSources),
  };
  return {
    objects: data.objects,
    modifiers: data.modifiers,
    snapshotId,
    uncutGemSources: new Map(data.uncutGemSources),
    skillSources: new Map(data.skillSources),
    rules,
    unavailableSkillIds: unavailableSkillIds(data.objects, rules),
    hiddenSkillVariants: hiddenSkillVariants(data.objects.skills, new Set(data.itemSources.filter(([, source]) => source.uniqueModifier).map(([id]) => id))),
  };
}

export type PreviewData = ReturnType<typeof readPreviewData>;

export interface SkillPreviewLabels {
  sources: string[];
  needs: string[];
  showUnknownWeapon: boolean;
  descriptions?: string[];
}

/** The text without its link marks: "[Fire]" becomes "Fire" and "[Fire|fire damage]" becomes "fire damage". */
export const withoutLinkMarks = (text: string): string =>
  text.replace(/\[([^\]|]+)(?:\|([^\]]+))?\]/g, (_mark, key: string, display: string | undefined) => display ?? key);

function skillLabels(row: RankRow, skill: PreviewData["objects"]["skills"][number], data: PreviewData): SkillPreviewLabels {
  const { itemGrants: grants, ascendancyLinks: links, itemSources: sources } = data.rules;
  const sourceData = { grants, links, sources };
  const badges = skillSourceWays(skill, sourceData, data.uncutGemSources);
  const combinedSources = skillSourceWays(skill, sourceData).join(" or ");
  const item = sources.get(skill.id);
  const hasRecordedSource = skill.craftingLevel > 0 || grants.has(skill.id) || links.has(skill.id)
    || (item !== undefined && (item.itemClasses.length > 0 || item.uniqueModifier || item.otherModifier));
  const redundant = hasRecordedSource && row.weaponSource === null && !hasSpecificHandRequirement(skill)
    && row.needs.includes(UNSTATED_WEAPON_NEED);
  return {
    sources: [...new Set(badges)],
    needs: row.needs.filter((need) => need !== combinedSources && (!redundant || need !== UNSTATED_WEAPON_NEED)),
    showUnknownWeapon: row.weapon === "unknown" && !redundant,
    descriptions: [...new Set(skill.grantedSkills.flatMap((granted) => !granted.description?.trim() ? [] : [withoutLinkMarks(granted.description)]))],
  };
}

export function previewSkills(input: unknown, data: PreviewData, top?: number, options?: { includeAllSkillRecords?: boolean }) {
  const parsed = parseBuildIntent(input);
  if (!parsed.ok) return parsed;
  const { intent } = parsed;
  const uniqueRequested = intent.target.mainSkill.sourceType === "unique";
  const visibleSkills = data.objects.skills.filter((skill) => options?.includeAllSkillRecords || uniqueRequested || !data.hiddenSkillVariants.has(skill.id));
  const mapped = mapIntent(intent, data.objects, undefined, data.modifiers, { mainSkillIds: new Set(visibleSkills.map((skill) => skill.id)) });
  const blueprint = makeBlueprint(intent, mapped, data.objects, data.rules);
  const lockedId = blueprint.mainSkill.resolvedId;
  const eligibleSkills = data.objects.skills.filter((skill) => skill.id === lockedId || (!data.unavailableSkillIds.has(skill.id) && (options?.includeAllSkillRecords || !isBasicWeaponAttack(skill))));
  // Check both records against the actual constraints before suppressing a duplicate.
  // A normal gem that the filters reject must not hide a viable item-granted variant.
  const allRanking = options?.includeAllSkillRecords ? null : rankSkills(blueprint, { ...data.objects, skills: eligibleSkills }, { ...data.rules, top: Math.max(1, eligibleSkills.length) });
  const eligibleRows = new Map(allRanking?.rows.map((row) => [row.id, row]) ?? []);
  if (allRanking?.locked && allRanking.locked.weapon !== "not-usable" && !data.unavailableSkillIds.has(allRanking.locked.id)) eligibleRows.set(allRanking.locked.id, allRanking.locked);
  const selectedAdditionalIds = new Set([...mapped.hard.requiredSkills, ...mapped.inspiration.skills].map((skill) => skill.resolvedId));
  const skills = eligibleSkills.filter((skill) => {
    if (skill.id !== lockedId && selectedAdditionalIds.has(skill.id)) return false;
    if (!data.hiddenSkillVariants.has(skill.id) || options?.includeAllSkillRecords) return true;
    const normal = eligibleRows.get(skill.id.replace("/UniqueSkillGem", "/SkillGem"));
    const unique = eligibleRows.get(skill.id);
    return normal === undefined || unique === undefined || normal.weapon === "unknown" || unique.weapon === "unknown" || normal.weapon !== unique.weapon;
  });
  const hiddenUnavailable = visibleSkills.filter((skill) => skill.id !== lockedId && data.unavailableSkillIds.has(skill.id)).length;
  const ranking = rankSkills(blueprint, { ...data.objects, skills }, { ...data.rules, ...(top === undefined ? {} : { top }) });
  if (ranking.locked !== null && data.unavailableSkillIds.has(ranking.locked.id)) {
    ranking.locked.warnings.push("This skill requires equipment marked unavailable for this patch.");
  }
  const labelsById = new Map<string, SkillPreviewLabels>();
  const skillsById = new Map(skills.map((skill) => [skill.id, skill]));
  for (const row of ranking.locked === null ? ranking.rows : [ranking.locked, ...ranking.rows]) {
    const skill = skillsById.get(row.id);
    if (skill !== undefined) labelsById.set(row.id, skillLabels(row, skill, data));
  }
  const characterSources = checkSkillAscendancies(mapped, data);
  return { ok: true as const, mapped, blueprint, ranking, hiddenUnavailable, labelsById, characterSources };
}
