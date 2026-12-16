// The weapon link of a skill (phase 2D and 2F, D-052, D-057). Sources, in this order: the field weaponRequirements of PoB
// Gems.json, the skills that a weapon base item grants (base_items.json), the field weaponTypes of the PoB skill files, the
// poe2db requirement lines (unconfirmed datamine), the owner statement for trigger meta gems, and, when no part has a
// list, the inferred rules (Spell rule, skill types, gem craftingTypes). An absent field is not "no requirement".
// Unknown is not "not usable": the code never drops a skill that it cannot decide.

import type { WeaponClass } from "../intent/weapon-check.js";
import type { ObjectSet, SkillObject } from "../objects/schemas.js";
import { readSnapshotJson, type LoadedSnapshotSet } from "../set.js";
import { isGiantsBloodWeapon, isOffHandItem, pairRule, PASSIVE_SHIELD_IDS, type EquipmentPairCheck, type PairRule } from "./weapon-pairs.js";
import { POE2DB_LABEL, POE2DB_REQUIREMENT_LINES } from "./poe2db-requirements.js";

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

/** The pinned RePoE implicit IDs and the corresponding PoB granted skill IDs. */
const INHERENT_SHIELD_SKILLS = {
  ShieldImplicitDisplayRaiseShield1: "ShieldBlockPlayer",
  BucklerImplicitDisplayParry1: "ParryPlayer",
} as const;

export type InherentOffHandGrants = ReadonlyMap<string, ReadonlyMap<string, WeaponState>>;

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

interface EquipmentOption {
  main: string;
  offHand?: readonly string[];
}

/** What one requirement text means. "group" is an "Any ... Martial Weapon" text. Its words give the three flags. */
export type Requirement =
  | { kind: "weapons"; ids: readonly string[]; equipment?: readonly EquipmentOption[] }
  | { kind: "group"; excluded: readonly string[]; melee: boolean; unarmed: boolean }
  | { kind: "shield"; shields: "any" | "armoured" | "parrying" | "parrying-or-thrown" };

const only = (...ids: string[]): Requirement => ({ kind: "weapons", ids });
const group = (text: string): Requirement => ({ kind: "group", excluded: text.includes("non-Talisman") ? ["Talisman"] : [], melee: text.includes("Melee"), unarmed: text.includes("Unarmed") });
const groups = (...texts: string[]): Record<string, Requirement> => Object.fromEntries(texts.map((t) => [t, group(t)]));
const ANY_SHIELD: Requirement = { kind: "shield", shields: "any" };
const ARMOURED_SHIELD: Requirement = { kind: "shield", shields: "armoured" };
const SWORDS = ["One Hand Sword", "Two Hand Sword"] as const;
const DUAL_SWORDS: readonly EquipmentOption[] = SWORDS.map((main) => ({ main, offHand: SWORDS }));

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
  ...groups("Any Martial Weapon", "Any Martial Weapon, Unarmed", "Any Melee Martial Weapon", "Any Melee Martial Weapon or Unarmed", "Any non-Talisman Martial Weapon", "Any non-Talisman Melee Martial Weapon"),
  "Armoured Shield": ARMOURED_SHIELD,
  "Any Shield": ANY_SHIELD,
};

export function requirementOf(text: string): Requirement {
  const found = Object.hasOwn(REQUIREMENT_TEXTS, text) ? REQUIREMENT_TEXTS[text] : undefined;
  if (found === undefined) throw new Error(`Source data is not valid: the weaponRequirements value "${text}" has no meaning in REQUIREMENT_TEXTS.`);
  return found;
}

/**
 * Each weapon text of the poe2db lines. A new text stops the load. The ids keep the single-weapon answers.
 * The equipment alternatives also consider two-handed swords where the pair can depend on Giant's Blood.
 */
export const POE2DB_REQUIREMENT_TEXTS: Readonly<Record<string, Requirement>> = {
  Bows: only("Bow"),
  Claws: only("Claw"),
  Crossbows: only("Crossbow"),
  Daggers: only("Dagger"),
  Flails: only("Flail"),
  Quarterstaves: only("Warstaff"),
  Spears: only("Spear"),
  Talismans: only("Talisman"),
  Traps: only("TrapTool"),
  Unarmed: only("Unarmed"),
  Wands: only("Wand"),
  "One Hand Axes": only("One Hand Axe"),
  "One Hand Maces": only("One Hand Mace"),
  "One Hand Swords": only("One Hand Sword"),
  "Two Hand Maces": only("Two Hand Mace"),
  "Two Hand Swords": only("Two Hand Sword"),
  "One Hand Maces, Two Hand Maces": only("One Hand Mace", "Two Hand Mace"),
  "One Hand Swords, Two Hand Swords": only("One Hand Sword", "Two Hand Sword"),
  "Bows, Spears": only("Bow", "Spear"),
  "Bows, Spears, Crossbows": only("Bow", "Spear", "Crossbow"),
  "Dual Swords": { kind: "weapons", ids: ["One Hand Sword"], equipment: DUAL_SWORDS },
  "Dual Swords, Two Hand Sword": { kind: "weapons", ids: SWORDS, equipment: [...DUAL_SWORDS, { main: "Two Hand Sword" }] },
  "Dagger & Parrying Shield, Dual Daggers": { kind: "weapons", ids: ["Dagger"], equipment: [{ main: "Dagger", offHand: ["Dagger", "Buckler", "Targe"] }] },
  ...groups("Any Martial Weapon", "Any Martial Weapon, Unarmed", "Any Melee Martial Weapon", "Any Melee Martial Weapon or Unarmed", "Any non-Talisman Martial Weapon", "Any non-Talisman Melee Martial Weapon"),
  "Armoured Shield": ARMOURED_SHIELD,
  "Any Shield": ANY_SHIELD,
  "Bucklers, Targes": { kind: "shield", shields: "parrying" },
  "Bucklers, Thrown Shield, Targes": { kind: "shield", shields: "parrying-or-thrown" },
};

export function poe2dbRequirementOf(text: string): Requirement {
  const found = Object.hasOwn(POE2DB_REQUIREMENT_TEXTS, text) ? POE2DB_REQUIREMENT_TEXTS[text] : undefined;
  if (found === undefined) throw new Error(`Source data is not valid: the poe2db requirement "${text}" has no meaning in POE2DB_REQUIREMENT_TEXTS.`);
  return found;
}

/** Gem ID to the poe2db requirement text. */
export type Poe2dbRequirements = ReadonlyMap<string, string>;

/**
 * poe2db has one page for each skill name. A unique entry that shares a name with a normal gem gets no fact. When two or
 * more normal gems share a name, the page does not tell which gem it describes, so no gem gets the fact.
 */
export function loadPoe2dbRequirements(objects: Pick<ObjectSet, "skills">, lines: readonly (readonly [string, string, string])[] = POE2DB_REQUIREMENT_LINES): Poe2dbRequirements {
  const out = new Map<string, string>();
  for (const [name, text] of lines) {
    poe2dbRequirementOf(text);
    const named = objects.skills.filter((s) => s.displayName === name);
    const normal = named.filter((s) => !s.isUnique);
    const target = normal.length > 0 ? normal : named;
    if (target.length === 1) out.set(target[0]!.id, text);
  }
  return out;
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
  poe2db: Poe2dbRequirements;
  /** Weapon type ID to its class (D-041, intent/weapon-check.ts). */
  classes: ReadonlyMap<string, WeaponClass>;
  /** The skills whose only way is a weapon base item grant (needs.ts, grantOnlySkills). */
  grantOnly: ReadonlySet<string>;
  inherentOffHandGrants?: InherentOffHandGrants;
}

/** A spell that one of these base items grants is not proved for another weapon. */
const CASTER_GRANT_TYPES: readonly string[] = ["Wand", "Sceptre", "Staff"];

export type WeaponSource = "gem-text" | "base-item" | "inherent-off-hand" | "pob" | "poe2db" | "owner-statement" | "weapon-pair" | "spell-inferred" | "skill-type" | "crafting-type" | "hand-requirement";

export const WEAPON_SOURCE_LABEL: Readonly<Record<WeaponSource, string>> = {
  "gem-text": "PoB weaponRequirements",
  "base-item": "weapon base item grants the skill",
  "inherent-off-hand": "inherent skill from the RePoE base item data",
  pob: "PoB weaponTypes",
  poe2db: `poe2db, ${POE2DB_LABEL}`,
  "owner-statement": "owner statement, not checked in game",
  "weapon-pair": "weapon pair rule",
  "spell-inferred": "Spell rule, inferred",
  "skill-type": "active skill type, inferred",
  "crafting-type": "gem craftingTypes, inferred",
  "hand-requirement": "RePoE active skill type",
};

export interface WeaponAnswer {
  state: WeaponState;
  /** null when no source gives an answer. */
  source: WeaponSource | null;
  /** Set when a pair rule tells which second weapon the skill needs. */
  pair?: { granting: string; rule: PairRule };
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

/**
 * The answer for a skill that only a weapon grants, when the chosen weapon is a different type. One allowed pair is
 * enough. A pair with no rule keeps the answer unknown.
 */
function pairAnswer(granting: readonly string[], weaponTypeId: string): WeaponAnswer {
  const pairs = [...granting].sort().map((g) => ({ granting: g, rule: pairRule(g, weaponTypeId) }));
  const found = (state: PairRule["state"]) => pairs.find((p): p is { granting: string; rule: PairRule } => p.rule?.state === state);
  const allowed = found("allowed");
  if (allowed !== undefined) return { state: "usable", source: "weapon-pair", pair: allowed };
  const conditional = found("conditional");
  if (conditional !== undefined) return { state: "unknown", source: null, pair: conditional };
  if (pairs.some((p) => p.rule === undefined)) return UNKNOWN;
  return { state: "not-usable", source: "weapon-pair", pair: found("not-allowed")! };
}

/**
 * D-057: a meta gem that triggers other skills. The data shows it by the type TriggersOtherSkill or by the gem tag
 * "trigger". The type "Triggered" alone does not count.
 */
export const isTriggerMeta = (s: SkillObject): boolean => {
  const types = partTypes(s).flat();
  return types.includes("Meta") && (types.includes("TriggersOtherSkill") || s.tags.includes("trigger"));
};

export function weaponAnswer(s: SkillObject, weaponTypeId: string, data: WeaponData): WeaponAnswer {
  return itemWeaponAnswer(s, weaponTypeId, data, false);
}

function itemWeaponAnswer(s: SkillObject, weaponTypeId: string, data: WeaponData, explicit: boolean): WeaponAnswer {
  const { requirements, lists, grants, weaponTypeIds, poe2db, classes, grantOnly } = data;
  const listed = hasWeaponList(s, lists);
  const fromList = (): WeaponAnswer => {
    const state = weaponState(s.grantsSkills, weaponTypeId, lists, weaponTypeIds);
    return state === "unknown" ? UNKNOWN : { state, source: "pob" };
  };
  const fromText = (r: Requirement, source: WeaponSource): WeaponAnswer => {
    const say = (usable: boolean): WeaponAnswer => ({ state: usable ? "usable" : "not-usable", source });
    // The data does not state which weapons leave a hand free for a shield.
    if (r.kind === "shield") return UNKNOWN;
    if (r.kind === "weapons") return say(r.ids.includes(weaponTypeId));
    if (r.excluded.includes(weaponTypeId)) return say(false);
    // A PoB weapon list has priority over the general group.
    if (listed) return fromList();
    const kind = classes.get(weaponTypeId);
    if (kind === "unarmed") return say(r.unarmed);
    if (kind === "caster") return say(false);
    if (kind !== "martial") return UNKNOWN;
    if (!r.melee) return say(true);
    // No source states if a Trap is melee.
    if (weaponTypeId === "TrapTool") return UNKNOWN;
    return say(weaponTypeId !== "Bow" && weaponTypeId !== "Crossbow");
  };
  const text = requirements.get(s.id);
  if (text !== undefined) return fromText(requirementOf(text), "gem-text");
  if (grants.get(s.id)?.has(weaponTypeId)) return { state: "usable", source: "base-item" };
  if (grantOnly.has(s.id)) {
    return explicit ? { state: "not-usable", source: "base-item" } : pairAnswer([...(grants.get(s.id) ?? [])], weaponTypeId);
  }
  if (listed) {
    const answer = fromList();
    if (answer.state !== "unknown") return answer;
  }
  const fact = poe2db.get(s.id);
  if (fact !== undefined) return fromText(poe2dbRequirementOf(fact), "poe2db");
  if (listed) return UNKNOWN;
  // No source states a weapon for the gem.
  if (!grants.has(s.id) && isTriggerMeta(s)) return { state: "usable", source: "owner-statement" };
  return inferredAnswer(s, weaponTypeId, grants);
}

function shieldState(offHand: string | null, shields: Extract<Requirement, { kind: "shield" }>["shields"]): WeaponState {
  if (offHand === null || (offHand !== "Shield" && !PASSIVE_SHIELD_IDS.includes(offHand))) return "not-usable";
  if (shields === "any") return "usable";
  if (shields === "armoured") return offHand === "Buckler" ? "not-usable" : "usable";
  if (offHand === "Buckler" || offHand === "Targe") return "usable";
  return offHand === "Shield" || shields === "parrying-or-thrown" ? "unknown" : "not-usable";
}

/** The selected equipment occupies both slots. No third item can supply a requirement or grant. */
export function loadoutWeaponAnswer(s: SkillObject, main: string, offHand: string, pair: EquipmentPairCheck, data: WeaponData): WeaponAnswer {
  const equippedOffHand = pair.state === "conflict" ? null : offHand;
  const forOffHand = (state: WeaponState, source: WeaponSource): WeaponAnswer =>
    state === "usable" && pair.state === "warning" ? UNKNOWN : { state, source };

  const types = s.grantedSkills.filter((part) => part.isSupport !== true && !isSupportPart(part.id)).map((part) => part.activeSkillTypes ?? []);
  const everyPartHas = (type: string): boolean => types.length > 0 && types.every((part) => part.includes(type));
  const dualWieldOnly = everyPartHas("DualWieldOnly");
  if (dualWieldOnly) {
    const cannotDualWield = (id: string) => isOffHandItem(id) || id === "Unarmed" || data.classes.get(id) === "caster";
    if (equippedOffHand === null || cannotDualWield(main) || cannotDualWield(equippedOffHand)) {
      return { state: "not-usable", source: "hand-requirement" };
    }
  }
  const mainDependsOnPair = dualWieldOnly || (isGiantsBloodWeapon(main) && everyPartHas("RequiresBothHands"));
  const forMain = (answer: WeaponAnswer): WeaponAnswer =>
    answer.state === "usable" && mainDependsOnPair && pair.state === "warning" ? UNKNOWN : answer;

  const inherent = s.grantsSkills.map((id) => data.inherentOffHandGrants?.get(id)).find((states) => states !== undefined);
  if (inherent !== undefined) {
    return forOffHand(equippedOffHand === null ? "not-usable" : inherent.get(equippedOffHand) ?? "not-usable", "inherent-off-hand");
  }

  const gemText = data.requirements.get(s.id);
  const databaseText = data.poe2db.get(s.id);
  const stated = gemText !== undefined ? requirementOf(gemText) : databaseText !== undefined ? poe2dbRequirementOf(databaseText) : undefined;
  const source = gemText !== undefined ? "gem-text" : "poe2db";
  if (stated?.kind === "shield") {
    const state = shieldState(equippedOffHand, stated.shields);
    return forOffHand(state, source);
  }
  if (stated?.kind === "weapons" && stated.equipment !== undefined) {
    const options = stated.equipment.filter((option) => option.main === main);
    if (options.some((option) => option.offHand === undefined)) return forMain({ state: "usable", source });
    if (equippedOffHand !== null && options.some((option) => option.offHand?.includes(equippedOffHand))) return forOffHand("usable", source);
    if (equippedOffHand === "Shield" && options.some((option) => option.offHand?.includes("Targe"))) return { state: "unknown", source };
    return { state: "not-usable", source };
  }

  const mainAnswer = forMain(itemWeaponAnswer(s, main, data, true));
  if (mainAnswer.state === "usable" || equippedOffHand === null) return mainAnswer;
  if (isOffHandItem(equippedOffHand)) {
    return data.grants.get(s.id)?.has(equippedOffHand) ? forOffHand("usable", "base-item") : mainAnswer;
  }
  const offAnswer = itemWeaponAnswer(s, equippedOffHand, data, true);
  if (offAnswer.state === "usable") return forOffHand("usable", offAnswer.source!);
  if (mainAnswer.state === "unknown" || offAnswer.state === "unknown") return UNKNOWN;
  return mainAnswer;
}
