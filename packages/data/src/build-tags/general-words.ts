// The keywords that the page does not suggest from a selected skill (D-126, decision 5).
// The game links these words in many skill texts to explain a rule. They do not say what is special about a skill.
// Each decision comes from the definition of the keyword in the pinned data (RePoE a81cb433). The search still offers each word, and its score does not change.

export interface GeneralWord {
  /** The name in the search. */
  name: string;
  /** Why the word is general. */
  reason: string;
}

export const GENERAL_WORDS: readonly GeneralWord[] = [
  { name: "Hit Damage", reason: "It is any damage that is not damage over time. Almost each skill with a hit has it." },
  { name: "Damage Conversion", reason: "It explains how the game calculates converted damage. The tags show the damage types of the skill." },
  { name: "Damage Gained as extra X", reason: "It explains which modifiers scale gained damage. It does not say which damage type the skill gains." },
  { name: "Damage Types", reason: "It is the list of the five damage types. The tags show those of the skill." },
  { name: "Elemental Damage Types", reason: "It is the list of the three elements. The tags show those of the skill." },
  { name: "Damage Contributing to Ailments", reason: "It explains which damage types count for an ailment. The page shows the ailments of the skill in their own list." },
  { name: "Limit", reason: "It says that only a number of effects can be active at one time." },
  { name: "Effect Consumption", reason: "It explains the order in which skills consume an effect. It does not say which effect." },
  { name: "Rarity", reason: "It is the rarity of a monster or an item. The player does not build it." },
  { name: "Monster Power", reason: "It is a number for the strength of a monster. The player does not build it." },
  { name: "Toughness", reason: "It is a value of a monster. The player does not build it." },
  { name: "Debuffs", reason: "It is each negative effect on an entity. The name of the effect is a separate keyword." },
  { name: "Buff/Debuff Magnitude", reason: "It explains the values of a buff or a debuff. It does not say which one." },
  { name: "Surpassing Chance", reason: "It explains a chance above 100%." },
  { name: "Recently", reason: "It means the last 4 seconds." },
  { name: "Stat Totals", reason: "It explains the order of a calculation." },
  { name: "Adding to Stat Totals", reason: "It explains the order of a calculation." },
  { name: "Gaining Stats from other Stats", reason: "It explains the order of a calculation." },
  { name: "Equipment", reason: "It is each item that a character can equip." },
  { name: "Equipped", reason: "It explains which items count as equipped." },
  { name: "Equippable Armours", reason: "It is the list of the item types that give defences." },
  { name: "Item Armour", reason: "It explains which armour value of an item counts." },
];

const names: ReadonlySet<string> = new Set(GENERAL_WORDS.map(({ name }) => name));

/** The page does not suggest this name from a selected skill. */
export const isGeneralWord = (name: string): boolean => names.has(name);
