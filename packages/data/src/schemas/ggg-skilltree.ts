// Schemas for the GGG passive tree export (source id: ggg-skilltree).
// Only data.json has a schema. The files in assets/ are art data. Later phases do not need them.
// Verified against commit 1a72b08b75823aae3110523a81f164a99511e7e7.

import { z } from "zod";
import { bool, dict, num, str, strArray, type SchemaRule } from "./types.js";

// Some ascendancies have name null in the export. Null stays null.
const ascendancy = z.looseObject({
  id: str,
  name: str.nullable(),
});

const treeClass = z.looseObject({
  name: str,
  base_str: num,
  base_dex: num,
  base_int: num,
  ascendancies: z.array(ascendancy),
});

const group = z.looseObject({
  x: num,
  y: num,
  orbits: z.array(num),
  nodes: strArray,
});

const nodeConnection = z.looseObject({ to: str, orbit: num });

// One node (the "root" node) has no id, name, skill, stats, x and y. These fields are optional.
const node = z.looseObject({
  group: num,
  orbit: num,
  orbitIndex: num,
  out: strArray,
  in: strArray,
  id: str.nullable().optional(),
  skill: num.optional(),
  name: str.optional(),
  stats: strArray.optional(),
  x: num.optional(),
  y: num.optional(),
  connections: z.array(nodeConnection).optional(),
  ascendancyId: str.optional(),
  isNotable: bool.optional(),
  isKeystone: bool.optional(),
  isMastery: bool.optional(),
  isJewelSocket: bool.optional(),
  isAscendancyStart: bool.optional(),
  isFree: bool.optional(),
  isMultipleChoice: bool.optional(),
  isMultipleChoiceOption: bool.optional(),
  multipleChoiceParent: num.optional(),
  isMultipleChoiceVariant: bool.optional(),
  // The options of a choice node. "effect" is the hash of the option.
  variantEffects: z.array(z.looseObject({ effect: num, stats: strArray })).optional(),
  grantedStrength: num.optional(),
  grantedDexterity: num.optional(),
  grantedIntelligence: num.optional(),
  grantedPassivePoints: num.optional(),
  passivePointsGranted: num.optional(),
  weaponPassivePointsGranted: num.optional(),
  unlockConstraint: z.looseObject({}).optional(),
  grantedSkill: z.looseObject({}).optional(),
});

export const treeData = z.looseObject({
  tree: str,
  classes: z.array(treeClass),
  groups: dict(group),
  nodes: dict(node),
  skillOverrides: dict(z.looseObject({})),
  jewelSlots: z.array(num),
  min_x: num,
  min_y: num,
  max_x: num,
  max_y: num,
});

export const rules: readonly SchemaRule[] = [
  { name: "passive tree data", pattern: /^data\.json$/, format: "json", schema: treeData },
];
