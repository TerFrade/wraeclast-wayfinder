import type { SkillObject } from "../objects/schemas.js";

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
