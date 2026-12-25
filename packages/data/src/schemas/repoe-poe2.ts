// Schemas for the RePoE fork for PoE2 (source id: repoe-poe2).
// Paths are relative to the snapshot files folder.
// Files with no schema: Art/, Metadata/ (terrain and abstract item data), audio, buff_visuals,
// keywords, mods_by_base, stat_translations/ (except gem_stat_descriptions),
// stats_by_file, tag_details, default_monster_stats, flavour, passive_skill_trees/ (except Default.json).
// Verified against commit 70f3cab9de23ffec9f1f514741074f02380405ab.

import { z } from "zod";
import { bool, dict, num, str, strArray, type SchemaRule } from "./types.js";

// version.txt and exported-version.txt hold the game version, for example "1.0.0.4".
export const versionText = z.string().regex(/^\d+(\.\d+)+$/, "expected a dotted version such as 1.0.0.4");

const skillGem = z.looseObject({
  base_item: z.looseObject({ id: str, display_name: str, release_state: str }),
  color: str,
  crafting_level: num,
  gem_type: str,
  grants_skills: strArray,
  requirement_weights: z.looseObject({ strength: num, dexterity: num, intelligence: num }),
  tags: strArray,
  recommended_supports: z.array(z.unknown()).optional(),
  is_lineage: bool.optional(),
});

const modStat = z.looseObject({ id: str });

const mod = z.looseObject({
  domain: str,
  generation_type: str,
  groups: strArray,
  name: str,
  required_level: num,
  stats: z.array(modStat),
  spawn_weights: z.array(z.looseObject({ tag: str, weight: num })),
  generation_weights: z.array(z.unknown()),
  grants_effects: z.array(z.unknown()),
  type: str,
});

const baseItem = z.looseObject({
  domain: str,
  drop_level: num,
  implicits: strArray,
  inherits_from: str,
  item_class: str,
  name: str,
  release_state: str,
  tags: strArray,
  inventory_height: num,
  inventory_width: num,
  properties: z.looseObject({}),
  requirements: z.looseObject({}).nullable().optional(),
});

const skill = z.looseObject({
  is_support: bool,
  per_level: z.looseObject({}),
  stat_sets: z.array(z.looseObject({})),
  static: z.looseObject({}),
  stats: z.looseObject({}),
  cast_time: num.optional(),
  active_skill: z.looseObject({}).optional(),
  support_gem: z.looseObject({}).optional(),
});

const unique = z.looseObject({
  id: str,
  name: str,
  item_class: str,
  is_alternate_art: bool,
  inventory_height: num,
  inventory_width: num,
});

const ascendancy = z.looseObject({
  name: str,
  // The character field is a raw mixed list. Only its presence is checked.
  character: z.array(z.unknown()),
  class_number: num,
  disabled: bool,
  flavour_text: str,
});

const character = z.looseObject({
  integer_id: num,
  metadata_id: str,
  name: str,
  description: str,
  base_stats: z.looseObject({ strength: num, dexterity: num, intelligence: num, life: num, mana: num }),
});

export const worldArea = z.looseObject({
  id: str,
  name: str,
  act: num,
  area_level: num,
  is_town: bool,
  has_waypoint: bool,
  connections: strArray,
  tags: strArray,
});

export const worldAreas = dict(worldArea);

export const passiveTree = z.looseObject({ passives: dict(z.looseObject({ id: str, name: str, stats: dict(num) })) });

// Only passive_hash is in use: the hash of a passive node to its name.
export const statValueHandlers = z.looseObject({ passive_hash: z.looseObject({ values: dict(str) }) });

const itemClass = z.looseObject({ name: str });

const augment = z.looseObject({ type_id: str, type_name: str, categories: z.looseObject({}) });

const statTranslation = z.looseObject({ ids: strArray, English: z.array(z.unknown()) });

export const rules: readonly SchemaRule[] = [
  { name: "game version", pattern: /^version\.txt$/, format: "text", schema: versionText },
  { name: "exported game version", pattern: /^exported-version\.txt$/, format: "text", schema: versionText },
  { name: "skill gems", pattern: /^data\/skill_gems\.json$/, format: "json", schema: dict(skillGem) },
  { name: "skills", pattern: /^data\/skills\.json$/, format: "json", schema: dict(skill) },
  { name: "mods", pattern: /^data\/mods\.json$/, format: "json", schema: dict(mod) },
  { name: "base items", pattern: /^data\/base_items\.json$/, format: "json", schema: dict(baseItem) },
  { name: "base items by class", pattern: /^data\/base_items\/[^/]+\.json$/, format: "json", schema: dict(baseItem) },
  { name: "uniques", pattern: /^data\/uniques\.json$/, format: "json", schema: dict(unique) },
  { name: "ascendancies", pattern: /^data\/ascendancies\.json$/, format: "json", schema: dict(ascendancy) },
  { name: "characters", pattern: /^data\/characters\.json$/, format: "json", schema: z.array(character) },
  { name: "world areas", pattern: /^data\/world_areas\.json$/, format: "json", schema: worldAreas },
  { name: "passive skill tree", pattern: /^data\/passive_skill_trees\/Default\.json$/, format: "json", schema: passiveTree },
  { name: "stat value handlers", pattern: /^data\/stat_value_handlers\.json$/, format: "json", schema: statValueHandlers },
  { name: "item classes", pattern: /^data\/item_classes\.json$/, format: "json", schema: dict(itemClass) },
  { name: "gem tags", pattern: /^data\/gem_tags\.json$/, format: "json", schema: dict(str.nullable()) },
  { name: "tags", pattern: /^data\/tags\.json$/, format: "json", schema: z.array(str) },
  { name: "augments", pattern: /^data\/augments\.json$/, format: "json", schema: dict(augment) },
  {
    name: "gem stat descriptions",
    pattern: /^data\/stat_translations\/gem_stat_descriptions\.json$/,
    format: "json",
    schema: z.array(statTranslation),
  },
];
