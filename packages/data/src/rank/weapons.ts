// The weapon link of a skill (phase 2D, D-052). Sources, in this order: the field weaponRequirements of PoB Gems.json,
// the skills that a weapon base item grants (base_items.json), the field weaponTypes of the PoB skill files, and, when no
// part has a list, the inferred rules (Spell rule, skill types, gem craftingTypes). An absent field is not "no requirement".
// Unknown is not "not usable": the code never drops a skill that it cannot decide.

import type { SkillObject } from "../objects/schemas.js";
import { readSnapshotJson, type LoadedSnapshotSet } from "../set.js";

export const WEAPON_SKILL_FILES: readonly string[] = ["act_str", "act_dex", "act_int", "other", "glove"].map((f) => `pob-data/poe2/Skills/${f}.json`);

/**
 * PoB names that differ from the weapon type ID. In PoB, "Staff" is the quarterstaff (MeleeQuarterstaffPlayer lists it), which is the item class Warstaff.
 * PoB has no name for the caster Staff in these files. glove.json writes "One Handed" for "One Hand".
 */
const RENAMED: Readonly<Record<string, string>> = {
  Staff: "Warstaff",
  None: "Unarmed",
  "One Handed Axe": "One Hand Axe",
  "One Handed Mace": "One Hand Mace",
  "One Handed Sword": "One Hand Sword",
  "Two Handed Axe": "Two Hand Axe",
  "Two Handed Mace": "Two Hand Mace",
  "Two Handed Sword": "Two Hand Sword",
};

export type WeaponState = "usable" | "not-usable" | "unknown";

/** Granted skill ID to the PoB weapon names, sorted. A skill with no list has no entry. */
export type WeaponLists = ReadonlyMap<string, readonly string[]>;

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

/** The weapon type ID of a PoB name. null when the code cannot map the name. */
export function weaponIdOfPobName(name: string, weaponTypeIds: ReadonlySet<string>): string | null {
  // A PoB "Staff" is never the caster Staff, so the rename comes first.
  const id = RENAMED[name] ?? name;
  return weaponTypeIds.has(id) ? id : null;
}

/** A support part of a gem. The letter after "Support" must not be lower case: SupportingFirePlayer is not a support part. */
export const isSupportPart = (id: string): boolean => /^Support(?![a-z])|Support(Player)?$/.test(id);

export function weaponState(grantsSkills: readonly string[], weaponTypeId: string, lists: WeaponLists, weaponTypeIds: ReadonlySet<string>): WeaponState {
  const parts = grantsSkills.filter((id) => !isSupportPart(id));
  const mapped = parts.map((id) => lists.get(id)?.map((n) => weaponIdOfPobName(n, weaponTypeIds)));
  if (mapped.some((l) => l?.includes(weaponTypeId))) return "usable";
  // A missing list or a name with no mapping can hide the weapon type.
  return parts.length > 0 && mapped.every((l) => l !== undefined && !l.includes(null)) ? "not-usable" : "unknown";
}

/** Gem ID to the weapon type IDs of the base items that grant the skill (field skills_granted). */
export type ItemGrants = ReadonlyMap<string, ReadonlySet<string>>;

export function loadItemGrants(set: LoadedSnapshotSet, weaponTypeIds: ReadonlySet<string>): ItemGrants {
  const items = readSnapshotJson(set, "repoe-poe2", "data/base_items.json") as Record<string, { item_class: string; name: string; release_state: string; skills_granted?: string[] | null }>;
  const out = new Map<string, Set<string>>();
  for (const item of Object.values(items)) {
    if (item.release_state !== "released" || item.name.startsWith("[DNT") || !weaponTypeIds.has(item.item_class)) continue;
    for (const gem of item.skills_granted ?? []) out.set(gem, (out.get(gem) ?? new Set<string>()).add(item.item_class));
  }
  return out;
}

/** What one weaponRequirements text means. "group" names no weapon type list. It only excludes what its words name. */
export type Requirement =
  | { kind: "weapons"; ids: readonly string[] }
  | { kind: "group"; excluded: readonly string[] }
  | { kind: "shield" };

const only = (...ids: string[]): Requirement => ({ kind: "weapons", ids });
const group = (...excluded: string[]): Requirement => ({ kind: "group", excluded });
const SHIELD: Requirement = { kind: "shield" };

/** Each weaponRequirements value of the snapshot. A new value stops the load. */
export const REQUIREMENT_TEXTS: Readonly<Record<string, Requirement>> = {
  Bow: only("Bow"),
  Crossbow: only("Crossbow"),
  Spear: only("Spear"),
  Talisman: only("Talisman"),
  Unarmed: only("Unarmed"),
  Quarterstaff: only("Warstaff"),
  "One Hand Mace": only("One Hand Mace"),
  "Two Hand Mace": only("Two Hand Mace"),
  "One Hand Mace, Two Hand Mace": only("One Hand Mace", "Two Hand Mace"),
  "Spear, Bow": only("Spear", "Bow"),
  "Spear, Bow, Crossbow": only("Spear", "Bow", "Crossbow"),
  "Any Martial Weapon": group(),
  "Any Martial Weapon, Unarmed": group(),
  "Any Melee Martial Weapon": group(),
  "Any Melee Martial Weapon or Unarmed": group(),
  "Any non-Talisman Martial Weapon": group("Talisman"),
  "Any non-Talisman Melee Martial Weapon": group("Talisman"),
  "Armoured Shield": SHIELD,
  "Any Shield": SHIELD,
};

export function requirementOf(text: string): Requirement {
  const found = Object.hasOwn(REQUIREMENT_TEXTS, text) ? REQUIREMENT_TEXTS[text] : undefined;
  if (found === undefined) throw new Error(`Source data is not valid: the weaponRequirements value "${text}" has no meaning in REQUIREMENT_TEXTS.`);
  return found;
}

/** Gem ID (field gameId, not the JSON key) to the weaponRequirements text. */
export type WeaponRequirements = ReadonlyMap<string, string>;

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

export interface WeaponData {
  requirements: WeaponRequirements;
  lists: WeaponLists;
  grants: ItemGrants;
  weaponTypeIds: ReadonlySet<string>;
}

/** A spell that one of these base items grants is not proved for another weapon. */
const CASTER_GRANT_TYPES: readonly string[] = ["Wand", "Sceptre", "Staff"];

export type WeaponSource = "gem-text" | "base-item" | "pob" | "spell-inferred" | "skill-type" | "crafting-type";

export const WEAPON_SOURCE_LABEL: Readonly<Record<WeaponSource, string>> = {
  "gem-text": "PoB weaponRequirements",
  "base-item": "weapon base item grants the skill",
  pob: "PoB weaponTypes",
  "spell-inferred": "Spell rule, inferred",
  "skill-type": "active skill type, inferred",
  "crafting-type": "gem craftingTypes, inferred",
};

export interface WeaponAnswer {
  state: WeaponState;
  /** null when no source gives an answer. */
  source: WeaponSource | null;
}

const UNKNOWN: WeaponAnswer = { state: "unknown", source: null };

const SKILL_TYPE_WEAPONS: Readonly<Record<string, readonly string[]>> = {
  CrossbowSkill: ["Crossbow"],
  CrossbowAmmoSkill: ["Crossbow"],
  Grenade: ["Crossbow"],
  Spear: ["Spear"],
  Bow: ["Bow"],
};

/** The craftingTypes values that are weapon groups. Other values (Primal, "Dagger & Trap", Elemental, Occult) are not. */
export const CRAFTING_TYPE_WEAPONS: Readonly<Record<string, readonly string[]>> = {
  Bow: ["Bow"],
  Crossbow: ["Crossbow"],
  Spear: ["Spear"],
  Mace: ["One Hand Mace", "Two Hand Mace"],
  Sword: ["One Hand Sword", "Two Hand Sword"],
  Quarterstaff: ["Warstaff"],
};

/** The activeSkillTypes of each granted skill that is not a support part. */
export const partTypes = (s: SkillObject): string[][] => s.grantedSkills.filter((g) => !isSupportPart(g.id)).map((g) => g.activeSkillTypes ?? []);

/** Each part is an Attack and no part is a Buff. Only then does a craftingTypes list exclude the other weapons (see the test). */
export const isPlainAttack = (s: SkillObject): boolean => {
  const parts = partTypes(s);
  return parts.length > 0 && parts.every((t) => t.includes("Attack") && !t.includes("Buff"));
};

/** The rules that do not read a statement of the sources. They never answer for a ShieldSkill. */
export function inferredAnswer(s: SkillObject, weaponTypeId: string, grants: ItemGrants): WeaponAnswer {
  const parts = partTypes(s);
  const types = parts.flat();
  if (types.includes("ShieldSkill")) return UNKNOWN;
  if (parts.length > 0 && parts.every((t) => t.includes("Spell") && !t.includes("Attack"))) {
    // A spell that a caster weapon grants, or that craftingTypes links to a weapon group, is not proved for other weapons.
    const granted = [...(grants.get(s.id) ?? [])].some((w) => CASTER_GRANT_TYPES.includes(w));
    const groups = (s.craftingTypes ?? []).flatMap((c) => CRAFTING_TYPE_WEAPONS[c] ?? []);
    if (granted || (groups.length > 0 && !groups.includes(weaponTypeId))) return UNKNOWN;
    return { state: "usable", source: "spell-inferred" };
  }
  const fromTypes = types.flatMap((t) => SKILL_TYPE_WEAPONS[t] ?? []);
  if (fromTypes.length > 0 && fromTypes.includes(weaponTypeId)) return { state: "usable", source: "skill-type" };
  if (fromTypes.length > 0) return { state: "not-usable", source: "skill-type" };
  const crafting = s.craftingTypes ?? [];
  if (types.includes("Attack") && crafting.length > 0) {
    if (crafting.some((c) => CRAFTING_TYPE_WEAPONS[c]?.includes(weaponTypeId))) return { state: "usable", source: "crafting-type" };
    // A buff, herald or cry can work with more weapons than craftingTypes names, so only a plain Attack can be not usable.
    // NonWeaponAttack: the attack does not use the weapon, so craftingTypes does not limit it.
    if (isPlainAttack(s) && !types.includes("NonWeaponAttack") && crafting.every((c) => CRAFTING_TYPE_WEAPONS[c] !== undefined)) return { state: "not-usable", source: "crafting-type" };
  }
  return UNKNOWN;
}

/** true when a part has a PoB weapon list. */
export const hasWeaponList = (s: SkillObject, lists: WeaponLists): boolean => s.grantsSkills.some((id) => !isSupportPart(id) && lists.has(id));

export function weaponAnswer(s: SkillObject, weaponTypeId: string, { requirements, lists, grants, weaponTypeIds }: WeaponData): WeaponAnswer {
  const fromList = (): WeaponAnswer => {
    const state = weaponState(s.grantsSkills, weaponTypeId, lists, weaponTypeIds);
    return state === "unknown" ? UNKNOWN : { state, source: "pob" };
  };
  const text = requirements.get(s.id);
  if (text !== undefined) {
    const r = requirementOf(text);
    // The data does not state which weapons leave a hand free for a shield.
    if (r.kind === "shield") return UNKNOWN;
    if (r.kind === "weapons") return { state: r.ids.includes(weaponTypeId) ? "usable" : "not-usable", source: "gem-text" };
    if (r.excluded.includes(weaponTypeId)) return { state: "not-usable", source: "gem-text" };
    return fromList();
  }
  if (grants.get(s.id)?.has(weaponTypeId)) return { state: "usable", source: "base-item" };
  return hasWeaponList(s, lists) ? fromList() : inferredAnswer(s, weaponTypeId, grants);
}
