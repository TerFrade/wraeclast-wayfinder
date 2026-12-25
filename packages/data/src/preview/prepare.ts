import { makeFilters } from "../blueprint/filters.js";
import { buildTagsFromData } from "../build-tags/facts.js";
import { buildCampaign, loadCampaignSources } from "../campaign/campaign.js";
import { campaignPage } from "../campaign/page.js";
import { buildSampleGuides, loadSampleGuideData } from "../guide/sample-guides.js";
import { combinationSkills, loadAilmentFacts, readSkillEntries, skillAilmentsOf } from "../mechanics/load.js";
import { buildObjects } from "../objects/build.js";
import { buildModifiers } from "../objects/modifiers.js";
import { loadSkillEffects } from "../objects/skill-effects.js";
import { loadAscendancyLinks, loadInherentOffHandGrants, loadItemGrants, loadSkillSourceItems, loadWeaponLists, loadWeaponRequirements } from "../rank/load-ranking-data.js";
import { negatedMentions } from "../rank/mentions.js";
import { grantOnlySkills, noWeaponRequirementIds } from "../rank/needs.js";
import { POE2DB_NO_WEAPON_NAMES } from "../rank/poe2db-no-weapon-names.js";
import { loadTagDecisions } from "../rank/tag-decisions.js";
import { WEAPON_QUOTES } from "../rank/weapon-quotes.js";
import { weaponTexts } from "../rank/weapon-texts.js";
import { loadPoe2dbRequirements } from "../rank/weapons.js";
import { loadSnapshotSet, readSnapshotSetFile } from "../set.js";
import { buildSourceEvidence, skillSourcesOf } from "../skill-sources.js";
import { PREVIEW_DATA_VERSION, type PreviewDataFile } from "./browser.js";

// COMMUNITY EVIDENCE, read for 1.0.0: https://poe2db.tw/Alchemists_Boon.
// It stays valid for 1.0.1: the gem, its skill and the Uncut Spirit Gem items are equal in the RePoE data of both patches.
// Look at each entry again before you change the patch. A reservation type alone does not identify the uncut gem family.
const SPIRIT_GEM_SOURCES_PATCH = "1.0.1";
const SPIRIT_GEM_SOURCES = new Map([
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
  if (objects.patch === SPIRIT_GEM_SOURCES_PATCH) {
    for (const skill of objects.skills) {
      const level = SPIRIT_GEM_SOURCES.get(skill.id);
      if (level === undefined || level !== skill.craftingLevel) continue;
      const name = spiritGemNames.get(level);
      if (name !== undefined) uncutGemSources.push([skill.id, name]);
    }
  }
  const negated = negatedMentions(set, objects);
  const weaponRequirements = loadWeaponRequirements(set);
  const weaponLists = loadWeaponLists(set);
  const poe2dbRequirements = loadPoe2dbRequirements(objects);
  const grantOnly = grantOnlySkills(objects, itemGrants, itemSources, ascendancyLinks);
  const { weaponData } = makeFilters(objects, { negated, weaponRequirements, weaponLists, itemGrants, poe2dbRequirements, grantOnly });
  const campaignSources = loadCampaignSources(set);
  return {
    schemaVersion: PREVIEW_DATA_VERSION,
    objects,
    modifiers,
    negated: Array.from(negated, ([id, tags]) => [id, [...tags]]),
    tagDecisions: Array.from(loadTagDecisions(set, objects), ([id, tags]) => [id, [...tags]]),
    skillEffects: Array.from(loadSkillEffects(set, objects, modifiers), ([id, effects]) => [id, Array.from(effects, ([modifierId, lines]) => [modifierId, [...lines]])]),
    skillAilments: Array.from(skillAilmentsOf(ailmentFacts), ([id, { causes, uses }]) => [id, { causes: [...causes], uses: [...uses] }]),
    // Skills only. The page does not use the tags of a support yet (D-124).
    buildTags: Array.from(buildTagsFromData(readSkillEntries(set), objects.skills), ([id, tags]) => [id, [...tags]]),
    combinationSkills: [...combinationSkills(objects.skills, ailmentFacts)],
    weaponRequirements: [...weaponRequirements],
    weaponLists: Array.from(weaponLists, ([id, names]) => [id, [...names]]),
    itemGrants: Array.from(itemGrants, ([id, items]) => [id, [...items]]),
    poe2dbRequirements: [...poe2dbRequirements],
    grantOnly: [...grantOnly],
    noWeaponRequirement: [...noWeaponRequirementIds(objects, weaponData, POE2DB_NO_WEAPON_NAMES)],
    weaponTexts: [...weaponTexts(objects, { ...weaponData, links: ascendancyLinks, sources: itemSources }, new Map(uncutGemSources), WEAPON_QUOTES)],
    inherentOffHandGrants: Array.from(loadInherentOffHandGrants(set), ([id, grants]) => [id, [...grants]]),
    ascendancyLinks: Array.from(ascendancyLinks, ([id, names]) => [id, [...names]]),
    itemSources: Array.from(itemSources, ([id, source]) => [id, {
      ...source, itemClasses: [...source.itemClasses], itemNames: [...(source.itemNames ?? [])],
    }]),
    uncutGemSources,
    skillSources: [...skillSourcesOf(buildSourceEvidence(set, objects), objects.skills, ascendancyLinks, itemSources)],
    sampleGuides: buildSampleGuides(loadSampleGuideData(set, objects, weaponData, campaignSources)),
    campaign: campaignPage(buildCampaign(campaignSources)),
  };
}
