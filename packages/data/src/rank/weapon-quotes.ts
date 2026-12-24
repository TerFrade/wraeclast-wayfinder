// The reviewed quotes for skills whose description names equipment, with no stated weapon need in PoB or poe2db (D-105).
// The entries are decisions by hand, sorted by skill ID. The page quotes the game and adds no conclusion: a word search cannot
// see if the text names the equipment of the player, for example for Keeper of the Flame.
// A test checks each quote against the snapshot. It also fails when a skill that only the text removes from the rule in
// needs.ts (noWeaponRequirementIds) has no entry. "reason" is for the reviewer and not for the player.

export interface WeaponQuote {
  skillId: string;
  name: string;
  /** The exact words of the description, without the link marks. */
  quote: string;
  reason: string;
}

export const WEAPON_QUOTES: readonly WeaponQuote[] = [
  { skillId: "Metadata/Items/Gem/SkillGemArcaneParry", name: "Arcane Parry", quote: "your next successful Parry will Trigger Arcane Wave", reason: "The skill does something only after a Parry. No source states the equipment for the Parry." },
  { skillId: "Metadata/Items/Gem/SkillGemPlayerDefaultUnarmed", name: "Punch", quote: "Perform an Unarmed Strike.", reason: "The text says Unarmed. No source states it as a need." },
  { skillId: "Metadata/Items/Gem/SkillGemScrapCollector", name: "Scrap Collector", quote: "your Traps and Grenades leave behind Scrap Remnants when they detonate", reason: "The skill does something only with Traps and Grenades. No source states a weapon." },
  { skillId: "Metadata/Items/Gems/SkillGemChayulaClone", name: "Keeper of the Flame", quote: "The Keeper will use socketed Quarterstaff Skills.", reason: "The text names a Quarterstaff for the companion, not for the player." },
  { skillId: "Metadata/Items/Gems/SkillGemRhoaMount", name: "Rhoa Mount", quote: "while you're wielding a Bow or Spear", reason: "The text names two weapons for a part of the skill. No source states them as a need." },
];
