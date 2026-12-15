// Schemas for the PoB data for PoE2 (source id: pob-data-poe2).
// Paths are relative to the snapshot files folder.
// Files with no schema: Assets, BossSkills, Bosses, CharacterMeleeSkills, ClusterJewels, Crucible,
// CurrencyNames, Enchantment*, FlavourText, InventorySlots, LiquidEmotions, Misc, ModCache,
// ModJewelAbyss, ModJewelCharm, ModJewelCluster, ModMap, ModMaster, ModNecropolis, ModRunes,
// ModScalability, ModIncursionLimb, Pantheons, QueryMods, Rares, SkillStatMap, Skills/SkillAssets,
// Spectres, StatDescriptions/, TattooPassives, TimelessJewelData/, TradeSiteStats, VerisiumCrafts,
// Uniques/Special/.
// Verified against commit 275a1631b48f146f6361b61f148588f482b6627a.

import { z } from "zod";
import { bool, dict, num, str, strArray, type SchemaRule } from "./types.js";

const gem = z.looseObject({
  gameId: str,
  gemType: str,
  grantedEffectId: str,
  name: str,
  naturalMaxLevel: num,
  reqStr: num,
  reqDex: num,
  reqInt: num,
  tagString: str,
  tags: dict(bool),
  variantId: str,
  Tier: num,
  gemFamily: str.optional(),
  baseTypeName: str.optional(),
  weaponRequirements: str.optional(),
  additionalGrantedEffectId1: str.optional(),
  additionalGrantedEffectId2: str.optional(),
  additionalGrantedEffectId3: str.optional(),
});

// Skill entries differ between active and support skills. Only the common fields are required.
const skillEntry = z.looseObject({
  name: str,
  // Some entries have no statSets or qualityStats. Some have null level entries, or levels as an object.
  levels: z.union([z.array(z.unknown()), z.looseObject({})]).optional(),
  statSets: z.array(z.looseObject({})).optional(),
  qualityStats: z.array(z.unknown()).optional(),
  description: str.optional(),
  castTime: num.optional(),
  support: bool.optional(),
  hidden: bool.optional(),
  skillTypes: z.union([dict(bool), z.array(z.unknown())]).optional(),
  requireSkillTypes: z.array(z.unknown()).optional(),
  excludeSkillTypes: z.array(z.unknown()).optional(),
  addSkillTypes: z.array(z.unknown()).optional(),
});

// The "req" and "armour" fields are an object, or an empty array when the base has no value.
const objectOrEmptyArray = z.union([z.looseObject({}), z.array(z.never())]);

const baseEntry = z.looseObject({
  type: str,
  tags: dict(bool),
  quality: num.optional(),
  socketLimit: num.optional(),
  req: objectOrEmptyArray,
  implicitModTypes: z.array(z.unknown()),
  implicit: str.optional(),
  hidden: bool.optional(),
  subType: str.optional(),
  weapon: z.looseObject({}).optional(),
  armour: objectOrEmptyArray.optional(),
});

const questOptionText = z.array(str);

const questReward = z.looseObject({
  Act: num,
  Area: str,
  AreaLevel: num,
  Description: str,
  Info: str,
  useConfig: bool,
  Stat: str.optional(),
  questPoints: num.optional(),
  Options: questOptionText.optional(),
});

// Mod files for items. Several files share this shape. "type" is not in every file.
const itemMod = z.looseObject({
  1: str,
  affix: str,
  group: str,
  level: num,
  modTags: strArray,
  statOrder: z.array(num),
  weightKey: strArray,
  weightVal: z.array(num),
  type: str.optional(),
  tradeHashes: dict(strArray).optional(),
  tags: strArray.optional(),
});

const worldArea = z.looseObject({
  name: str,
  baseName: str,
  act: num,
  level: num,
  isHideout: bool,
  isMap: bool,
  tags: strArray,
  monsterVarieties: strArray,
});

const essence = z.looseObject({
  name: str,
  type: str,
  tierLevel: num,
  mods: z.union([z.array(z.unknown()), z.looseObject({})]),
});

const cost = z.looseObject({ Divisor: num, Resource: str, ResourceString: str, Stat: str });

const minion = z.looseObject({
  name: str,
  life: num,
  damage: num,
  skillList: strArray,
  modList: z.array(z.unknown()),
  monsterTags: strArray,
});

// Unique item files hold an array of item texts, one text for each unique item.
const uniqueTexts = z.array(str);

export const rules: readonly SchemaRule[] = [
  { name: "gems", pattern: /^pob-data\/poe2\/Gems\.json$/, format: "json", schema: dict(gem) },
  {
    name: "skills",
    pattern: /^pob-data\/poe2\/Skills\/(act_dex|act_int|act_str|glove|minion|other|spectre|sup_dex|sup_int|sup_str)\.json$/,
    format: "json",
    schema: dict(skillEntry),
  },
  { name: "bases", pattern: /^pob-data\/poe2\/Bases\/[^/]+\.json$/, format: "json", schema: dict(baseEntry) },
  { name: "quest rewards", pattern: /^pob-data\/poe2\/QuestRewards\.json$/, format: "json", schema: z.array(questReward) },
  {
    name: "item mods",
    pattern: /^pob-data\/poe2\/(ModItem|ModItemExclusive|ModJewel|ModFlask|ModCharm|ModCorrupted|ModTincture|ModVeiled)\.json$/,
    format: "json",
    schema: dict(itemMod),
  },
  { name: "world areas", pattern: /^pob-data\/poe2\/WorldAreas\.json$/, format: "json", schema: dict(worldArea) },
  { name: "essences", pattern: /^pob-data\/poe2\/Essence\.json$/, format: "json", schema: dict(essence) },
  { name: "costs", pattern: /^pob-data\/poe2\/Costs\.json$/, format: "json", schema: z.array(cost) },
  { name: "minions", pattern: /^pob-data\/poe2\/Minions\.json$/, format: "json", schema: dict(minion) },
  { name: "uniques", pattern: /^pob-data\/poe2\/Uniques\/[^/]+\.json$/, format: "json", schema: uniqueTexts },
];
