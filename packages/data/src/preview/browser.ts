import { z } from "zod";
import { makeBlueprint } from "../blueprint/blueprint.js";
import { makeFilters } from "../blueprint/filters.js";
import { ruleProblems, skillRules, type RuleProblem, type SkillRole } from "../blueprint/skill-rules.js";
import { mapIntent, snapshotIdOf, type Mapped } from "../intent/map.js";
import { parseBuildIntent } from "../intent/schema.js";
import { modifierSet } from "../objects/modifier-schemas.js";
import { objectSet } from "../objects/schemas.js";
import { hasSpecificHandRequirement, skillSourceWays, UNSTATED_WEAPON_NEED } from "../rank/needs.js";
import { rankSkills, type RankRow } from "../rank/rank.js";
import { unavailableSkillIds } from "./availability.js";
import { hiddenSkillVariants, isBasicWeaponAttack, offeredSkills, uniqueSourceIds } from "./skill-visibility.js";
import { checkSkillAscendancies } from "./character.js";
import { skillOptionLabels } from "./skill-labels.js";

export const PREVIEW_DATA_VERSION = "3.4";

// JSON arrays preserve the entries needed to reconstruct the ranking maps and sets.
const entries = <T extends z.ZodType>(value: T) => z.array(z.tuple([z.string(), value]));
const strings = z.array(z.string());
const previewDataSchema = z.strictObject({
  schemaVersion: z.enum(["3.1", PREVIEW_DATA_VERSION]),
  objects: objectSet,
  modifiers: modifierSet,
  negated: entries(strings),
  tagDecisions: entries(entries(z.enum(["add", "uses", "no", "unsure"]))),
  /** Skill record ID to modifier ID to the game texts (objects/skill-effects.ts, EffectLine). Only version 3.1 can be without it. */
  skillEffects: entries(entries(z.array(z.strictObject({
    texts: z.array(z.strictObject({ levels: z.array(z.number().int()), text: z.string() })),
    helps: z.boolean(),
  })))).optional(),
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
}).refine((data) => data.schemaVersion !== PREVIEW_DATA_VERSION || data.skillSources !== undefined, "The preview data has no skill sources.")
  .refine((data) => data.schemaVersion !== PREVIEW_DATA_VERSION || data.skillEffects !== undefined, "The preview data has no skill effect links.");

export type PreviewDataFile = z.infer<typeof previewDataSchema>;

export function readPreviewData(value: unknown) {
  const data = previewDataSchema.parse(value);
  const snapshotId = snapshotIdOf(data.objects);
  if (snapshotIdOf(data.modifiers) !== snapshotId || data.modifiers.hasUnverifiedPatch !== data.objects.hasUnverifiedPatch) {
    throw new Error("Preview objects and modifiers must use the same snapshot and patch verification status.");
  }
  const itemSources = new Map(data.itemSources);
  const rules = {
    negated: new Map(data.negated.map(([id, tags]) => [id, new Set(tags)])),
    tagDecisions: new Map(data.tagDecisions.map(([id, tags]) => [id, new Map(tags)])),
    skillEffects: data.skillEffects && new Map(data.skillEffects.map(([id, effects]) => [id, new Map(effects)])),
    weaponRequirements: new Map(data.weaponRequirements),
    weaponLists: new Map(data.weaponLists),
    itemGrants: new Map(data.itemGrants.map(([id, items]) => [id, new Set(items)])),
    poe2dbRequirements: new Map(data.poe2dbRequirements),
    grantOnly: new Set(data.grantOnly),
    inherentOffHandGrants: new Map(data.inherentOffHandGrants.map(([id, grants]) => [id, new Map(grants)])),
    ascendancyLinks: new Map(data.ascendancyLinks),
    itemSources,
  };
  return {
    objects: data.objects,
    modifiers: data.modifiers,
    snapshotId,
    uncutGemSources: new Map(data.uncutGemSources),
    skillSources: new Map(data.skillSources),
    rules,
    unavailableSkillIds: unavailableSkillIds(data.objects, rules),
    hiddenSkillVariants: hiddenSkillVariants(data.objects.skills, uniqueSourceIds(itemSources)),
  };
}

export type PreviewData = ReturnType<typeof readPreviewData>;

export interface SkillPreviewLabels {
  /** The name of the record for the player (skill-labels.ts). */
  label: string;
  sources: string[];
  needs: string[];
  showUnknownWeapon: boolean;
  descriptions?: string[];
}

/** The text without its link marks: "[Fire]" becomes "Fire" and "[Fire|fire damage]" becomes "fire damage". */
export const withoutLinkMarks = (text: string): string =>
  text.replace(/\[([^\]|]+)(?:\|([^\]]+))?\]/g, (_mark, key: string, display: string | undefined) => display ?? key);

function skillLabels(row: RankRow, label: string, skill: PreviewData["objects"]["skills"][number], data: PreviewData): SkillPreviewLabels {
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
    label,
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
  const mapped = mapIntent(intent, data.objects, undefined, data.modifiers, offeredSkills(data.objects.skills, data));
  const blueprint = makeBlueprint(intent, mapped, data.objects, data.rules);
  // The mapper refuses a record that no menu offers, so the locked skill is always one of the eligible skills.
  const lockedId = blueprint.mainSkill.resolvedId;
  const eligibleSkills = data.objects.skills.filter((skill) => !data.unavailableSkillIds.has(skill.id) && (options?.includeAllSkillRecords || !isBasicWeaponAttack(skill)));
  // Check both records against the actual constraints before suppressing a duplicate.
  // A normal gem that the filters reject must not hide a viable item-granted variant.
  const allRanking = options?.includeAllSkillRecords ? null : rankSkills(blueprint, { ...data.objects, skills: eligibleSkills }, { ...data.rules, top: Math.max(1, eligibleSkills.length) });
  const eligibleRows = new Map(allRanking?.rows.map((row) => [row.id, row]) ?? []);
  if (allRanking?.locked && allRanking.locked.weapon !== "not-usable") eligibleRows.set(allRanking.locked.id, allRanking.locked);
  const selectedAdditionalIds = new Set([...mapped.hard.requiredSkills, ...mapped.inspiration.skills].map((skill) => skill.resolvedId));
  const skills = eligibleSkills.filter((skill) => {
    if (skill.id !== lockedId && selectedAdditionalIds.has(skill.id)) return false;
    if (!data.hiddenSkillVariants.has(skill.id) || options?.includeAllSkillRecords) return true;
    const normal = eligibleRows.get(skill.id.replace("/UniqueSkillGem", "/SkillGem"));
    const unique = eligibleRows.get(skill.id);
    return normal === undefined || unique === undefined || normal.weapon === "unknown" || unique.weapon === "unknown" || normal.weapon !== unique.weapon;
  });
  const hiddenUnavailable = visibleSkills.filter((skill) => data.unavailableSkillIds.has(skill.id)).length;
  const ranking = rankSkills(blueprint, { ...data.objects, skills }, { ...data.rules, ...(top === undefined ? {} : { top }) });
  const labels = skillOptionLabels(data);
  const labelsById = new Map<string, SkillPreviewLabels>();
  const skillsById = new Map(skills.map((skill) => [skill.id, skill]));
  for (const row of ranking.locked === null ? ranking.rows : [ranking.locked, ...ranking.rows]) {
    const skill = skillsById.get(row.id);
    if (skill !== undefined) labelsById.set(row.id, skillLabels(row, labels.get(row.id) ?? row.name, skill, data));
  }
  const characterSources = checkSkillAscendancies(mapped, data, labels);

  const playerRules = skillRules(mapped, data.objects);
  const filters = makeFilters(data.objects, data.rules);
  const allSkills = new Map(data.objects.skills.map((skill) => [skill.id, skill]));
  const problemsOf = (id: string | null, role: SkillRole): RuleProblem[] => {
    const skill = id === null ? undefined : allSkills.get(id);
    return skill === undefined ? [] : ruleProblems({ skill, label: labels.get(skill.id) ?? skill.displayName, role }, playerRules, filters, data.snapshotId);
  };
  const { mainSkill, requiredSkills } = mapped.hard;
  const ofRole = (matches: readonly Mapped[], role: SkillRole) => matches.flatMap((match) => problemsOf(match.resolvedId, role));
  return {
    ok: true as const,
    mapped,
    blueprint,
    ranking,
    hiddenUnavailable,
    labelsById,
    characterSources,
    /** What the "Must" and "Never use" rules mean for the selected skills. */
    ruleProblems: [...ofRole([mainSkill], "main"), ...ofRole(requiredSkills, "required"), ...ofRole(mapped.inspiration.skills, "interested")],
    /** The warnings of the "Never use" rules for the ranked skills, by record ID. */
    rowProblems: new Map(playerRules.length === 0 ? [] : ranking.rows.flatMap((row) => {
      const problems = problemsOf(row.id, "suggested");
      return problems.length === 0 ? [] : [[row.id, problems] as const];
    })),
  };
}
