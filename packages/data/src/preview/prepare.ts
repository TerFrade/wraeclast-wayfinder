import { combinationSkills, loadAilmentFacts, skillAilmentsOf } from "../mechanics/load.js";
import { buildObjects } from "../objects/build.js";
import { buildModifiers } from "../objects/modifiers.js";
import { loadSkillEffects } from "../objects/skill-effects.js";
import { loadAscendancyLinks, loadInherentOffHandGrants, loadItemGrants, loadSkillSourceItems, loadWeaponLists, loadWeaponRequirements } from "../rank/load-ranking-data.js";
import { negatedMentions } from "../rank/mentions.js";
import { grantOnlySkills } from "../rank/needs.js";
import { loadTagDecisions } from "../rank/tag-decisions.js";
import { loadPoe2dbRequirements } from "../rank/weapons.js";
import { loadSnapshotSet, readSnapshotSetFile } from "../set.js";
import { buildSourceEvidence, skillSourcesOf } from "../skill-sources.js";
import { PREVIEW_DATA_VERSION, type PreviewDataFile } from "./browser.js";

// COMMUNITY EVIDENCE for 1.0.0: https://poe2db.tw/Alchemists_Boon.
// A reservation type alone does not identify the uncut gem family.
const SPIRIT_GEM_SOURCES_1_0_0 = new Map([
  ["Metadata/Items/Gem/SkillGemAlchemistsBoon", 4],
]);

export function preparePreviewData(options: { allowUnverified?: boolean } = {}): PreviewDataFile {
  const set = loadSnapshotSet(readSnapshotSetFile(), options);
  const objects = buildObjects(set);
  const modifiers = buildModifiers(set);
  const weaponTypeIds = new Set(objects.weaponTypes.map((w) => w.id));
  const itemGrants = loadItemGrants(set, weaponTypeIds);
  const ascendancyLinks = loadAscendancyLinks(set, objects);
  const { itemSources, spiritGemNames } = loadSkillSourceItems(set, weaponTypeIds);
  const ailmentFacts = loadAilmentFacts(set, objects.skills);
  const uncutGemSources: [string, string][] = [];
  if (objects.patch === "1.0.0") {
    for (const skill of objects.skills) {
      const level = SPIRIT_GEM_SOURCES_1_0_0.get(skill.id);
      if (level === undefined || level !== skill.craftingLevel) continue;
      const name = spiritGemNames.get(level);
      if (name !== undefined) uncutGemSources.push([skill.id, name]);
    }
  }
  return {
    schemaVersion: PREVIEW_DATA_VERSION,
    objects,
    modifiers,
    negated: Array.from(negatedMentions(set, objects), ([id, tags]) => [id, [...tags]]),
    tagDecisions: Array.from(loadTagDecisions(set, objects), ([id, tags]) => [id, [...tags]]),
    skillEffects: Array.from(loadSkillEffects(set, objects, modifiers), ([id, effects]) => [id, Array.from(effects, ([modifierId, lines]) => [modifierId, [...lines]])]),
    skillAilments: Array.from(skillAilmentsOf(ailmentFacts), ([id, { causes, uses }]) => [id, { causes: [...causes], uses: [...uses] }]),
    combinationSkills: [...combinationSkills(objects.skills, ailmentFacts)],
    weaponRequirements: [...loadWeaponRequirements(set)],
    weaponLists: Array.from(loadWeaponLists(set), ([id, names]) => [id, [...names]]),
    itemGrants: Array.from(itemGrants, ([id, items]) => [id, [...items]]),
    poe2dbRequirements: [...loadPoe2dbRequirements(objects)],
    grantOnly: [...grantOnlySkills(objects, itemGrants, itemSources, ascendancyLinks)],
    inherentOffHandGrants: Array.from(loadInherentOffHandGrants(set), ([id, grants]) => [id, [...grants]]),
    ascendancyLinks: Array.from(ascendancyLinks, ([id, names]) => [id, [...names]]),
    itemSources: Array.from(itemSources, ([id, source]) => [id, {
      ...source, itemClasses: [...source.itemClasses], itemNames: [...(source.itemNames ?? [])],
    }]),
    uncutGemSources,
    skillSources: [...skillSourcesOf(buildSourceEvidence(set, objects), objects.skills, ascendancyLinks, itemSources)],
  };
}
