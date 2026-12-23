// The data of the information box for a skill and for a mechanic. It holds only data of the loaded snapshot.

import type { makeFilters } from "../../data/src/blueprint/filters.js";
import { withoutLinkMarks, type PreviewData } from "../../data/src/preview/browser.js";
import { hidesUnstatedWeaponNeed, isTriggeredSkill, skillNeeds, skillSourceWays, UNSTATED_WEAPON_NEED } from "../../data/src/rank/needs.js";
import { effectText, type Ranking, type RankMatch } from "../../data/src/rank/rank.js";
import { additionalSkillDescriptions, isTextMatch } from "./additional-skills.js";
import { withoutMechanicText } from "./feedback.js";
import { checkMechanics, evidenceLabel, reviewedReason, TRIGGERED_NOTE } from "./suggestions.js";

type Filters = ReturnType<typeof makeFilters>;
type Skill = PreviewData["objects"]["skills"][number];

export const NO_DESCRIPTION = "No description is available in this snapshot.";
export const NO_DEFINITION = "No definition is available in this snapshot.";
const UNCONFIRMED = "The preview cannot confirm the conditions for this match.";
const MAX_TERMS = 3;

export interface GameTerm {
  term: string;
  definition: string;
}

const definitionOf = (keywordId: string | null, data: PreviewData): GameTerm | undefined => {
  const keyword = keywordId === null ? undefined : data.objects.keywords.find(({ id }) => id === keywordId);
  const definition = withoutLinkMarks(keyword?.definition ?? "").trim();
  return keyword === undefined || definition === ""
    ? undefined
    : { term: keyword.term.trim() || keyword.id, definition };
};

/** The first three different keywords that the description links to and that have a definition, in the order of the text. */
function gameTerms({ grantedSkills }: Skill, data: PreviewData): GameTerm[] {
  const text = grantedSkills.map(({ description }) => description ?? "").join("\n");
  const keys = [...text.matchAll(/\[([^\]|]+)(?:\|[^\]]*)?\]/g)].map((mark) => mark[1]!);
  const terms: GameTerm[] = [];
  for (const key of new Set(keys)) {
    const term = definitionOf(key, data);
    if (term !== undefined) terms.push(term);
    if (terms.length === MAX_TERMS) break;
  }
  return terms;
}

export interface InfoMatch {
  preference: string;
  points: number;
  /** How the preference matches, in words. */
  how: string;
  /** The reason of a text match. null for the other matches. */
  reason: string | null;
  /** The game texts of an effect match, with their line breaks. */
  lines: string[];
}

export interface SkillInfo {
  id: string;
  /** The label that names one record, with its source when the name alone does not. */
  label: string;
  /** Where the skill comes from. Never empty. */
  sources: string[];
  /** The gem level of the data (craftingLevel). null when the data has none. Its meaning in the game is not checked. */
  gemLevel: number | null;
  /** Empty when the snapshot has no description (NO_DESCRIPTION). */
  descriptions: string[];
  /** The weapon need and the other needs that the data states. */
  needs: string[];
  /** The data does not state a weapon need, and the page says so. */
  weaponNotStated: boolean;
  /** The names of the mechanics. fromText: a reviewed decision on the skill text gives the mechanic, not a tag. */
  mechanics: { name: string; fromText: boolean }[];
  matches: InfoMatch[];
  /** The preferences that can score and that the skill does not match. */
  misses: string[];
  terms: GameTerm[];
  /** The note of a triggered skill. */
  note: string | null;
}

/** The information on one skill, also on the main skill and on a skill that the list leaves out. null for an unknown record. */
export function skillInfo(
  skillId: string,
  {
    data,
    filters,
    labels,
    scores,
    ranking,
    weaponSource = null,
  }: {
    data: PreviewData;
    filters: Filters;
    labels: ReadonlyMap<string, string>;
    /** From scoreAdditionalSkills. The main skill has no score in the ranking, but it has matches here. */
    scores: ReadonlyMap<string, { matches: readonly RankMatch[] }>;
    ranking: Pick<Ranking, "preferences" | "snapshot">;
    /** The evidence for the weapon of the build. null when there is none. */
    weaponSource?: string | null;
  },
): SkillInfo | null {
  const skill = data.objects.skills.find(({ id }) => id === skillId);
  if (skill === undefined) return null;
  const { itemGrants: grants, ascendancyLinks: links, itemSources } = data.rules;
  const sourceData = { grants, links, sources: itemSources };
  const sources = [...new Set(skillSourceWays(skill, sourceData, data.uncutGemSources))];
  // The box shows the sources, the note and an unknown weapon need in their own places.
  const elsewhere = [skillSourceWays(skill, sourceData).join(" or "), "triggered"];
  const allNeeds = skillNeeds(skill, { ...filters.weaponData, links, sources: itemSources });
  const isUnstated = (need: string) => need.startsWith(UNSTATED_WEAPON_NEED);
  const mechanics = new Map<string, boolean>();
  for (const { id, class: tagClass, display, keywordId } of data.objects.tags) {
    if (tagClass !== "mechanic" || display === null) continue;
    const target = { keywordId, tagIds: [id], reason: null };
    if (filters.isMechanic(skill, target)) mechanics.set(display, !filters.hasTag(skill, target));
  }
  const matches = scores.get(skillId)?.matches ?? [];
  return {
    id: skillId,
    label: labels.get(skillId) ?? skill.displayName,
    sources: sources.length > 0 ? sources : ["Source unknown"],
    gemLevel: skill.craftingLevel > 0 ? skill.craftingLevel : null,
    descriptions: additionalSkillDescriptions(skill),
    needs: allNeeds.filter((need) => !elsewhere.includes(need) && !isUnstated(need)),
    weaponNotStated:
      allNeeds.some(isUnstated) && !hidesUnstatedWeaponNeed(skill, allNeeds, weaponSource, sourceData),
    mechanics: [...mechanics].map(([name, fromText]) => ({ name, fromText })),
    matches: matches.map((match) => ({
      preference: match.preference,
      points: match.points,
      how: evidenceLabel(match.evidence),
      reason: reviewedReason(match, skillId, ranking) ?? (isTextMatch(match) ? UNCONFIRMED : null),
      lines: (match.lines ?? []).map(effectText),
    })),
    misses: ranking.preferences
      .filter(({ used, requestedName }) => used && !matches.some(({ preference }) => preference === requestedName))
      .map(({ requestedName }) => requestedName),
    terms: gameTerms(skill, data),
    note: isTriggeredSkill(skill) ? TRIGGERED_NOTE : null,
  };
}

/** How the main skill relates to a mechanic. "unsure": the data does not show it for certain. */
export type MainSkillState = "has" | "from-text" | "uses" | "unsure" | "none";

export interface MechanicInfo {
  name: string;
  /** null when the snapshot has no definition (NO_DEFINITION). An effect has none. */
  definition: string | null;
  /** The skills in the menus that match by the rule of the ranking. null when the ranking cannot check the name. */
  skills: number | null;
  countText: string;
  /** null when there is no main skill, or when the ranking cannot check the name. */
  mainSkill: { state: MainSkillState; text: string } | null;
}

function mainSkillText(skill: string, mechanic: string, state: MainSkillState, isEffect: boolean): string {
  if (isEffect)
    return state === "has"
      ? `${skill} gives or changes ${mechanic}.`
      : `The tool did not find that ${skill} gives or increases ${mechanic}.`;
  if (state === "has") return `${skill} has ${mechanic}.`;
  if (state === "from-text") return `${skill} has ${mechanic}, from its text.`;
  return withoutMechanicText(skill, mechanic, state);
}

/** The information on one mechanic. mainSkillId is null when the build has no main skill. */
export function mechanicInfo(
  name: string,
  mainSkillId: string | null,
  { data, filters, labels }: { data: PreviewData; filters: Filters; labels: ReadonlyMap<string, string> },
): MechanicInfo {
  const { evidence, isModifier, skills, target } = checkMechanics([name], data)[0]!;
  const checked = isModifier || target.keywordId !== null;
  // A mechanic with a tag has the definition of the keyword that the tag links to. A similar name is not a link.
  const tagged = data.objects.tags.filter(({ id }) => target.tagIds.includes(id)).map(({ keywordId }) => keywordId);
  const keywordIds = target.tagIds.length > 0 ? tagged : [target.keywordId];
  const definition = keywordIds.flatMap((id) => definitionOf(id, data) ?? [])[0]?.definition ?? null;

  const skill = data.objects.skills.find(({ id }) => id === mainSkillId);
  const stateOf = (main: Skill): MainSkillState => {
    const match = filters.matchOf(main, evidence, target);
    if (match === "tag" || match === "effect") return "has";
    if (match === "text" || match === "added") return "from-text";
    if (match === "uses") return "uses";
    const decision = filters.decision(main, target);
    // A mention in the text with no reviewed decision proves nothing.
    return decision === "unsure" || (decision === null && filters.textEvidence(main, target)) ? "unsure" : "none";
  };
  const state = skill === undefined || !checked ? null : stateOf(skill);
  return {
    name,
    definition,
    skills: checked ? skills : null,
    countText: !checked
      ? "The preview cannot check which skills have this mechanic."
      : isModifier
        ? `${skills} ${skills === 1 ? "skill gives or changes" : "skills give or change"} it.`
        : `${skills} ${skills === 1 ? "skill has" : "skills have"} it.`,
    mainSkill:
      state === null
        ? null
        : { state, text: mainSkillText(labels.get(skill!.id) ?? skill!.displayName, name, state, isModifier) },
  };
}
