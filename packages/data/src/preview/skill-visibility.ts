import type { SkillObject } from "../objects/schemas.js";
import { isDeveloper } from "../blueprint/rules.js";
import { isSupportPart } from "../rank/weapons.js";

/** Conservative display grouping: retain both source records in the snapshot. */
export function hiddenSkillVariants(skills: readonly SkillObject[], uniqueSources: ReadonlySet<string>): Set<string> {
  const byId = new Map(skills.map((skill) => [skill.id, skill]));
  const hidden = new Set<string>();
  for (const skill of skills) {
    if (!skill.isUnique || !uniqueSources.has(skill.id) || !skill.id.includes("/UniqueSkillGem")) continue;
    const normal = byId.get(skill.id.replace("/UniqueSkillGem", "/SkillGem"));
    if (!normal || normal.isUnique || normal.craftingLevel <= 0 || normal.displayName !== skill.displayName) continue;
    const a = normal.grantedSkills.filter((part) => !part.isSupport);
    const b = skill.grantedSkills.filter((part) => !part.isSupport);
    if (a.length !== 1 || b.length !== 1 || !a[0]?.found || !b[0]?.found) continue;
    if (!a[0].description || a[0].description !== b[0].description) continue;
    if (JSON.stringify([...(a[0].activeSkillTypes ?? [])].sort()) !== JSON.stringify([...(b[0].activeSkillTypes ?? [])].sort())) continue;
    hidden.add(skill.id);
  }
  return hidden;
}

/** The source uses these suffixes for basic weapon attacks. Unknown default entries stay visible. */
export function isBasicWeaponAttack(skill: SkillObject): boolean {
  return /\/SkillGemPlayerDefault(?:1HAxe|2HAxe|AxeAxe|Claw|ClawClaw|1HMace|2HMace|MaceMace|1HSword|2HSword|SwordShield|SwordSword|Dagger|DaggerDagger)$/.test(skill.id);
}

/** Each part that the player uses has no description and no types, so the record says nothing about a skill (D-105). */
export function isEmptyRecord(skill: SkillObject): boolean {
  const parts = skill.grantedSkills.filter(({ id }) => !isSupportPart(id));
  return parts.length > 0 && parts.every(({ description, activeSkillTypes }) => !description && !activeSkillTypes?.length);
}

/** The records that a unique item grants. */
export const uniqueSourceIds = (itemSources: ReadonlyMap<string, { uniqueModifier: boolean }>): Set<string> =>
  new Set([...itemSources].filter(([, source]) => source.uniqueModifier).map(([id]) => id));

export interface OfferedSkills {
  /** The records that a main skill name can mean: the main skill menu. It leaves out the hidden variants. */
  mainSkillIds: ReadonlySet<string>;
  /** Why no menu offers a record. null when the additional-skill menu offers it. */
  refusal: (skill: SkillObject) => string | null;
}

/** The records that the two skill menus offer. The menus, the page and the command-line tools use this rule. */
export function offeredSkills(
  skills: readonly SkillObject[],
  { unavailableSkillIds, hiddenSkillVariants: hidden }: { unavailableSkillIds: ReadonlySet<string>; hiddenSkillVariants: ReadonlySet<string> },
): OfferedSkills {
  const refusal = (skill: SkillObject): string | null => {
    if (unavailableSkillIds.has(skill.id)) return `${skill.displayName} is not available in the game. Choose a different skill.`;
    if (isBasicWeaponAttack(skill)) return `${skill.displayName} is a basic weapon attack. Choose a skill from the list.`;
    if (isDeveloper(skill)) return `${skill.displayName} is a test skill of the developers. Choose a different skill.`;
    if (isEmptyRecord(skill)) return `${skill.displayName} has no description and no types in the game data. Choose a different skill.`;
    return null;
  };
  return { mainSkillIds: new Set(skills.filter((skill) => !hidden.has(skill.id) && refusal(skill) === null).map((skill) => skill.id)), refusal };
}
