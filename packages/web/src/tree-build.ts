// Makes the build of the passive tree from the choices of the player. It gives no answer: match.ts has the rules, and the page loads them with step 3.
import type { MappedIntent } from "../../data/src/intent/map.js";
import { exclusiveSources } from "../../data/src/preview/character.js";
import type { PreviewData } from "../../data/src/preview/browser.js";
import type { TreeBuild } from "../../data/src/tree/match.js";
import type { RuleGroup, SkillOption } from "./additional-skills.js";
import type { BuildChoices } from "./form.js";

interface TreeBuildInput extends Pick<BuildChoices, "mainDefence" | "secondDefence" | "preferences" | "ascendancy"> {
  mapped: MappedIntent;
  weaponId: string | null;
  offHandId: string | null;
  /** The skills outside the build, in the order of orderAdditionalSkills. */
  options: readonly SkillOption[];
  groups: ReadonlyMap<string, Pick<RuleGroup, "group">> | undefined;
  scores: ReadonlyMap<string, { matches: readonly { preference: string; points: number }[] }>;
  data: PreviewData;
}

/**
 * The build for the one weapon set of the page. The "Must use" skills are a part of it.
 * An "Interested in" skill is optional, so it is only a way. It is before the other skills, because the player named it.
 * A way is never a skill with a "Never use" mechanic, or a skill that only a different ascendancy gives (decision 21).
 */
export function treeBuildOf({ mapped, weaponId, offHandId, mainDefence, secondDefence, preferences, options, groups, scores, data, ascendancy }: TreeBuildInput): TreeBuild {
  const idsOf = (skills: readonly { resolvedId: string | null }[]): string[] => skills.flatMap(({ resolvedId }) => (resolvedId === null ? [] : [resolvedId]));
  const interested = idsOf(mapped.inspiration.skills);
  const candidates = [...interested, ...options.map(({ skill }) => skill.id)].filter(
    (id) => groups?.get(id)?.group !== 3 && (exclusiveSources(id, data)?.some((source) => source.ascendancy === ascendancy) ?? true),
  );
  /** The preference that gives the most points to the skill. The first one wins a tie. */
  const preferenceOf = (id: string): [string, string][] => {
    const matches = scores.get(id)?.matches ?? [];
    return matches.length === 0 ? [] : [[id, matches.reduce((a, b) => (b.points > a.points ? b : a)).preference]];
  };
  return {
    set: { main: weaponId, offHand: offHandId },
    mainSkill: mapped.hard.mainSkill.resolvedId,
    otherSkills: idsOf(mapped.hard.requiredSkills),
    mainDefence,
    secondDefence,
    preferences: preferences.map(({ mechanic }) => mechanic),
    candidates,
    skillPreferences: Object.fromEntries(candidates.flatMap(preferenceOf)),
  };
}
