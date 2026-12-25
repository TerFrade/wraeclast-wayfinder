// Weapon requirement lines of poe2db.tw skill pages (phase 2F, D-054, D-057). Level and attribute lines are not here.
// Each fact is an unconfirmed datamine. The team did not check the facts in game.
// The meaning of each text is in POE2DB_REQUIREMENT_TEXTS (weapons.ts).
// A record with a PoB weaponRequirements text needs no line (phase 4.1C). Parry, Shield Throw and Fragments Of The Past keep a line. When a record
// has a PoB text and a line, both together give the answer (agreedAnswer in weapons.ts). Now this is only Shield Throw.
// Axe Slash, Claw Stab, Fragments Of The Past and Parry give no fact, because more than one gem has the name. Thus 20 lines give 16 facts.

export const POE2DB_READ_DATE = "2026-12-16";
export const POE2DB_LABEL = "unconfirmed datamine";

/** Skill name, the text after "Requires: " and the page. */
export const POE2DB_REQUIREMENT_LINES: readonly (readonly [name: string, text: string, url: string])[] = [
  ["Axe Slash", "One Hand Axes", "https://poe2db.tw/us/Axe_Slash"],
  ["Claw Stab", "Claws", "https://poe2db.tw/us/Claw_Stab"],
  ["Cluster Trap", "Traps", "https://poe2db.tw/us/Cluster_Trap"],
  ["Concussive Trap", "Traps", "https://poe2db.tw/us/Concussive_Trap"],
  ["Contingency Plan", "Traps", "https://poe2db.tw/us/Contingency_Plan"],
  ["Detonate", "Traps", "https://poe2db.tw/us/Detonate"],
  ["Electrocution Trap", "Traps", "https://poe2db.tw/us/Electrocution_Trap"],
  ["Elemental Siphon", "Spears", "https://poe2db.tw/us/Elemental_Siphon"],
  ["Fire Trap", "Traps", "https://poe2db.tw/us/Fire_Trap"],
  ["Flail Strike", "Flails", "https://poe2db.tw/us/Flail_Strike"],
  ["Fragments Of The Past", "Any Martial Weapon, Unarmed", "https://poe2db.tw/us/Fragments_Of_The_Past"],
  ["Freezing Trap", "Traps", "https://poe2db.tw/us/Freezing_Trap"],
  ["Null Trap", "Traps", "https://poe2db.tw/us/Null_Trap"],
  ["Parry", "Bucklers, Targes", "https://poe2db.tw/us/Parry"],
  ["Poison Trap", "Traps", "https://poe2db.tw/us/Poison_Trap"],
  ["Shield Throw", "Bucklers, Thrown Shield, Targes", "https://poe2db.tw/us/Shield_Throw"],
  ["Shrapnel Trap", "Traps", "https://poe2db.tw/us/Shrapnel_Trap"],
  ["Spinning Inferno", "One Hand Maces, Two Hand Maces", "https://poe2db.tw/us/Spinning_Inferno"],
  ["The Stars Answer", "Wands", "https://poe2db.tw/us/The_Stars_Answer"],
  ["Weaver's Trap", "Traps", "https://poe2db.tw/us/Weaver's_Trap"],
];
