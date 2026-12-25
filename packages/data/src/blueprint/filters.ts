// The skill filters. The blueprint and the ranking both use them, so a state and the skill list agree.
// Order in the ranking: the locked main skill leaves the pool, then exclusions, then hard requirements, then the weapon filter.

import type { BuildTags } from "../build-tags/facts.js";
import { weaponClassTable } from "../intent/weapon-check.js";
import type { SkillAilments } from "../mechanics/ailments.js";
import type { ObjectSet, SkillObject } from "../objects/schemas.js";
import type { SkillEffects } from "../objects/skill-effects.js";
import type { NegatedMentions } from "../rank/mentions.js";
import type { TagDecisions } from "../rank/tag-decisions.js";
import { PAIR_LABELS, type EquipmentPairCheck } from "../rank/weapon-pairs.js";
import { loadoutWeaponAnswer, requirementOf, weaponAnswer, type InherentOffHandGrants, type ItemGrants, type Poe2dbRequirements, type WeaponAnswer, type WeaponData, type WeaponLists, type WeaponRequirements } from "../rank/weapons.js";
import { byText, hasAnswers, isDeveloper, makeMatcher, type Target } from "./rules.js";

/** The game data that the filters read. It holds no player input. */
export interface GameData {
  negated: NegatedMentions;
  tagDecisions?: TagDecisions;
  /** A modifier preference needs these links (rules.ts, requireSkillEffects). */
  skillEffects?: SkillEffects | undefined;
  /** A preference for one of the six ailments needs these (rules.ts, requireSkillAilments). */
  skillAilments?: SkillAilments | undefined;
  /** A build tag needs these (rules.ts, requireBuildTags). */
  buildTags?: BuildTags | undefined;
  weaponRequirements?: WeaponRequirements;
  weaponLists?: WeaponLists;
  itemGrants?: ItemGrants;
  poe2dbRequirements?: Poe2dbRequirements;
  grantOnly?: ReadonlySet<string>;
  inherentOffHandGrants?: InherentOffHandGrants;
}

export function makeFilters(objects: ObjectSet, data: GameData) {
  const matcher = makeMatcher(data);
  const { hasTag, decision, isMechanic, textOnly, textEvidence } = matcher;
  const weaponData: WeaponData = {
    requirements: data.weaponRequirements ?? new Map(),
    lists: data.weaponLists ?? new Map(),
    grants: data.itemGrants ?? new Map(),
    weaponTypeIds: new Set(objects.weaponTypes.map((w) => w.id)),
    poe2db: data.poe2dbRequirements ?? new Map(),
    classes: weaponClassTable(objects).byId,
    grantOnly: data.grantOnly ?? new Set(),
    ...(data.inherentOffHandGrants === undefined ? {} : { inherentOffHandGrants: data.inherentOffHandGrants }),
  };
  /** The skills that a list can show. */
  const listed = objects.skills.filter((s) => !isDeveloper(s));

  const lockedSkill = (main: { mode: string; resolvedId: string | null }): SkillObject | undefined =>
    main.mode === "must_use" && main.resolvedId !== null ? objects.skills.find((s) => s.id === main.resolvedId) : undefined;

  /** The weapon type that the filter uses. null when the filter is off. */
  const requiredWeapon = (weapon: { mode: string; resolvedId: string | null }): string | null => (weapon.mode === "must_use" ? weapon.resolvedId : null);
  const mayUseHollowPalm = (s: SkillObject, weaponId: string | null, offHandId: string | null): boolean => {
    if (weaponId !== "Unarmed" || offHandId !== null) return false;
    const text = weaponData.requirements.get(s.id);
    const requirement = text === undefined ? undefined : requirementOf(text);
    // Hollow Palm (D-038) requires both hands empty. This filter cannot establish passive allocation.
    return requirement?.kind === "weapons" && requirement.equipment === undefined
      && requirement.ids.includes("Warstaff") && !requirement.ids.includes("Unarmed");
  };
  const answerOf = (s: SkillObject, weaponId: string | null, offHandId: string | null, pair: EquipmentPairCheck | null): WeaponAnswer | null => {
    if (weaponId === null) return null;
    if (offHandId === null || pair === null) {
      const answer = weaponAnswer(s, weaponId, weaponData);
      if (answer.state === "not-usable" && mayUseHollowPalm(s, weaponId, offHandId)) return { state: "unknown", source: null };
      return answer;
    }
    return loadoutWeaponAnswer(s, weaponId, offHandId, pair, weaponData);
  };
  const lockedAnswerOf: typeof answerOf = (s, weaponId, offHandId, pair) => {
    const answer = answerOf(s, weaponId, offHandId, pair);
    if (answer?.state === "not-usable" && (pair?.state === "warning" || answer.source === "skill-type"
      || answer.source === "crafting-type" || answer.source === "spell-inferred" || answer.source === "poe2db"
      || answer.pair?.rule.source === PAIR_LABELS.community)) {
      return { state: "unknown", source: answer.source };
    }
    return answer;
  };
  const weaponKeeps = (answer: WeaponAnswer | null): boolean => answer?.state !== "not-usable";

  /** The quality text is the only text that names the keyword. It never removes a skill. */
  const qualityOnly = (s: SkillObject, t: Target): boolean => s.keywords.some((k) => k.id === t.keywordId && k.found.every((p) => p === "tag" || p === "quality-text"));
  /** The exclusion removes the skill. */
  const excluded = (s: SkillObject, t: Target): boolean => (byText(t) ? textEvidence(s, t) && !qualityOnly(s, t) : isMechanic(s, t));
  /** The skill stays for this exclusion, but the list warns. */
  const warned = (s: SkillObject, t: Target): boolean => {
    if (byText(t)) return textEvidence(s, t) && qualityOnly(s, t);
    const d = decision(s, t);
    // A tag decision "unsure" has its own note in the ranking.
    return d === null ? textOnly(s, t) : d === "uses" || (d === "unsure" && t.buildTagId !== undefined);
  };
  /** The skill passes the hard requirement. A requirement with no tag and no build tag does not apply. */
  const meets = (s: SkillObject, t: Target): boolean => !hasAnswers(t) || isMechanic(s, t);

  return { ...matcher, hasTag, weaponData, listed, lockedSkill, requiredWeapon, answerOf, lockedAnswerOf, mayUseHollowPalm, weaponKeeps, excluded, warned, meets };
}
