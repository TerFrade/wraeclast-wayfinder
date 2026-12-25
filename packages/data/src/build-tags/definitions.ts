// The build tags: names for a preference that the source data does not have as a tag or a keyword (D-126, docs/data/BUILD_TAGS.md).
// This file has only the names, so the mapper can use it without game data. facts.ts has the rule of each name.

/** In the order of the menu groups (groups.ts). */
export const BUILD_TAGS = [
  { id: "build:faster-than-weapon", name: "Faster than your weapon" },
  { id: "build:slower-than-weapon", name: "Slower than your weapon" },
  { id: "build:dash", name: "Dash" },
  { id: "build:teleport", name: "Teleport" },
  { id: "build:leap", name: "Leap" },
  { id: "build:explode", name: "Explode" },
  { id: "build:power-charge", name: "Power Charge" },
  { id: "build:frenzy-charge", name: "Frenzy Charge" },
  { id: "build:endurance-charge", name: "Endurance Charge" },
  { id: "build:cooldown", name: "Cooldown" },
  { id: "build:grows-with-life", name: "Grows with Life" },
  { id: "build:grows-with-mana", name: "Grows with Mana" },
  { id: "build:grows-with-strength", name: "Grows with Strength" },
  { id: "build:grows-with-dexterity", name: "Grows with Dexterity" },
  { id: "build:grows-with-shield", name: "Grows with your shield" },
] as const;

export type BuildTagId = (typeof BUILD_TAGS)[number]["id"];

const byName = new Map(BUILD_TAGS.map((tag) => [tag.name.toLowerCase(), tag] as const));
const byId = new Map<string, (typeof BUILD_TAGS)[number]>(BUILD_TAGS.map((tag) => [tag.id, tag]));

/** The build tag with this name. Capital letters do not count. */
export const buildTagOfName = (name: string): (typeof BUILD_TAGS)[number] | undefined => byName.get(name.trim().toLowerCase());

export const isBuildTagId = (id: string | null): id is BuildTagId => id !== null && byId.has(id);

export const buildTagName = (id: BuildTagId): string => byId.get(id)!.name;
