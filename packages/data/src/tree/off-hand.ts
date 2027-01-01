// The off-hand that the engine suggests for one weapon set (phase 4.2B, decision 13).
// It applies only if the main hand has a weapon and the off-hand is open. The first rule whose item the player can equip with the main hand wins:
// (a) the main skill needs a shield or two weapons, (b) the main or second defence is Block, (c) the main skill is an attack and the weapon can be used in pairs.
import { checkEquipmentPair, weaponName } from "../rank/weapon-pairs.js";
import type { EffectSkill } from "./load-effects.js";
import type { Defence } from "./states.js";

/** One weapon set. null: the player left the hand open. */
export interface WeaponSet {
  main: string | null;
  offHand: string | null;
}

/** "Companion: {0}" is "Companion" in a text for the player. The game puts the name of the Minion in the place of "{0}". */
export const shownName = (skill: string): string => skill.replace(/: \{0\}$/, "");

export interface OffHandSuggestion {
  offHand: string;
  reason: string;
}

export function suggestOffHand(set: WeaponSet, mainSkill: Pick<EffectSkill, "name" | "parts" | "offHand"> | null, defences: readonly (Defence | null)[]): OffHandSuggestion | null {
  const { main, offHand } = set;
  if (main === null || main === "Unarmed" || offHand !== null) return null;
  const canEquip = (item: string): boolean => checkEquipmentPair(main, item).state === "allowed";
  for (const { mains, item } of mainSkill?.offHand ?? []) {
    const wanted = item === "same" ? main : item;
    if ((mains === undefined || mains.includes(main)) && canEquip(wanted)) return { offHand: wanted, reason: `${shownName(mainSkill!.name)} needs ${item === "same" ? "two weapons" : `a ${item}`}.` };
  }
  if (defences.includes("Block") && canEquip("Shield")) return { offHand: "Shield", reason: "You selected Block as a defence." };
  const types = mainSkill?.parts.flatMap((part) => part.types) ?? [];
  // Supercharged Slam has the type "NoDualWield". No source explains it, so the engine does not suggest two weapons for it.
  if (types.includes("Attack") && !types.includes("NoDualWield") && canEquip(main)) return { offHand: main, reason: `${shownName(mainSkill!.name)} is an Attack, and you can use two weapons of the type ${weaponName(main)}.` };
  return null;
}
