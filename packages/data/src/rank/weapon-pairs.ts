// Which two weapons the player can hold together (phase 2F, item 5). The list uses a rule only for a skill whose only
// way is a weapon base item grant, when the chosen weapon is not the granting weapon. A pair has no order.
// A pair with no rule is "unknown". Unknown is not "not allowed".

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
