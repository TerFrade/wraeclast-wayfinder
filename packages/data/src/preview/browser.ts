import { z } from "zod";
import { makeBlueprint } from "../blueprint/blueprint.js";
import { BUILD_TAGS, type BuildTagId } from "../build-tags/definitions.js";
import { makeFilters } from "../blueprint/filters.js";
import { campaignPageSchema } from "../campaign/page-schema.js";
import { sampleGuideSchema } from "../guide/sample-guide-schema.js";
import { ruleProblems, skillRules, type RuleProblem, type SkillRole } from "../blueprint/skill-rules.js";
import { mapIntent, snapshotIdOf, type Mapped } from "../intent/map.js";
import { parseBuildIntent } from "../intent/schema.js";
import { AILMENTS } from "../mechanics/ailment-names.js";
import { combinationSkillSchema } from "../mechanics/combination-schema.js";
import { modifierSet } from "../objects/modifier-schemas.js";
import { objectSet } from "../objects/schemas.js";
import { hidesUnstatedWeaponNeed, statedNeedText } from "../rank/needs.js";
import { rankSkills } from "../rank/rank.js";
import { hasNamedItem, type SelectedEquipment } from "../rank/weapon-texts.js";
import type { WeaponState } from "../rank/weapons.js";
import { unavailableSkillIds } from "./availability.js";
import { hiddenSkillVariants, isBasicWeaponAttack, isEmptyRecord, offeredSkills, uniqueSourceIds } from "./skill-visibility.js";
import { checkSkillAscendancies } from "./character.js";
import { skillOptionLabels } from "./skill-labels.js";

export const PREVIEW_DATA_VERSION = "3.10";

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
  /** Skill record ID to its ailments (mechanics/ailments.ts, SkillAilments). Only version 3.1 can be without it. */
  skillAilments: entries(z.strictObject({ causes: z.array(z.enum(AILMENTS)), uses: z.array(z.enum(AILMENTS)) })).optional(),
  /** Skill record ID to its build tags with their sources (build-tags/facts.ts). A support is not here (D-124). Only version 3.1 can be without it. */
  buildTags: entries(z.array(z.tuple([z.enum(BUILD_TAGS.map(({ id }) => id) as [BuildTagId, ...BuildTagId[]]), z.strictObject({
    answer: z.enum(["yes", "not known"]),
    source: z.enum(["stat", "type", "text", "reviewed text", "hidden stat"]),
    from: z.string(),
  })]))).optional(),
  /** Skill record ID to its facts and needs for the combinations (mechanics/combinations.ts). Only version 3.1 can be without it. */
  combinationSkills: entries(combinationSkillSchema).optional(),
  weaponRequirements: entries(z.string()),
  weaponLists: entries(strings),
  itemGrants: entries(strings),
  poe2dbRequirements: entries(z.string()),
  grantOnly: strings,
  /** The skill record IDs with the text "No weapon requirement listed" (rank/needs.ts, noWeaponRequirementIds). Only version 3.1 can be without it. */
  noWeaponRequirement: strings.optional(),
  /** Skill record ID to its specific weapon text (rank/weapon-texts.ts). Only version 3.1 can be without it. */
  weaponTexts: entries(z.string()).optional(),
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
  /** The finished sample guides (guide/sample-guides.ts). Only version 3.1 can be without them. */
  sampleGuides: z.array(sampleGuideSchema).min(1).optional(),
  /** The finished texts of the campaign rewards (campaign/page.ts). Only version 3.1 can be without them. */
  campaign: campaignPageSchema.optional(),
}).refine((data) => data.schemaVersion !== PREVIEW_DATA_VERSION || data.skillSources !== undefined, "The preview data has no skill sources.")
  .refine((data) => data.schemaVersion !== PREVIEW_DATA_VERSION || data.skillEffects !== undefined, "The preview data has no skill effect links.")
  .refine((data) => data.schemaVersion !== PREVIEW_DATA_VERSION || data.skillAilments !== undefined, "The preview data has no ailment facts.")
  .refine((data) => data.schemaVersion !== PREVIEW_DATA_VERSION || data.buildTags !== undefined, "The preview data has no build tags.")
  .refine((data) => data.schemaVersion !== PREVIEW_DATA_VERSION || data.combinationSkills !== undefined, "The preview data has no combination facts.")
  .refine((data) => data.schemaVersion !== PREVIEW_DATA_VERSION || data.noWeaponRequirement !== undefined, "The preview data has no list of skills without a weapon requirement.")
  .refine((data) => data.schemaVersion !== PREVIEW_DATA_VERSION || data.weaponTexts !== undefined, "The preview data has no weapon texts.")
  .refine((data) => data.schemaVersion !== PREVIEW_DATA_VERSION || data.sampleGuides !== undefined, "The preview data has no sample guides.")
  .refine((data) => data.schemaVersion !== PREVIEW_DATA_VERSION || data.campaign !== undefined, "The preview data has no campaign rewards.");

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
    skillAilments: data.skillAilments && new Map(data.skillAilments),
    buildTags: data.buildTags && new Map(data.buildTags.map(([id, tags]) => [id, new Map(tags)])),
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
    combinationSkills: data.combinationSkills && new Map(data.combinationSkills),
    noWeaponRequirement: new Set(data.noWeaponRequirement),
    weaponTexts: new Map(data.weaponTexts),
    sampleGuides: data.sampleGuides,
    campaign: data.campaign,
    rules,
    unavailableSkillIds: unavailableSkillIds(data.objects, rules),
    hiddenSkillVariants: hiddenSkillVariants(data.objects.skills, uniqueSourceIds(itemSources)),
  };
}

export type PreviewData = ReturnType<typeof readPreviewData>;

export interface SkillPreviewLabels {
  /** The name of the record for the player (skill-labels.ts). */
  label: string;
  /** The warning about the weapon of the build. null when there is none. */
  weaponWarning: string | null;
}

export const UNKNOWN_WEAPON = "Weapon compatibility unknown";

/**
 * The stated weapon need of a skill that has a PoB text, for the places that refuse equipment or name the need. It also
 * names the poe2db need when the two sources differ. undefined when PoB states no need.
 */
export const requirementTextOf = (skillId: string, { weaponRequirements, poe2dbRequirements }: Pick<PreviewData["rules"], "weaponRequirements" | "poe2dbRequirements">): string | undefined =>
  weaponRequirements.has(skillId) ? statedNeedText(skillId, { requirements: weaponRequirements, poe2db: poe2dbRequirements })?.text : undefined;

export interface WeaponText {
  text: string;
  /** The text is information and not a warning. */
  isNeutral: boolean;
}

/**
 * What the data says about a skill whose weapon answer is not "usable". Each place of the page uses this function (D-105).
 * undefined when the data says nothing more. The place then shows its own text for an unknown answer. A place with
 * incomplete equipment or equipment in conflict does not call it. When the selected
 * equipment already has the shield or the granting weapon of the text, the doubt has a different cause, so the text does
 * not show.
 */
export function weaponTextOf(
  skillId: string,
  state: WeaponState | null | undefined,
  equipment: SelectedEquipment,
  { weaponTexts, noWeaponRequirement, rules }: Pick<PreviewData, "weaponTexts" | "noWeaponRequirement" | "rules">,
): WeaponText | undefined {
  if (state !== "unknown" && state !== "not-usable") return undefined;
  if (hasNamedItem(skillId, equipment, { requirements: rules.weaponRequirements, poe2db: rules.poe2dbRequirements, grants: rules.itemGrants })) return undefined;
  const text = weaponTexts.get(skillId);
  if (text !== undefined) return { text, isNeutral: false };
  return state === "unknown" && noWeaponRequirement.has(skillId) ? { text: "No weapon requirement listed", isNeutral: true } : undefined;
}

/** The text without its link marks: "[Fire]" becomes "Fire" and "[Fire|fire damage]" becomes "fire damage". */
export const withoutLinkMarks = (text: string): string =>
  text.replace(/\[([^\]|]+)(?:\|([^\]]+))?\]/g, (_mark, key: string, display: string | undefined) => display ?? key);

export interface PreviewOptions {
  /** Ranks each skill record, also those that no menu offers. The command-line tool ranks these. */
  includeAllSkillRecords?: boolean;
  /**
   * Keeps the selected additional skills in the ranking, also a record that the duplicate rule hides.
   * The weapon, a "Must" and a "Never use" can still remove them.
   */
  keepSelectedSkills?: boolean;
}

export function previewSkills(input: unknown, data: PreviewData, top?: number, options?: PreviewOptions) {
  const parsed = parseBuildIntent(input);
  if (!parsed.ok) return parsed;
  const { intent } = parsed;
  const uniqueRequested = intent.target.mainSkill.sourceType === "unique";
  const visibleSkills = data.objects.skills.filter((skill) => options?.includeAllSkillRecords || uniqueRequested || !data.hiddenSkillVariants.has(skill.id));
  const mapped = mapIntent(intent, data.objects, undefined, data.modifiers, offeredSkills(data.objects.skills, data));
  const blueprint = makeBlueprint(intent, mapped, data.objects, data.rules);
  // The mapper refuses a record that no menu offers, so the locked skill is always one of the eligible skills.
  const lockedId = blueprint.mainSkill.resolvedId;
  const eligibleSkills = data.objects.skills.filter((skill) => !data.unavailableSkillIds.has(skill.id) && (options?.includeAllSkillRecords || !(isBasicWeaponAttack(skill) || isEmptyRecord(skill))));
  // Check both records against the actual constraints before suppressing a duplicate.
  // A normal gem that the filters reject must not hide a viable item-granted variant.
  const allRanking = options?.includeAllSkillRecords ? null : rankSkills(blueprint, { ...data.objects, skills: eligibleSkills }, { ...data.rules, top: Math.max(1, eligibleSkills.length) });
  const eligibleRows = new Map(allRanking?.rows.map((row) => [row.id, row]) ?? []);
  if (allRanking?.locked && allRanking.locked.weapon !== "not-usable") eligibleRows.set(allRanking.locked.id, allRanking.locked);
  const selectedAdditionalIds = new Set([...mapped.hard.requiredSkills, ...mapped.inspiration.skills].map((skill) => skill.resolvedId));
  const skills = eligibleSkills.filter((skill) => {
    if (skill.id !== lockedId && selectedAdditionalIds.has(skill.id)) return options?.keepSelectedSkills === true;
    if (!data.hiddenSkillVariants.has(skill.id) || options?.includeAllSkillRecords) return true;
    const normal = eligibleRows.get(skill.id.replace("/UniqueSkillGem", "/SkillGem"));
    const unique = eligibleRows.get(skill.id);
    return normal === undefined || unique === undefined || normal.weapon === "unknown" || unique.weapon === "unknown" || normal.weapon !== unique.weapon;
  });
  const hiddenUnavailable = visibleSkills.filter((skill) => data.unavailableSkillIds.has(skill.id)).length;
  const ranking = rankSkills(blueprint, { ...data.objects, skills }, { ...data.rules, ...(top === undefined ? {} : { top }) });
  const labels = skillOptionLabels(data);
  // With a conflict or an off-hand item that has no record, the warnings stay for all skills.
  const { weapon, offHand, equipmentPair } = blueprint;
  const equipmentIsOpen = equipmentPair?.state === "conflict" || (offHand?.mode === "must_use" && offHand.resolvedId === null);
  const equipment = { weaponId: weapon.resolvedId, offHandId: offHand?.resolvedId ?? null };
  const labelsById = new Map<string, SkillPreviewLabels>();
  const skillsById = new Map(skills.map((skill) => [skill.id, skill]));
  for (const row of ranking.locked === null ? ranking.rows : [ranking.locked, ...ranking.rows]) {
    const skill = skillsById.get(row.id);
    if (skill === undefined) continue;
    const { itemGrants: grants, ascendancyLinks: links, itemSources: sources } = data.rules;
    const warningOf = (): string | null => {
      if (row.weapon !== "unknown") return null;
      const known = equipmentIsOpen ? undefined : weaponTextOf(skill.id, row.weapon, equipment, data);
      if (known !== undefined) return known.isNeutral ? null : known.text;
      return hidesUnstatedWeaponNeed(skill, row.needs, row.weaponSource, { grants, links, sources }) ? null : UNKNOWN_WEAPON;
    };
    labelsById.set(row.id, { label: labels.get(row.id) ?? row.name, weaponWarning: warningOf() });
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
