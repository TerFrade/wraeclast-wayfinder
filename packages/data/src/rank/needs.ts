// What a skill needs, for display only. It changes no filter and no score.

import type { ObjectSet, SkillObject } from "../objects/schemas.js";
import { readSnapshotJson, type LoadedSnapshotSet } from "../set.js";
import { hasWeaponList, isSupportPart, partTypes, WEAPON_SOURCE_LABEL, weaponAnswer, type ItemGrants, type WeaponData, type WeaponLists } from "./weapons.js";

/** Skill ID to the names of the ascendancies whose passive nodes grant the skill, sorted. */
export type AscendancyLinks = ReadonlyMap<string, readonly string[]>;

const ASCENDANCY_GEM = /\/SkillGemAscendancy/;

interface TreeNode {
  ascendancyId?: string;
  grantedSkill?: { typeLine?: string };
}

/**
 * The link is the skill name of grantedSkill in the passive tree (nodes and skillOverrides).
 * When two or more gems have the name, only the one gem with an ascendancy gem ID gets the link. Else no gem gets it.
 */
export function loadAscendancyLinks(set: LoadedSnapshotSet, objects: ObjectSet): AscendancyLinks {
  const tree = readSnapshotJson(set, "ggg-skilltree", "data.json") as { nodes: Record<string, TreeNode>; skillOverrides?: Record<string, TreeNode> };
  const ascendancy = new Map(objects.ascendancies.map((a) => [a.id, a.name]));
  const out = new Map<string, Set<string>>();
  for (const node of [...Object.values(tree.nodes), ...Object.values(tree.skillOverrides ?? {})]) {
    const skillName = node.grantedSkill?.typeLine;
    const name = node.ascendancyId === undefined ? undefined : ascendancy.get(node.ascendancyId);
    if (skillName === undefined || name === undefined) continue;
    let found = objects.skills.filter((s) => s.displayName === skillName);
    if (found.length > 1) found = found.filter((s) => ASCENDANCY_GEM.test(s.id));
    if (found.length !== 1) continue;
    out.set(found[0]!.id, (out.get(found[0]!.id) ?? new Set<string>()).add(name));
  }
  return new Map([...out].map(([id, names]) => [id, [...names].sort()]));
}

/** The item sources of a skill that are not a weapon base item. */
export interface ItemSource {
  /** Item classes of the base items that are not a weapon and grant the skill (skills_granted), sorted. */
  itemClasses: readonly string[];
  /** A unique modifier grants the skill (mods.json grants_skill_gems). */
  uniqueModifier: boolean;
  /** A modifier that is not unique grants the skill, and one of its spawn weights is above 0. */
  otherModifier: boolean;
  /** A modifier that is not unique grants the skill, and no spawn weight is above 0. The data names no item that can have it. */
  unspawnedModifier: boolean;
}

/** Gem ID to its item sources. */
export type ItemSources = ReadonlyMap<string, ItemSource>;

export function loadItemSources(set: LoadedSnapshotSet, weaponTypeIds: ReadonlySet<string>): ItemSources {
  const out = new Map<string, { itemClasses: Set<string>; uniqueModifier: boolean; otherModifier: boolean; unspawnedModifier: boolean }>();
  const of = (gem: string) => {
    const found = out.get(gem) ?? { itemClasses: new Set<string>(), uniqueModifier: false, otherModifier: false, unspawnedModifier: false };
    out.set(gem, found);
    return found;
  };
  const items = readSnapshotJson(set, "repoe-poe2", "data/base_items.json") as Record<string, { item_class: string; name: string; release_state: string; skills_granted?: string[] | null }>;
  for (const item of Object.values(items)) {
    if (item.release_state !== "released" || item.name.startsWith("[DNT") || weaponTypeIds.has(item.item_class)) continue;
    for (const gem of item.skills_granted ?? []) of(gem).itemClasses.add(item.item_class);
  }
  const mods = readSnapshotJson(set, "repoe-poe2", "data/mods.json") as Record<string, { generation_type: string; spawn_weights: { weight: number }[]; grants_skill_gems?: string[] | null }>;
  for (const mod of Object.values(mods)) {
    for (const gem of mod.grants_skill_gems ?? []) {
      if (mod.generation_type === "unique") of(gem).uniqueModifier = true;
      else if (mod.spawn_weights.some((w) => w.weight > 0)) of(gem).otherModifier = true;
      else of(gem).unspawnedModifier = true;
    }
  }
  return new Map([...out].map(([gem, x]) => [gem, { ...x, itemClasses: [...x.itemClasses].sort() }]));
}

/**
 * The skills whose only way is a weapon base item grant: no skill gem, no ascendancy, no unique, no item that is not a
 * weapon and no modifier.
 */
export function grantOnlySkills(objects: Pick<ObjectSet, "skills">, grants: ItemGrants, sources: ItemSources, links: AscendancyLinks): ReadonlySet<string> {
  const only = (s: SkillObject): boolean => grants.has(s.id) && !sources.has(s.id) && !links.has(s.id) && !ASCENDANCY_GEM.test(s.id) && !s.isUnique && (s.craftingLevel ?? 0) <= 0;
  return new Set(objects.skills.filter(only).map((s) => s.id));
}

const WEAPON_NAMES: Readonly<Record<string, string>> = { Warstaff: "Quarterstaff", TrapTool: "Trap" };
export const weaponName = (id: string): string => WEAPON_NAMES[id] ?? id;

/** "One Hand Mace" and "Two Hand Mace" together show as "Mace". */
function weaponList(ids: readonly string[]): string {
  const out = ids.map((id) => {
    const base = id.replace(/^(One|Two) Hand /, "");
    return base !== id && ids.includes(`One Hand ${base}`) && ids.includes(`Two Hand ${base}`) ? base : weaponName(id);
  });
  return [...new Set(out)].sort().join(", ");
}

export interface NeedsData extends WeaponData {
  links: AscendancyLinks;
  sources: ItemSources;
}

/** Hand use that an active skill type states. */
const HAND_TYPES: readonly (readonly [string, string])[] = [
  ["RequiresBothHands", "two hands"],
  ["DualWieldOnly", "dual wield only"],
];

/** The PoB weapon names of the parts that the player uses. */
const listNames = (s: SkillObject, lists: WeaponLists): string[] => s.grantsSkills.filter((id) => !isSupportPart(id)).flatMap((id) => lists.get(id) ?? []);

/** A list that only a secondary part has shows the name of that part. The first granted skill that is not a support part is the main part. */
function forPart(s: SkillObject, lists: WeaponLists): string {
  const [main, ...others] = s.grantsSkills.filter((id) => !isSupportPart(id));
  if (main === undefined || lists.has(main)) return "";
  const names = others.filter((id) => lists.has(id)).map((id) => s.grantedSkills.find((g) => g.id === id)?.displayName ?? id);
  return ` (for part: ${[...new Set(names)].join(", ")})`;
}

/**
 * The weapon part. A statement of the sources shows as a requirement. An inferred answer never does.
 * A poe2db text and an owner statement always show their label.
 * null when only a base item names a weapon. Then the source phrase shows it.
 */
function weaponNeed(s: SkillObject, data: NeedsData): string | null {
  const { requirements, lists, weaponTypeIds } = data;
  const text = requirements.get(s.id);
  if (text !== undefined) return text;
  const fact = data.poe2db.get(s.id);
  const stated = fact === undefined ? null : `${fact} (${WEAPON_SOURCE_LABEL.poe2db})`;
  const answers = [...weaponTypeIds].sort().map((id) => ({ id, ...weaponAnswer(s, id, data) }));
  if (hasWeaponList(s, lists)) {
    const usable = answers.filter((a) => a.state === "usable" && a.source === "pob").map((a) => a.id);
    const more = answers.some((a) => a.state === "unknown") ? " (other weapons unknown)" : "";
    const names = usable.length > 0 ? weaponList(usable) : [...new Set(listNames(s, lists))].sort().join(", ");
    // poe2db answers only for the weapons that the list does not decide.
    const also = answers.some((a) => a.source === "poe2db") ? `; ${stated}` : "";
    return `${names}${forPart(s, lists)}${more}${also}`;
  }
  if (stated !== null) return stated;
  if (answers.some((a) => a.source === "owner-statement")) return `any weapon (${WEAPON_SOURCE_LABEL["owner-statement"]})`;
  const inferred = answers.filter((a) => a.state === "usable" && a.source !== "base-item" && a.source !== "weapon-pair").map((a) => a.id);
  if (inferred.length === 0) return data.grants.has(s.id) ? null : "weapon: not stated";
  return `weapon: not stated (inferred: ${inferred.length === answers.length ? "any weapon" : weaponList(inferred)})`;
}

/** The parts of the "needs:" text of one skill. The weapon part comes first. */
export function skillNeeds(s: SkillObject, data: NeedsData): string[] {
  const { grants, links } = data;
  const items = grants.get(s.id);
  const weapon = weaponNeed(s, data);
  const types = partTypes(s).flat();
  const parts: string[] = [...(weapon === null ? [] : [weapon]), ...HAND_TYPES.filter(([type]) => types.includes(type)).map(([, label]) => label)];

  const names = links.get(s.id);
  const from = items === undefined ? [] : [...items].map(weaponName).sort();
  const item = data.sources.get(s.id);
  // Each entry is one way to get the skill. They are alternatives, so they show in one phrase with "or".
  const ways: string[] = [];
  if (names !== undefined && from.length > 0) ways.push(`granted by ${[...names, ...from].join(" or ")}`);
  else {
    if (from.length > 0) ways.push(`weapon skill (${from.join(" or ")})`);
    const who = names === undefined ? "" : ` (${names.join(", ")})`;
    if (ASCENDANCY_GEM.test(s.id)) ways.push(`ascendancy skill${who}`);
    else if (names !== undefined) ways.push(`granted by ascendancy${who}`);
  }
  if (item !== undefined && item.itemClasses.length > 0) ways.push(`granted by item (${item.itemClasses.join(" or ")})`);
  if (s.isUnique || item?.uniqueModifier) ways.push("unique item skill");
  if (item?.otherModifier) ways.push("granted by item modifier");
  // One modifier with a weight is enough. Then the other modifiers add nothing.
  else if (item?.unspawnedModifier) ways.push("modifier with no spawn weight");
  // A crafting level above 0 means that the player can make the gem. It shows only as an alternative to another way.
  if (ways.length > 0 && (s.craftingLevel ?? 0) > 0) ways.unshift("skill gem");
  if (ways.length > 0) parts.push(ways.join(" or "));
  // Only the skill that the player uses counts: the first granted skill that is not a support part.
  const main = s.grantsSkills.find((id) => !isSupportPart(id));
  if (s.grantedSkills.find((g) => g.id === main)?.activeSkillTypes?.some((t) => t === "Triggered" || t === "InbuiltTrigger")) parts.push("triggered");
  if (s.tags.includes("meta")) parts.push("meta gem");
  return parts;
}
