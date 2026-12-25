// The weapon link of a skill (phase 2D and 2F, D-052, D-057). Sources, in this order: the field weaponRequirements of PoB
// Gems.json, the skills that a weapon base item grants (base_items.json), the field weaponTypes of the PoB skill files, the
// poe2db requirement lines (unconfirmed datamine), the owner statement for trigger meta gems, and, when no part has a
// list, the inferred rules (Spell rule, skill types, gem craftingTypes). An absent field is not "no requirement".
// When PoB and poe2db both state a need in words, the two texts together give the answer (agreedAnswer).
// Unknown is not "not usable": the code never drops a skill that it cannot decide.

import type { WeaponClass } from "../intent/weapon-check.js";
import type { ObjectSet, SkillObject } from "../objects/schemas.js";
import { isGiantsBloodWeapon, isOffHandItem, pairRule, PASSIVE_SHIELD_IDS, type EquipmentPairCheck, type PairRule } from "./weapon-pairs.js";
import { POE2DB_LABEL, POE2DB_REQUIREMENT_LINES } from "./poe2db-requirements.js";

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

export type InherentOffHandGrants = ReadonlyMap<string, ReadonlyMap<string, WeaponState>>;

interface EquipmentOption {
  main: string;
  offHand?: readonly string[];
}

/**
 * What one requirement text means. "group" is an "Any ... Martial Weapon" text. Its words give the three flags.
 * "not-weapon" is a text that names something else. It gives the answer "unknown" and stops the inferred rules.
 * "named" lists the off-hand item types that a shield text names itself. A group text ("Armoured Shield", "Any Shield") names none.
 */
export type Requirement =
  | { kind: "weapons"; ids: readonly string[]; equipment?: readonly EquipmentOption[] }
  | { kind: "group"; excluded: readonly string[]; melee: boolean; unarmed: boolean }
  | { kind: "shield"; shields: "any" | "armoured" | "parrying" | "parrying-or-thrown"; named?: readonly string[] }
  | { kind: "not-weapon" };

const only = (...ids: string[]): Requirement => ({ kind: "weapons", ids });
const group = (text: string): Requirement => ({ kind: "group", excluded: text.includes("non-Talisman") ? ["Talisman"] : [], melee: text.includes("Melee"), unarmed: text.includes("Unarmed") });
const groups = (...texts: string[]): Record<string, Requirement> => Object.fromEntries(texts.map((t) => [t, group(t)]));
const ANY_SHIELD: Requirement = { kind: "shield", shields: "any" };
const ARMOURED_SHIELD: Requirement = { kind: "shield", shields: "armoured" };
const BUCKLER_OR_TARGE: Requirement = { kind: "shield", shields: "parrying", named: ["Buckler", "Targe"] };
const SWORDS = ["One Hand Sword", "Two Hand Sword"] as const;
const DUAL_SWORDS: readonly EquipmentOption[] = SWORDS.map((main) => ({ main, offHand: SWORDS }));

/** The weaponRequirements values that are not a weapon. "The Unborn Lich" is on the gem "Soul Crystal: {0}". */
export const NOT_WEAPON_TEXTS: readonly string[] = ["The Unborn Lich"];

/**
 * Each weaponRequirements value of the snapshot that is a weapon. A value that is not here and not in NOT_WEAPON_TEXTS stops the load.
 * For a text with weapon pairs, the ids are the weapons that are usable when the off hand is not stated.
 * A main weapon of a pair that is not in the ids gives "unknown", because the answer depends on the off hand.
 * The equipment alternatives also consider two-handed swords where the pair can depend on Giant's Blood.
 */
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
  "Buckler, Targe": BUCKLER_OR_TARGE,
  Dagger: only("Dagger"),
  "One Hand Sword": only("One Hand Sword"),
  "Two Hand Sword": only("Two Hand Sword"),
  "One Hand Sword, Two Hand Sword": only(...SWORDS),
  "Dual Swords": { kind: "weapons", ids: ["One Hand Sword"], equipment: DUAL_SWORDS },
  "Dual Swords, Two Hand Sword": { kind: "weapons", ids: SWORDS, equipment: [...DUAL_SWORDS, { main: "Two Hand Sword" }] },
  "Dagger & Parrying Shield, Dual Daggers": { kind: "weapons", ids: ["Dagger"], equipment: [{ main: "Dagger", offHand: ["Dagger", "Buckler", "Targe"] }] },
};

export function requirementOf(text: string): Requirement {
  if (NOT_WEAPON_TEXTS.includes(text)) return { kind: "not-weapon" };
  const found = Object.hasOwn(REQUIREMENT_TEXTS, text) ? REQUIREMENT_TEXTS[text] : undefined;
  if (found === undefined) throw new Error(`Source data is not valid: the weaponRequirements value "${text}" has no meaning in REQUIREMENT_TEXTS and is not in NOT_WEAPON_TEXTS.`);
  return found;
}

/** Each weapon text of the poe2db lines. A new text stops the load. */
export const POE2DB_REQUIREMENT_TEXTS: Readonly<Record<string, Requirement>> = {
  Claws: only("Claw"),
  Flails: only("Flail"),
  Spears: only("Spear"),
  Traps: only("TrapTool"),
  Wands: only("Wand"),
  "One Hand Axes": only("One Hand Axe"),
  "One Hand Maces, Two Hand Maces": only("One Hand Mace", "Two Hand Mace"),
  ...groups("Any Martial Weapon, Unarmed"),
  "Bucklers, Targes": BUCKLER_OR_TARGE,
  "Bucklers, Thrown Shield, Targes": { kind: "shield", shields: "parrying-or-thrown", named: ["Buckler", "Targe"] },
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

/** One text about the weapon need of a skill, and the source that states it. */
export interface StatedNeed {
  text: string;
  need: Requirement;
  source: WeaponSource;
}

/** The PoB text and the poe2db line of one skill. */
export function statedNeeds(skillId: string, { requirements, poe2db }: Pick<WeaponData, "requirements" | "poe2db">): { pob?: StatedNeed; community?: StatedNeed } {
  const text = requirements.get(skillId);
  const fact = poe2db.get(skillId);
  return {
    ...(text === undefined ? {} : { pob: { text, need: requirementOf(text), source: "gem-text" } }),
    ...(fact === undefined ? {} : { community: { text: fact, need: poe2dbRequirementOf(fact), source: "poe2db" } }),
  };
}

/**
 * The answer when PoB and poe2db both state a need for one skill (D-122). An item that only one of them allows is
 * "unknown", because the sources do not agree. "Not usable" needs both sources.
 */
const agreedAnswer = (pob: WeaponAnswer, community: WeaponAnswer): WeaponAnswer => (pob.state === community.state ? pob : UNKNOWN);

/** Gem ID (field gameId, not the JSON key) to the weaponRequirements text. */
export type WeaponRequirements = ReadonlyMap<string, string>;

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

/** onlyNeed: the answer of this one text. For a group text ("Any ... Martial Weapon") the code also reads the PoB weapon list. It reads no other source. */
function itemWeaponAnswer(s: SkillObject, weaponTypeId: string, data: WeaponData, explicit: boolean, onlyNeed?: StatedNeed): WeaponAnswer {
  const { lists, grants, weaponTypeIds, classes, grantOnly } = data;
  const listed = hasWeaponList(s, lists);
  const fromList = (): WeaponAnswer => {
    const state = weaponState(s.grantsSkills, weaponTypeId, lists, weaponTypeIds);
    return state === "unknown" ? UNKNOWN : { state, source: "pob" };
  };
  const fromText = ({ need: r, source }: StatedNeed): WeaponAnswer => {
    const say = (usable: boolean): WeaponAnswer => ({ state: usable ? "usable" : "not-usable", source });
    // The data does not state which weapons leave a hand free for a shield.
    if (r.kind === "shield" || r.kind === "not-weapon") return UNKNOWN;
    if (r.kind === "weapons") {
      if (r.ids.includes(weaponTypeId)) return say(true);
      return r.equipment?.some((option) => option.main === weaponTypeId) ? UNKNOWN : say(false);
    }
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
  if (onlyNeed !== undefined) return fromText(onlyNeed);
  const { pob, community } = statedNeeds(s.id, data);
  if (pob !== undefined) return community === undefined ? fromText(pob) : agreedAnswer(fromText(pob), fromText(community));
  if (grants.get(s.id)?.has(weaponTypeId)) return { state: "usable", source: "base-item" };
  if (grantOnly.has(s.id)) {
    return explicit ? { state: "not-usable", source: "base-item" } : pairAnswer([...(grants.get(s.id) ?? [])], weaponTypeId);
  }
  if (listed) {
    const answer = fromList();
    if (answer.state !== "unknown") return answer;
  }
  if (community !== undefined) return fromText(community);
  if (listed) return UNKNOWN;
  // No source states a weapon for the gem.
  if (!grants.has(s.id) && isTriggerMeta(s)) return { state: "usable", source: "owner-statement" };
  return inferredAnswer(s, weaponTypeId, grants);
}

export function shieldState(offHand: string | null, shields: Extract<Requirement, { kind: "shield" }>["shields"]): WeaponState {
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

  /** onlyNeed: see itemWeaponAnswer. */
  const answerFor = (stated: StatedNeed | undefined, onlyNeed?: StatedNeed): WeaponAnswer => {
    if (stated?.need.kind === "shield") return forOffHand(shieldState(equippedOffHand, stated.need.shields), stated.source);
    if (stated?.need.kind === "weapons" && stated.need.equipment !== undefined) {
      const { source } = stated;
      const options = stated.need.equipment.filter((option) => option.main === main);
      if (options.some((option) => option.offHand === undefined)) return forMain({ state: "usable", source });
      if (equippedOffHand !== null && options.some((option) => option.offHand?.includes(equippedOffHand))) return forOffHand("usable", source);
      if (equippedOffHand === "Shield" && options.some((option) => option.offHand?.includes("Targe"))) return { state: "unknown", source };
      return { state: "not-usable", source };
    }

    const mainAnswer = forMain(itemWeaponAnswer(s, main, data, true, onlyNeed));
    if (mainAnswer.state === "usable" || equippedOffHand === null) return mainAnswer;
    if (isOffHandItem(equippedOffHand)) {
      return data.grants.get(s.id)?.has(equippedOffHand) ? forOffHand("usable", "base-item") : mainAnswer;
    }
    const offAnswer = itemWeaponAnswer(s, equippedOffHand, data, true, onlyNeed);
    if (offAnswer.state === "usable") return forOffHand("usable", offAnswer.source!);
    if (mainAnswer.state === "unknown" || offAnswer.state === "unknown") return UNKNOWN;
    return mainAnswer;
  };
  const { pob, community } = statedNeeds(s.id, data);
  const agreed = (): WeaponAnswer | undefined =>
    pob !== undefined && community !== undefined ? agreedAnswer(answerFor(pob, pob), answerFor(community, community)) : undefined;

  const inherent = s.grantsSkills.map((id) => data.inherentOffHandGrants?.get(id)).find((states) => states !== undefined);
  if (inherent !== undefined) {
    const item: WeaponState = equippedOffHand === null ? "not-usable" : inherent.get(equippedOffHand) ?? "not-usable";
    // Only some base items of this type grant the skill. A PoB text that names the type itself is evidence for the type, so it decides.
    // A group text does not tell which items grant the skill, so the answer stays unknown.
    if (item === "unknown" && equippedOffHand !== null && pob?.need.kind === "shield" && pob.need.named?.includes(equippedOffHand)) {
      const answer = agreed() ?? answerFor(pob, pob);
      if (answer.state === "usable") return answer;
    }
    return forOffHand(item, "inherent-off-hand");
  }
  return agreed() ?? answerFor(pob ?? community);
}
