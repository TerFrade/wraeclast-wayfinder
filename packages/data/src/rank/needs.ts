// What a skill needs, for display only. It changes no filter and no score.

import type { ObjectSet, SkillObject } from "../objects/schemas.js";
import { weaponName } from "./weapon-pairs.js";
import { hasWeaponList, isSupportPart, partTypes, statedNeeds, WEAPON_SOURCE_LABEL, weaponAnswer, type ItemGrants, type Requirement, type WeaponData, type WeaponLists } from "./weapons.js";

/** Skill ID to the names of the ascendancies whose passive nodes grant the skill, sorted. */
export type AscendancyLinks = ReadonlyMap<string, readonly string[]>;

export const isAscendancyGem = (id: string): boolean => /\/SkillGemAscendancy/.test(id);

/** The item sources of a skill that are not a weapon base item. */
export interface ItemSource {
  /** Item classes of the base items that are not a weapon and grant the skill (skills_granted), sorted. */
  itemClasses: readonly string[];
  /** Names of the released non-weapon base items that grant the skill. */
  itemNames?: readonly string[];
  /** A unique modifier grants the skill (mods.json grants_skill_gems). */
  uniqueModifier: boolean;
  /** A modifier that is not unique grants the skill, and one of its spawn weights is above 0. */
  otherModifier: boolean;
  /** A modifier that is not unique grants the skill, and no spawn weight is above 0. The data names no item that can have it. */
  unspawnedModifier: boolean;
}

/** Gem ID to its item sources. */
export type ItemSources = ReadonlyMap<string, ItemSource>;

/**
 * The skills whose only way is a weapon base item grant: no skill gem, no ascendancy, no unique, no item that is not a
 * weapon and no modifier.
 */
export function grantOnlySkills(objects: Pick<ObjectSet, "skills">, grants: ItemGrants, sources: ItemSources, links: AscendancyLinks): ReadonlySet<string> {
  const only = (s: SkillObject): boolean => grants.has(s.id) && !sources.has(s.id) && !links.has(s.id) && !isAscendancyGem(s.id) && !s.isUnique && (s.craftingLevel ?? 0) <= 0;
  return new Set(objects.skills.filter(only).map((s) => s.id));
}

export { weaponName };

/** "One Hand Mace" and "Two Hand Mace" together show as "Mace". */
function weaponList(ids: readonly string[]): string {
  const out = ids.map((id) => {
    const base = id.replace(/^(One|Two) Hand /, "");
    return base !== id && ids.includes(`One Hand ${base}`) && ids.includes(`Two Hand ${base}`) ? base : weaponName(id);
  });
  return [...new Set(out)].sort().join(", ");
}

export interface NeedsData extends WeaponData {
  links: AscendancyLinks;
  sources: ItemSources;
}

/** The weapon need that PoB, poe2db or both state in words. */
export interface StatedNeedText {
  /** Two needs only when the two texts have a different meaning. */
  needs: readonly Requirement[];
  text: string;
}

const sameNeed = (a: Requirement, b: Requirement): boolean => {
  const key = (need: Requirement): string => JSON.stringify(need.kind === "weapons" ? { ...need, ids: [...need.ids].sort() } : need);
  return key(a) === key(b);
};

/**
 * The one place that makes the text of a stated need. A poe2db text always shows its label. When PoB and poe2db have a
 * different meaning, the text shows both with their sources. When they have the same meaning, it shows only the PoB text.
 */
export function statedNeedText(skillId: string, data: Pick<WeaponData, "requirements" | "poe2db">): StatedNeedText | undefined {
  const { pob, community } = statedNeeds(skillId, data);
  const poe2dbText = community === undefined ? "" : `${community.text} (${WEAPON_SOURCE_LABEL.poe2db})`;
  if (pob === undefined) return community === undefined ? undefined : { needs: [community.need], text: poe2dbText };
  if (community === undefined || sameNeed(pob.need, community.need)) return { needs: [pob.need], text: pob.text };
  return { needs: [pob.need, community.need], text: `${pob.text} (Path of Building); ${poe2dbText}` };
}

/** Hand use that an active skill type states. */
const HAND_TYPES: readonly (readonly [string, string])[] = [
  ["RequiresBothHands", "two hands"],
  ["DualWieldOnly", "dual wield only"],
];
export const UNSTATED_WEAPON_NEED = "weapon: not stated";

function hasSpecificHandRequirement(skill: SkillObject): boolean {
  const types = partTypes(skill).flat();
  return types.includes("ShieldSkill") || HAND_TYPES.some(([type]) => types.includes(type));
}

/**
 * The page does not show "weapon: not stated" for a skill with a recorded source, when no evidence is about its weapon
 * and its types name no hand use. needs comes from skillNeeds, and weaponSource from the answer for the weapon of the build.
 */
export function hidesUnstatedWeaponNeed(
  skill: SkillObject,
  needs: readonly string[],
  weaponSource: string | null,
  { grants, links, sources }: Pick<NeedsData, "grants" | "links" | "sources">,
): boolean {
  const item = sources.get(skill.id);
  const hasRecordedSource = skill.craftingLevel > 0 || grants.has(skill.id) || links.has(skill.id)
    || (item !== undefined && (item.itemClasses.length > 0 || item.uniqueModifier || item.otherModifier));
  return hasRecordedSource && weaponSource === null && !hasSpecificHandRequirement(skill) && needs.includes(UNSTATED_WEAPON_NEED);
}

/** Finds the name of a weapon type, Buckler or Targe in a text, in singular and plural, also inside a link mark such as "[Trap|Traps]". */
function weaponWords(weaponTypes: ObjectSet["weaponTypes"]): RegExp {
  const names = weaponTypes.flatMap(({ id, name }) => [weaponName(id), ...(name === null ? [] : [name])]).map((name) => name.replace(/^(One|Two) Hand /, ""));
  return new RegExp(`\\b(${[...new Set([...names, "Buckler", "Bucklers", "Targe", "Targes"])].join("|")})\\b`, "i");
}

/**
 * The records with the text "No weapon requirement listed" (D-104, D-105). PoB and the poe2db page both list no weapon, and
 * nothing in the data points to one. It is for display only: the weapon answer stays "unknown", because silence in two
 * sources is not proof. reviewedNames holds the names whose poe2db page was read and has no weapon line. poe2db has one
 * page for each name, so records with the same name get the text only when all of them pass the other conditions.
 */
export function noWeaponRequirementIds(objects: Pick<ObjectSet, "skills" | "weaponTypes">, data: WeaponData, reviewedNames: readonly string[]): ReadonlySet<string> {
  const words = weaponWords(objects.weaponTypes);
  const applies = (s: SkillObject): boolean => {
    // Only the main part counts for Attack: a later part can be a triggered attack, for example the explosion of Infernal Cry.
    // NonWeaponAttack: the attack does not use the damage of the weapon.
    const [main = []] = partTypes(s);
    return !data.requirements.has(s.id) && !hasWeaponList(s, data.lists)
      && !data.grants.has(s.id)
      && main.length > 0 && (!main.includes("Attack") || main.includes("NonWeaponAttack"))
      && !hasSpecificHandRequirement(s)
      && !s.grantedSkills.some(({ description }) => words.test(description ?? ""))
      // Without an unknown answer, another rule already answers for each weapon, and no text is necessary.
      && [...data.weaponTypeIds].some((id) => weaponAnswer(s, id, data).state === "unknown");
  };
  const named = reviewedNames.map((name) => objects.skills.filter((s) => s.displayName === name));
  return new Set(named.filter((records) => records.every(applies)).flat().map(({ id }) => id));
}

/** The PoB weapon names of the parts that the player uses. */
const listNames = (s: SkillObject, lists: WeaponLists): string[] => s.grantsSkills.filter((id) => !isSupportPart(id)).flatMap((id) => lists.get(id) ?? []);

/** A list that only a secondary part has shows the name of that part. The first granted skill that is not a support part is the main part. */
function forPart(s: SkillObject, lists: WeaponLists): string {
  const [main, ...others] = s.grantsSkills.filter((id) => !isSupportPart(id));
  if (main === undefined || lists.has(main)) return "";
  const names = others.filter((id) => lists.has(id)).map((id) => s.grantedSkills.find((g) => g.id === id)?.displayName ?? id);
  return ` (for part: ${[...new Set(names)].join(", ")})`;
}

/**
 * The weapon part. A statement of the sources shows as a requirement. An inferred answer never does.
 * A poe2db text and an owner statement always show their label.
 * null when only a base item names a weapon. Then the source phrase shows it.
 */
function weaponNeed(s: SkillObject, data: NeedsData): string | null {
  const { requirements, lists, weaponTypeIds } = data;
  const stated = statedNeedText(s.id, data)?.text ?? null;
  if (stated !== null && requirements.has(s.id)) return stated;
  const answers = [...weaponTypeIds].sort().map((id) => ({ id, ...weaponAnswer(s, id, data) }));
  if (hasWeaponList(s, lists)) {
    const usable = answers.filter((a) => a.state === "usable" && a.source === "pob").map((a) => a.id);
    const more = answers.some((a) => a.state === "unknown") ? " (other weapons unknown)" : "";
    const names = usable.length > 0 ? weaponList(usable) : [...new Set(listNames(s, lists))].sort().join(", ");
    // poe2db answers only for the weapons that the list does not decide.
    const also = answers.some((a) => a.source === "poe2db") ? `; ${stated}` : "";
    return `${names}${forPart(s, lists)}${more}${also}`;
  }
  if (stated !== null) return stated;
  if (answers.some((a) => a.source === "owner-statement")) return `any weapon (${WEAPON_SOURCE_LABEL["owner-statement"]})`;
  const inferred = answers.filter((a) => a.state === "usable" && a.source !== "base-item" && a.source !== "weapon-pair").map((a) => a.id);
  if (inferred.length === 0) return data.grants.has(s.id) ? null : UNSTATED_WEAPON_NEED;
  return `${UNSTATED_WEAPON_NEED} (inferred: ${inferred.length === answers.length ? "any weapon" : weaponList(inferred)})`;
}

/** The parts of the "needs:" text of one skill. The weapon part comes first. */
export function isTriggeredSkill(s: SkillObject): boolean {
  // Only the first granted skill that is not a support part describes the skill the player uses.
  const main = s.grantsSkills.find((id) => !isSupportPart(id));
  return s.grantedSkills.find((g) => g.id === main)?.activeSkillTypes?.some((t) => t === "Triggered" || t === "InbuiltTrigger") ?? false;
}

/** The skill stays active, and a later part of it starts by itself, for example Serpent Bearer. */
export function hasTriggeredPart(s: SkillObject): boolean {
  const [first = [], ...later] = partTypes(s);
  return first.includes("Persistent") && later.some((types) => types.some((t) => t === "Triggered" || t === "InbuiltTrigger"));
}

export function skillSourceWays(s: SkillObject, data: Pick<NeedsData, "grants" | "links" | "sources">, uncutGemSources?: ReadonlyMap<string, string>): string[] {
  const { grants, links } = data;
  const items = grants.get(s.id);
  const names = links.get(s.id);
  const from = items === undefined ? [] : [...items].map(weaponName).sort();
  const item = data.sources.get(s.id);
  const ways: string[] = [];
  if (uncutGemSources !== undefined) {
    ways.push(...from.map((name) => `Weapon skill (${name})`));
    if (names !== undefined) ways.push(...names.map((name) => `Granted by ${name}`));
    else if (isAscendancyGem(s.id)) ways.push("Ascendancy skill");
  } else if (names !== undefined && from.length > 0) ways.push(`granted by ${[...names, ...from].join(" or ")}`);
  else {
    if (from.length > 0) ways.push(`weapon skill (${from.join(" or ")})`);
    const who = names === undefined ? "" : ` (${names.join(", ")})`;
    if (isAscendancyGem(s.id)) ways.push(`ascendancy skill${who}`);
    else if (names !== undefined) ways.push(`granted by ascendancy${who}`);
  }
  if (item !== undefined && item.itemClasses.length > 0) {
    if (uncutGemSources === undefined) ways.push(`granted by item (${item.itemClasses.join(" or ")})`);
    else ways.push(...(item.itemNames?.length ? item.itemNames : item.itemClasses.map((name) => `Granted by ${name.toLowerCase()}`)));
  }
  if (s.isUnique || item?.uniqueModifier) ways.push("unique item skill");
  if (item?.otherModifier) ways.push("granted by item modifier");
  // One modifier with a weight is enough. Then the other modifiers add nothing.
  else if (item?.unspawnedModifier) ways.push("modifier with no spawn weight");
  if ((ways.length > 0 || uncutGemSources !== undefined) && s.craftingLevel > 0) {
    ways.unshift(uncutGemSources?.get(s.id) ?? (uncutGemSources === undefined ? "skill gem" : "Skill gem"));
  }
  return ways;
}

/** The CLI joins acquisition alternatives into one phrase. */
export function skillNeeds(s: SkillObject, data: NeedsData): string[] {
  const weapon = weaponNeed(s, data);
  const types = partTypes(s).flat();
  const parts: string[] = [...(weapon === null ? [] : [weapon]), ...HAND_TYPES.filter(([type]) => types.includes(type)).map(([, label]) => label)];
  const ways = skillSourceWays(s, data);
  if (ways.length > 0) parts.push(ways.join(" or "));
  if (isTriggeredSkill(s)) parts.push("triggered");
  if (s.tags.includes("meta")) parts.push("meta gem");
  return parts;
}
