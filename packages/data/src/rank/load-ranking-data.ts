// Load the source tables used by skill ranking from a pinned snapshot.
import type { ObjectSet } from "../objects/schemas.js";
import { readSnapshotJson, type LoadedSnapshotSet } from "../set.js";
import { isAscendancyGem, type AscendancyLinks, type ItemSources } from "./needs.js";
import { PASSIVE_SHIELD_IDS } from "./weapon-pairs.js";
import { requirementOf, type InherentOffHandGrants, type ItemGrants, type WeaponLists, type WeaponRequirements, type WeaponState } from "./weapons.js";

export const WEAPON_SKILL_FILES: readonly string[] = ["act_str", "act_dex", "act_int", "other", "glove"].map((f) => `pob-data/poe2/Skills/${f}.json`);

export function loadWeaponLists(set: LoadedSnapshotSet): WeaponLists {
  const out = new Map<string, string[]>();
  for (const file of WEAPON_SKILL_FILES) {
    const dict = readSnapshotJson(set, "pob-data-poe2", file) as Record<string, { weaponTypes?: unknown }>;
    for (const [id, entry] of Object.entries(dict)) {
      const w = entry.weaponTypes;
      if (w === undefined) continue;
      if (typeof w !== "object" || w === null || Array.isArray(w)) throw new Error(`Source data is not valid: ${file}[${id}].weaponTypes is not an object`);
      const names = Object.entries(w).filter(([, on]) => on === true).map(([n]) => n).sort();
      if (names.length > 0) out.set(id, names);
    }
  }
  return out;
}

export function loadItemGrants(set: LoadedSnapshotSet, weaponTypeIds: ReadonlySet<string>): ItemGrants {
  const items = readSnapshotJson(set, "repoe-poe2", "data/base_items.json") as Record<string, { item_class: string; name: string; release_state: string; skills_granted?: string[] | null }>;
  const out = new Map<string, Set<string>>();
  for (const item of Object.values(items)) {
    if (item.release_state !== "released" || item.name.startsWith("[DNT") || !weaponTypeIds.has(item.item_class)) continue;
    for (const gem of item.skills_granted ?? []) out.set(gem, (out.get(gem) ?? new Set<string>()).add(item.item_class));
  }
  return out;
}

/** The pinned RePoE implicit IDs and the corresponding PoB granted skill IDs. */
const INHERENT_SHIELD_SKILLS = {
  ShieldImplicitDisplayRaiseShield1: "ShieldBlockPlayer",
  BucklerImplicitDisplayParry1: "ParryPlayer",
} as const;

export function loadInherentOffHandGrants(set: LoadedSnapshotSet): InherentOffHandGrants {
  const items = readSnapshotJson(set, "repoe-poe2", "data/base_items.json") as Record<string, { item_class: string; name: string; release_state: string; implicits: string[] | null }>;
  const released = Object.values(items).filter((item) => item.release_state === "released" && !item.name.startsWith("[DNT"));
  const classes = new Map(PASSIVE_SHIELD_IDS.map((id) => [id, released.filter((item) => item.item_class === id)]));
  classes.set("Shield", PASSIVE_SHIELD_IDS.filter((id) => id !== "Buckler").flatMap((id) => classes.get(id)!));
  return new Map(Object.entries(INHERENT_SHIELD_SKILLS).map(([implicit, skillId]) => [
    skillId,
    new Map([...classes].map(([id, candidates]): [string, WeaponState] => {
      const grants = candidates.filter((item) => item.implicits?.includes(implicit)).length;
      const missingData = candidates.length === 0 || candidates.some((item) => item.implicits === null);
      return [id, missingData ? "unknown" : grants === 0 ? "not-usable" : grants === candidates.length ? "usable" : "unknown"];
    })),
  ]));
}

export function loadWeaponRequirements(set: LoadedSnapshotSet): WeaponRequirements {
  const gems = readSnapshotJson(set, "pob-data-poe2", "pob-data/poe2/Gems.json") as Record<string, { gameId: string; weaponRequirements?: unknown }>;
  const out = new Map<string, string>();
  for (const [key, gem] of Object.entries(gems)) {
    const text = gem.weaponRequirements;
    if (text === undefined) continue;
    if (typeof text !== "string") throw new Error(`Source data is not valid: Gems.json[${key}].weaponRequirements is not a text.`);
    requirementOf(text);
    if ((out.get(gem.gameId) ?? text) !== text) throw new Error(`Source data is not valid: Gems.json has two weaponRequirements values for "${gem.gameId}".`);
    out.set(gem.gameId, text);
  }
  return out;
}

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
    if (found.length > 1) found = found.filter((s) => isAscendancyGem(s.id));
    if (found.length !== 1) continue;
    out.set(found[0]!.id, (out.get(found[0]!.id) ?? new Set<string>()).add(name));
  }
  return new Map([...out].map(([id, names]) => [id, [...names].sort()]));
}

export function loadItemSources(set: LoadedSnapshotSet, weaponTypeIds: ReadonlySet<string>): ItemSources {
  return loadSkillSourceItems(set, weaponTypeIds).itemSources;
}

export function loadSkillSourceItems(set: LoadedSnapshotSet, weaponTypeIds: ReadonlySet<string>) {
  const out = new Map<string, { itemClasses: Set<string>; itemNames: Set<string>; uniqueModifier: boolean; otherModifier: boolean; unspawnedModifier: boolean }>();
  const spiritGemNames = new Map<number, string>();
  const of = (gem: string) => {
    const found = out.get(gem) ?? { itemClasses: new Set<string>(), itemNames: new Set<string>(), uniqueModifier: false, otherModifier: false, unspawnedModifier: false };
    out.set(gem, found);
    return found;
  };
  const items = readSnapshotJson(set, "repoe-poe2", "data/base_items.json") as Record<string, { item_class: string; name: string; release_state: string; skills_granted?: string[] | null }>;
  for (const [id, item] of Object.entries(items)) {
    if (item.release_state !== "released" || item.name.startsWith("[DNT") || weaponTypeIds.has(item.item_class)) continue;
    const spiritLevel = item.item_class === "UncutReservationGemStackable" ? /\/ReservationGemUncut(\d+)$/.exec(id)?.[1] : undefined;
    if (spiritLevel !== undefined) spiritGemNames.set(Number(spiritLevel), item.name);
    for (const gem of item.skills_granted ?? []) {
      const source = of(gem);
      source.itemClasses.add(item.item_class);
      source.itemNames.add(item.name);
    }
  }
  const mods = readSnapshotJson(set, "repoe-poe2", "data/mods.json") as Record<string, { generation_type: string; spawn_weights: { weight: number }[]; grants_skill_gems?: string[] | null }>;
  for (const mod of Object.values(mods)) {
    for (const gem of mod.grants_skill_gems ?? []) {
      if (mod.generation_type === "unique") of(gem).uniqueModifier = true;
      else if (mod.spawn_weights.some((w) => w.weight > 0)) of(gem).otherModifier = true;
      else of(gem).unspawnedModifier = true;
    }
  }
  const itemSources: ItemSources = new Map([...out].map(([gem, x]) => [gem, {
    ...x, itemClasses: [...x.itemClasses].sort(), itemNames: [...x.itemNames].sort(),
  }]));
  return { itemSources, spiritGemNames };
}
