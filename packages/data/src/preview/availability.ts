import type { ObjectSet, SkillObject } from "../objects/schemas.js";
import {
  isSupportPart, poe2dbRequirementOf, requirementOf, weaponIdOfPobName,
  type ItemGrants, type Poe2dbRequirements, type WeaponLists, type WeaponRequirements,
} from "../rank/weapons.js";

interface AvailabilityEvidence {
  weaponRequirements: WeaponRequirements;
  weaponLists: WeaponLists;
  itemGrants: ItemGrants;
  poe2dbRequirements: Poe2dbRequirements;
  grantOnly: ReadonlySet<string>;
}

/** Keep skills visible when the source permits another weapon or leaves its options open. */
export function unavailableSkillIds(objects: Pick<ObjectSet, "skills" | "weaponTypes">, evidence: AvailabilityEvidence): Set<string> {
  const weaponIds = new Set(objects.weaponTypes.map((weapon) => weapon.id));
  const unavailable = new Set(objects.weaponTypes.filter((weapon) => weapon.inGame.state === "not-in-game").map((weapon) => weapon.id));
  const allUnavailable = (ids: readonly (string | null)[]) => ids.length > 0 && ids.every((id) => id !== null && unavailable.has(id));

  const cannotUse = (skill: SkillObject): boolean => {
    const grantedBy = [...(evidence.itemGrants.get(skill.id) ?? [])];
    if (grantedBy.length > 0 && !allUnavailable(grantedBy)) return false;
    if (evidence.grantOnly.has(skill.id)) return allUnavailable(grantedBy);

    const pobRequirement = evidence.weaponRequirements.get(skill.id);
    const communityRequirement = evidence.poe2dbRequirements.get(skill.id);
    const requirements = [
      ...(pobRequirement === undefined ? [] : [requirementOf(pobRequirement)]),
      ...(communityRequirement === undefined ? [] : [poe2dbRequirementOf(communityRequirement)]),
    ];
    if (requirements.some((rule) => rule.kind !== "weapons" || !allUnavailable(rule.ids))) return false;

    const parts = skill.grantsSkills.filter((id) => !isSupportPart(id));
    const lists = parts.map((id) => evidence.weaponLists.get(id)?.map((name) => weaponIdOfPobName(name, weaponIds)));
    const listed = lists.filter((list) => list !== undefined);
    if (listed.some((list) => !allUnavailable(list))) return false;
    return requirements.length > 0 || (listed.length > 0 && listed.length === parts.length);
  };

  return new Set(objects.skills.filter(cannotUse).map((skill) => skill.id));
}
