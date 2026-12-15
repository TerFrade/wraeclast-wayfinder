// The weapon and Unarmed check (D-041). The lists come from the 2A data at map time. No weapon name is written in the code.
// Martial list: the link marks in the definition of the keyword MartialWeapon. The key of a mark ([Axe|Axes] gives Axe)
//   joins to the weapon types through their category link key (weaponType.keywordId).
// Caster list: the plain text of the keyword CasterWeapon ("Sceptres, Staves and Wands"). It joins by weapon type name.
// A weapon type in neither list, and not Unarmed, is "unknown". It is never Martial.

import type { ObjectSet } from "../objects/schemas.js";

export type WeaponClass = "martial" | "caster" | "unarmed" | "unknown";

export interface WeaponClassTable {
  /** Weapon type ID to class. Every weapon type has an entry. */
  byId: Map<string, WeaponClass>;
  /** The link keys in the MartialWeapon definition. */
  martialKeys: string[];
  /** The Martial link keys that no weapon type has. Empty now: Trap joins to the weapon type TrapTool. A data change shows here. */
  martialKeysWithoutType: string[];
  /** The names in the CasterWeapon text. */
  casterNames: string[];
  /** The Caster names that no weapon type has. A text change shows here. */
  casterNamesWithoutType: string[];
  /** Problems with the source text (a keyword is absent, or a list is empty). */
  problems: string[];
}

/** The link keys of the sentence "... are Martial Weapons." in the raw definition. */
export function martialKeys(rawDefinition: string): string[] {
  const m = /([^.]*?)\s+are Martial Weapons/.exec(rawDefinition.replace(/\s+/g, " "));
  if (m === null) return [];
  const keys: string[] = [];
  for (const mark of m[1]!.matchAll(/\[([^\]|]+)(?:\|[^\]]*)?\]/g)) keys.push(mark[1]!);
  return [...new Set(keys)];
}

/** The names in the sentence "Caster Weapons are A, B and C." */
export function casterNames(definition: string): string[] {
  const m = /Caster Weapons are ([^.]+)\./.exec(definition.replace(/\s+/g, " "));
  if (m === null) return [];
  return m[1]!
    .split(/,\s*|\s+and\s+/)
    .map((x) => x.trim())
    .filter((x) => x !== "");
}

export function weaponClassTable(objects: ObjectSet): WeaponClassTable {
  const problems: string[] = [];
  const mk = objects.keywords.find((k) => k.id === "MartialWeapon");
  const ck = objects.keywords.find((k) => k.id === "CasterWeapon");
  if (mk === undefined) problems.push("The keyword MartialWeapon is not in the data.");
  if (ck === undefined) problems.push("The keyword CasterWeapon is not in the data.");
  const mKeys = mk === undefined ? [] : martialKeys(mk.rawDefinition);
  const cNames = ck === undefined ? [] : casterNames(ck.definition);
  if (mk !== undefined && mKeys.length === 0) problems.push("The MartialWeapon definition gives no weapon link marks.");
  if (ck !== undefined && cNames.length === 0) problems.push("The CasterWeapon text gives no weapon names.");

  const byId = new Map<string, WeaponClass>();
  for (const w of objects.weaponTypes) {
    let c: WeaponClass = "unknown";
    if (w.keywordId === "Unarmed") c = "unarmed";
    else if (w.keywordId !== null && mKeys.includes(w.keywordId)) c = "martial";
    else if (w.name !== null && cNames.includes(w.name)) c = "caster";
    byId.set(w.id, c);
  }
  const typeKeys = new Set(objects.weaponTypes.map((w) => w.keywordId));
  const typeNames = new Set(objects.weaponTypes.map((w) => w.name));
  return {
    byId,
    martialKeys: mKeys,
    martialKeysWithoutType: mKeys.filter((k) => !typeKeys.has(k)),
    casterNames: cNames,
    casterNamesWithoutType: cNames.filter((n) => !typeNames.has(n)),
    problems,
  };
}
