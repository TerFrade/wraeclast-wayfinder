// The texts for a skill whose weapon answer is not "usable", when the data can say more than "not checked" (D-105).
// They are for display only. The weapon answer does not change.

import type { ObjectSet, SkillObject } from "../objects/schemas.js";
import { skillSourceWays, statedNeedText, type NeedsData } from "./needs.js";
import type { WeaponQuote } from "./weapon-quotes.js";
import { hasWeaponList, partTypes, shieldState } from "./weapons.js";

/** The IDs of the selected weapon and off-hand item. null when there is none. */
export interface SelectedEquipment {
  weaponId: string | null;
  offHandId: string | null;
}

/**
 * true when the player already has what the text "Requires" or "Comes from" names: an off-hand item that is known to
 * meet the stated shield need, or a weapon base item that grants the skill, in one of the two hands. When the text names
 * two different needs, the item must meet both, as in the weapon answer (D-122).
 */
export function hasNamedItem(skillId: string, { weaponId, offHandId }: SelectedEquipment, data: Pick<NeedsData, "requirements" | "poe2db" | "grants">): boolean {
  const stated = statedNeedText(skillId, data);
  if (stated !== undefined) return stated.needs.every((need) => need.kind === "shield" && shieldState(offHandId, need.shields) === "usable");
  const granting = data.grants.get(skillId);
  return [weaponId, offHandId].some((id) => id !== null && granting?.has(id));
}

/** The sources as short names: "Weapon skill (Sceptre)" and "granted by item modifier" become "Sceptre, item modifier". */
const sourceNames = (ways: readonly string[]): string =>
  ways.map((way) => way.replace(/^Weapon skill \((.+)\)$/, "$1").replace(/^granted by /i, "").replace(/^unique item skill$/, "unique item")).join(", ");

const sameParts = (a: SkillObject, b: SkillObject): boolean => {
  const parts = (s: SkillObject) => JSON.stringify([s.grantedSkills.map(({ description }) => description), partTypes(s).map((types) => [...types].sort())]);
  return parts(a) === parts(b);
};

/** The one need that all normal versions of a record state, when they have the same descriptions and types. A normal record without a need is in its own group, so it gets none. */
function normalNeed(s: SkillObject, skills: readonly SkillObject[], data: NeedsData): string | undefined {
  const needs = skills.filter((other) => !other.isUnique && other.displayName === s.displayName && sameParts(s, other)).map((other) => statedNeedText(other.id, data));
  const [first] = needs;
  return first !== undefined && first.needs.every(({ kind }) => kind !== "not-weapon") && needs.every((need) => need?.text === first.text) ? first.text : undefined;
}

/**
 * Skill ID to its text. The first group that applies gives it: a stated shield need, the weapon that grants the skill,
 * the need of the normal version, and then the reviewed quote. A stated need that is not a shield stops the later groups.
 * Two stated needs with a different meaning always show.
 */
export function weaponTexts(
  { skills }: Pick<ObjectSet, "skills">,
  data: NeedsData,
  uncutGemSources: ReadonlyMap<string, string>,
  quotes: readonly WeaponQuote[],
): ReadonlyMap<string, string> {
  const quoteOf = new Map(quotes.map(({ skillId, quote }) => [skillId, quote]));
  const textOf = (s: SkillObject): string | undefined => {
    const stated = statedNeedText(s.id, data);
    if (stated !== undefined) return stated.needs.length > 1 || stated.needs[0]!.kind === "shield" ? `Requires: ${stated.text}` : undefined;
    if (hasWeaponList(s, data.lists)) return undefined;
    if (data.grants.has(s.id)) return `Comes from: ${sourceNames(skillSourceWays(s, data, uncutGemSources))}`;
    const normal = normalNeed(s, skills, data);
    if (normal !== undefined) return `The normal version requires: ${normal}. Not confirmed for this version.`;
    const quote = quoteOf.get(s.id);
    return quote === undefined ? undefined : `The skill text says: "${quote}"`;
  };
  return new Map(skills.flatMap((s) => {
    const text = textOf(s);
    return text === undefined ? [] : [[s.id, text] as const];
  }));
}
