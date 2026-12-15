// The in-game flag of each weapon type (D-043). A hand-written table, like the alias table of D-038.
// The flag never removes a weapon type from the objects. It is information for later phases.
// Rule: a type is "in-game" only with evidence. Without evidence the state is "unknown", never "in-game".
// Owner checks in game (2026-12-16): Crossbow exists. Axe x2, Claw and Flail do not exist.
// The local data cannot tell: every base item of Axe, Claw and Flail has release state "released".
// A real drop level of a base item is not evidence of in-game status. Axe, Claw and Flail base items have one too.
// The community lines come from the lead research of 2026-12-16. They are unconfirmed datamine. The owner did not test them in game.

import type { InGameFlag } from "./schemas.js";

const LEAD_RESEARCH = "community sources, lead research 2026-12-16; no official source";
const MISSING_SOURCE = "pcgames.de 2026-12-11; raiddex.com 2026-12-13; Fextralife weapons page";
const MISSING_EVIDENCE =
  "community sources say this weapon type is missing in 1.0 (pcgames.de 2026-12-11, raiddex.com 2026-12-13, Fextralife weapons page); no official source; local data marks every base item released";

function inGame(evidence: string, source: string = LEAD_RESEARCH): InGameFlag {
  return { state: "in-game", evidence, source };
}
const OWNER_CHECK = "owner-verified in game (2026-12-16)";
/** Owner-verified as missing (Axe x2, Claw, Flail). The community text stays as the second line. */
function notInGame(): InGameFlag {
  return { state: "not-in-game", evidence: OWNER_CHECK + "\n" + MISSING_EVIDENCE, source: "owner, in game 2026-12-16; " + MISSING_SOURCE };
}
const NO_TEST = "no official source; the owner did not test this in game";
const DROP_FACT = "Plain fact, not evidence of in-game status: the base items have a real drop level.";
const FEX = "Fextralife weapons page";
const RAID = "raiddex.com weapon-types guide (checked for version 1.0.0, 2026-12-13)";
const POE2DB = "poe2db.tw base-item pages";

/** Raiddex says 1.0 added the type. Fextralife agrees. */
function raiddex(extra = ""): InGameFlag {
  return inGame(`community sources: ${RAID} says 1.0 added this weapon type; ${FEX} agrees; ${NO_TEST}. ${DROP_FACT}${extra}`, `${RAID}; ${FEX}`);
}
/** poe2db lists base items. Fextralife lists the type as playable. */
function poe2db(extra = ""): InGameFlag {
  return inGame(`community sources: ${POE2DB} list base items for this weapon type; ${FEX} lists it as playable; ${NO_TEST}. ${DROP_FACT}${extra}`, `${POE2DB}; ${FEX}`);
}
/** Fextralife only. */
function oneList(): InGameFlag {
  return inGame(`community sources: only the ${FEX} lists this weapon type as playable; ${NO_TEST}. ${DROP_FACT}`, FEX);
}

/** The flag of each id in WEAPON_TYPE_IDS. A test checks that both lists have the same ids. */
export const WEAPON_FLAGS: Readonly<Record<string, InGameFlag>> = {
  Bow: poe2db(),
  Claw: notInGame(),
  Crossbow: inGame(OWNER_CHECK + ": Crossbows exist (the Mercenary starts with one; any class can equip it)\ncommunity sources, lead research 2026-12-16: playable in 1.0; " + NO_TEST + "." , "owner, in game 2026-12-16; " + LEAD_RESEARCH),
  Dagger: raiddex(),
  Flail: notInGame(),
  "One Hand Axe": notInGame(),
  "One Hand Mace": poe2db(),
  "One Hand Sword": raiddex(),
  Sceptre: oneList(),
  Spear: poe2db(),
  Staff: oneList(),
  Talisman: poe2db(),
  TrapTool: raiddex(" The MartialWeapon keyword lists Traps."),
  "Two Hand Axe": notInGame(),
  "Two Hand Mace": poe2db(),
  "Two Hand Sword": raiddex(),
  Unarmed: {
    state: "unknown",
    evidence: "Unarmed is a state, not an item. It has no base item. No source was checked for it as a weapon type",
    source: "none",
  },
  Wand: oneList(),
  Warstaff: poe2db(" The game name of the weapon is Quarterstaff."),
};
