// The game data that the three command-line tools (intent, blueprint and rank) use.
import { buildTagsFromData } from "../build-tags/facts.js";
import { loadSkillAilments, readSkillEntries } from "../mechanics/load.js";
import { buildObjects } from "../objects/build.js";
import { buildModifiers } from "../objects/modifiers.js";
import { loadSkillEffects } from "../objects/skill-effects.js";
import { unavailableSkillIds } from "../preview/availability.js";
import { hiddenSkillVariants, offeredSkills, uniqueSourceIds } from "../preview/skill-visibility.js";
import { loadSnapshotSet, readSnapshotSetFile } from "../set.js";
import { loadAscendancyLinks, loadInherentOffHandGrants, loadItemGrants, loadItemSources, loadWeaponLists, loadWeaponRequirements } from "./load-ranking-data.js";
import { negatedMentions } from "./mentions.js";
import { grantOnlySkills } from "./needs.js";
import { loadTagDecisions } from "./tag-decisions.js";
import { loadPoe2dbRequirements } from "./weapons.js";

export function loadToolData(options: { allowUnverified: boolean }) {
  const set = loadSnapshotSet(readSnapshotSetFile(), options);
  const objects = buildObjects(set);
  const modifiers = buildModifiers(set);
  const weaponTypeIds = new Set(objects.weaponTypes.map((w) => w.id));
  const itemGrants = loadItemGrants(set, weaponTypeIds);
  const ascendancyLinks = loadAscendancyLinks(set, objects);
  const itemSources = loadItemSources(set, weaponTypeIds);
  const rules = {
    negated: negatedMentions(set, objects),
    tagDecisions: loadTagDecisions(set, objects),
    skillEffects: loadSkillEffects(set, objects, modifiers),
    skillAilments: loadSkillAilments(set, objects.skills),
    buildTags: buildTagsFromData(readSkillEntries(set), objects.skills),
    weaponRequirements: loadWeaponRequirements(set),
    weaponLists: loadWeaponLists(set),
    itemGrants,
    poe2dbRequirements: loadPoe2dbRequirements(objects),
    grantOnly: grantOnlySkills(objects, itemGrants, itemSources, ascendancyLinks),
    // The weapon answers read this only for an equipment pair.
    inherentOffHandGrants: loadInherentOffHandGrants(set),
    ascendancyLinks,
    itemSources,
  };
  const offered = offeredSkills(objects.skills, {
    unavailableSkillIds: unavailableSkillIds(objects, rules),
    hiddenSkillVariants: hiddenSkillVariants(objects.skills, uniqueSourceIds(itemSources)),
  });
  return { objects, modifiers, rules, offered };
}
