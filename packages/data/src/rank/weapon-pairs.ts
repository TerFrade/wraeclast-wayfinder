// Which two weapons the player can hold together (phase 2F, item 5). The list uses a rule only for a skill whose only
// way is a weapon base item grant, when the chosen weapon is not the granting weapon. A pair has no order.
// A pair with no rule is "unknown". Unknown is not "not allowed".

const WEAPON_NAMES: Readonly<Record<string, string>> = { Warstaff: "Quarterstaff", TrapTool: "Trap" };
/** The name that the player sees. Use it only in text. Comparisons use the ID. It is in this file because this file imports nothing. */
export const weaponName = (id: string): string => WEAPON_NAMES[id] ?? id;

export const PAIR_LABELS = {
  ownerFact: "owner fact, in game",
  community: "community sources, unconfirmed",
  twoHandTag: "deduced from the two-hand tag of the item data",
  noWeapon: "deduced: Unarmed holds no weapon",
  passive: "passive rule, not checked in game",
  passiveUnconfirmed: "passive rule, not confirmed",
} as const;

export interface PairRule {
  weapon: string;
  /** The other weapon type IDs. "any" means each other weapon type. */
  others: readonly string[] | "any";
  /** "conditional": the pair needs the passive, so the answer stays unknown. */
  state: "allowed" | "not-allowed" | "conditional";
  passive?: string;
  source: (typeof PAIR_LABELS)[keyof typeof PAIR_LABELS];
  /** The pages of a community rule. */
  urls?: readonly string[];
  /** The date on which the project read the pages. The reviewer read them on 2026-12-16. They agree with the rules. */
  readDate?: string;
}

const COMMUNITY_READ_DATE = "2026-12-16";

/** The first rule that fits a pair applies. */
export const PAIR_RULES: readonly PairRule[] = [
  { weapon: "Unarmed", others: "any", state: "not-allowed", source: PAIR_LABELS.noWeapon },
  { weapon: "Staff", others: "any", state: "not-allowed", source: PAIR_LABELS.twoHandTag },
  { weapon: "TrapTool", others: "any", state: "not-allowed", source: PAIR_LABELS.twoHandTag },
  { weapon: "Sceptre", others: ["Dagger"], state: "allowed", source: PAIR_LABELS.ownerFact },
  {
    weapon: "Sceptre",
    others: ["Spear", "One Hand Mace", "One Hand Sword"],
    state: "allowed",
    source: PAIR_LABELS.community,
    // poe2db states that a Sceptre can go in either hand (unconfirmed datamine).
    urls: ["https://www.poe2wiki.net/wiki/Sceptre", "https://poe2db.tw/us/Sceptres"],
    readDate: COMMUNITY_READ_DATE,
  },
  {
    weapon: "Sceptre",
    others: ["Wand"],
    state: "allowed",
    source: PAIR_LABELS.community,
    urls: ["https://www.poe2wiki.net/wiki/Weapon", "https://www.poe2wiki.net/wiki/Off_Hand"],
    readDate: COMMUNITY_READ_DATE,
  },
  { weapon: "Sceptre", others: ["Bow", "Crossbow", "Warstaff"], state: "not-allowed", source: PAIR_LABELS.twoHandTag },
  { weapon: "Sceptre", others: ["Talisman"], state: "conditional", passive: "Lord of the Wilds", source: PAIR_LABELS.passive },
  { weapon: "Sceptre", others: ["Two Hand Axe", "Two Hand Mace", "Two Hand Sword"], state: "conditional", passive: "Giant's Blood", source: PAIR_LABELS.passiveUnconfirmed },
  { weapon: "Wand", others: ["Dagger"], state: "not-allowed", source: PAIR_LABELS.ownerFact },
  {
    weapon: "Wand",
    others: ["Spear", "One Hand Mace", "One Hand Sword"],
    state: "not-allowed",
    source: PAIR_LABELS.community,
    // The poe2wiki table lists no Wand off hand for these weapons.
    urls: ["https://www.poe2wiki.net/wiki/Weapon"],
    readDate: COMMUNITY_READ_DATE,
  },
  { weapon: "Wand", others: ["Bow"], state: "conditional", passive: "Arcane Archery", source: PAIR_LABELS.passive },
  { weapon: "Wand", others: ["Two Hand Axe", "Two Hand Mace", "Two Hand Sword"], state: "conditional", passive: "Giant's Blood", source: PAIR_LABELS.passiveUnconfirmed },
  { weapon: "Wand", others: ["Crossbow", "Warstaff", "Talisman"], state: "not-allowed", source: PAIR_LABELS.twoHandTag },
];

/** The rule for two different weapon types. undefined when no rule fits. */
export function pairRule(a: string, b: string): PairRule | undefined {
  const fits = (r: PairRule, one: string, other: string): boolean => r.weapon === one && (r.others === "any" || r.others.includes(other));
  return PAIR_RULES.find((r) => fits(r, a, b) || fits(r, b, a));
}

/** Shield is the broad player choice. The other names are RePoE item class IDs. */
export const OFF_HAND_ITEM_IDS = ["Shield", "TowerShield", "CrestShield", "Targe", "Buckler", "Focus", "Quiver"] as const;
export const PASSIVE_SHIELD_IDS: readonly string[] = ["TowerShield", "CrestShield", "Targe", "Buckler"];
export const isOffHandItem = (id: string): boolean => OFF_HAND_ITEM_IDS.some((item) => item === id);

export interface EquipmentPairCheck {
  state: "allowed" | "conflict" | "warning";
  source: string | null;
  message: string | null;
}

const ONE_HAND_WEAPONS = ["Dagger", "One Hand Axe", "One Hand Mace", "One Hand Sword", "Spear", "Flail", "Claw", "Wand", "Sceptre"];
const DUAL_WIELD_WEAPONS = ["Dagger", "One Hand Axe", "One Hand Mace", "One Hand Sword"];
const GIANTS_BLOOD_WEAPONS = ["Two Hand Axe", "Two Hand Mace", "Two Hand Sword"];
export const isGiantsBloodWeapon = (id: string): boolean => GIANTS_BLOOD_WEAPONS.includes(id);
const TWO_HAND_WEAPONS = ["Bow", "Crossbow", "Warstaff", "Staff", "Talisman", "TrapTool"];
const OFF_HAND_SOURCES = "https://www.poe2wiki.net/wiki/Weapon and https://www.poe2wiki.net/wiki/Off_Hand";
const COMMUNITY = `${PAIR_LABELS.community} (${OFF_HAND_SOURCES})`;
const PASSIVE = "pinned GGG passive tree, allocation unknown";

/** Checks the two requested slots. The legacy pair lookup above serves single-weapon ranking. */
export function checkEquipmentPair(main: string, offHand: string): EquipmentPairCheck {
  const allowed = (source: string): EquipmentPairCheck => ({ state: "allowed", source, message: null });
  const conflict = (source: string, message: string): EquipmentPairCheck => ({ state: "conflict", source, message });
  const warning = (source: string | null, message: string): EquipmentPairCheck => ({ state: "warning", source, message });
  const name = `${weaponName(main)} with ${weaponName(offHand)} in the off-hand`;
  const cannot = `You cannot equip ${name}.`;
  const unconfirmed = `The tool cannot confirm whether you can equip ${name}.`;
  const passive = (skill: string, note = "") => warning(PASSIVE, `${name} can depend on ${skill}.${note}`);

  if (offHand === "Unarmed" || (main === "Unarmed" && !isOffHandItem(offHand))) return conflict(PAIR_LABELS.noWeapon, cannot);
  if (main === "Unarmed" && isOffHandItem(offHand) && offHand !== "Quiver") {
    return allowed(`${PAIR_LABELS.community} (https://www.poe2wiki.net/wiki/Unarmed and https://poe2db.tw/us/Keywords)`);
  }
  if (main === "Dagger" && (offHand === "Dagger" || offHand === "Sceptre" || offHand === "Buckler")) return allowed(PAIR_LABELS.ownerFact);

  if (main === "Talisman" && offHand === "Sceptre") return passive("Lord of the Wilds", " The passive requires a non-unique Sceptre.");
  if (main === "Staff" && offHand === "Focus") return passive("Instruments of Power");
  if (main === "Bow" && offHand === "Wand") return passive("Arcane Archery");
  if (main === "Bow" && offHand === "Quiver") return allowed(COMMUNITY);
  if (isGiantsBloodWeapon(main) || isGiantsBloodWeapon(offHand)) {
    const other = isGiantsBloodWeapon(main) ? offHand : main;
    if (other !== "Quiver" && other !== "Unarmed" && !TWO_HAND_WEAPONS.includes(other)) return passive("Giant's Blood");
  }
  if (TWO_HAND_WEAPONS.includes(main) || TWO_HAND_WEAPONS.includes(offHand)) return conflict(PAIR_LABELS.twoHandTag, cannot);

  if (main === "Sceptre" && !isOffHandItem(offHand)) return warning(COMMUNITY, `Community sources report that you cannot equip ${name}.`);
  if (main === offHand && DUAL_WIELD_WEAPONS.includes(main)) return allowed(COMMUNITY);
  if (ONE_HAND_WEAPONS.includes(main) && isOffHandItem(offHand) && offHand !== "Quiver") return allowed(COMMUNITY);

  const rule = pairRule(main, offHand);
  if (rule?.state === "allowed") return allowed(rule.urls === undefined ? rule.source : `${rule.source} (${rule.urls.join(", ")})`);
  if (rule?.state === "not-allowed" && rule.source === PAIR_LABELS.ownerFact) return conflict(rule.source, cannot);
  if (ONE_HAND_WEAPONS.includes(main) && (ONE_HAND_WEAPONS.includes(offHand) || offHand === "Quiver")) {
    return warning(COMMUNITY, `Community sources report that you cannot equip ${name}.`);
  }
  return warning(null, unconfirmed);
}
