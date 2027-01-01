// The data of the information box for a skill and for a mechanic. It holds only data of the loaded snapshot.

import type { makeFilters } from "../../data/src/blueprint/filters.js";
import { ailmentOf, buildMatchSource } from "../../data/src/blueprint/rules.js";
import { BUILD_TAGS } from "../../data/src/build-tags/definitions.js";
import { AILMENTS, type Ailment } from "../../data/src/mechanics/ailment-names.js";
import type { Combination, Link } from "../../data/src/mechanics/combinations.js";
import { weaponTextOf, withoutLinkMarks, type PreviewData, type WeaponText } from "../../data/src/preview/browser.js";
import { hasTriggeredPart, hidesUnstatedWeaponNeed, isTriggeredSkill, skillNeeds, skillSourceWays, UNSTATED_WEAPON_NEED } from "../../data/src/rank/needs.js";
import { effectText, type Ranking, type RankMatch } from "../../data/src/rank/rank.js";
import { additionalSkillDescriptions, isTextMatch } from "./additional-skills.js";
import { withoutMechanicText } from "./feedback.js";
import { checkMechanics, evidenceLabel, reviewedReason, TRIGGERED_NOTE } from "./suggestions.js";

type Filters = ReturnType<typeof makeFilters>;
type Skill = PreviewData["objects"]["skills"][number];

export const NO_DESCRIPTION = "No description is available in this snapshot.";
export const NO_DEFINITION = "No definition is available in this snapshot.";
const UNCONFIRMED = "The preview cannot confirm the conditions for this match.";
/** The note of a skill that is not triggered, but that has a triggered part. */
const TRIGGERED_PART_NOTE = "This skill stays active. A part of it starts by itself.";
const MAX_TERMS = 3;

const conditionTexts = (conditions: readonly string[]): string[] => conditions.map((text) => `Condition: ${text}`);

/** That a skill can cause an ailment. "By itself" is true only for a fact without a condition. */
export const causeText = (skill: string, ailment: string, conditions: readonly string[]): string =>
  conditions.length === 0
    ? `${skill} can cause ${ailment}, by itself.`
    : [`${skill} can cause ${ailment}.`, ...conditionTexts(conditions)].join(" ");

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
  /** What the data says about the weapon, with each weapon and with no weapon. The page then does not say weaponNotStated. */
  weaponText: WeaponText | null;
  /** The names of the mechanics. fromText: the skill text gives the mechanic, not a tag or a value of the game data. */
  mechanics: { name: string; fromText: boolean }[];
  /** The ailments that the skill can cause by itself, with what must also be true. */
  causes: { name: Ailment; conditions: string[] }[];
  matches: InfoMatch[];
  /** The preferences that can score and that the skill does not match. */
  misses: string[];
  terms: GameTerm[];
  /** The note of a triggered skill, or of a skill with a triggered part. */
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
  for (const { id, name } of BUILD_TAGS) {
    const fact = filters.buildTagFact(skill, { keywordId: null, tagIds: [], buildTagId: id, reason: null });
    if (fact?.answer === "yes") mechanics.set(name, buildMatchSource(fact) === "text");
  }
  const matches = scores.get(skillId)?.matches ?? [];
  const combination = data.combinationSkills?.get(skillId);
  /** The conditions of an ailment that the skill can cause, or the reviewed reason why it uses the ailment. null for each other match. */
  const ailmentReason = ({ evidence, preference }: RankMatch): string | null => {
    const keywordId = ranking.preferences.find(({ requestedName }) => requestedName === preference)?.keywordId;
    const ailment = AILMENTS.find((name) => name === keywordId);
    if (combination === undefined || ailment === undefined) return null;
    if (evidence === "causes") return conditionTexts(combination.facts.ailments[ailment].conditions).join(" ") || null;
    const uses = evidence === "uses" ? combination.uses : [];
    const found = uses.filter(({ decision, ailments }) => decision === "uses" && ailments.includes(ailment));
    return found.flatMap(({ reason, condition }) => [reason, ...conditionTexts(condition === null ? [] : [condition])]).join(" ") || null;
  };
  // The box describes the skill, so it shows the need or the source with each equipment.
  const weaponText = weaponTextOf(skillId, "unknown", { weaponId: null, offHandId: null }, data) ?? null;
  return {
    id: skillId,
    label: labels.get(skillId) ?? skill.displayName,
    sources: sources.length > 0 ? sources : ["Source unknown"],
    gemLevel: skill.craftingLevel > 0 ? skill.craftingLevel : null,
    descriptions: additionalSkillDescriptions(skill),
    needs: allNeeds.filter((need) => !elsewhere.includes(need) && !isUnstated(need) && weaponText?.text !== `Requires: ${need}`),
    weaponNotStated:
      weaponText === null && allNeeds.some(isUnstated) && !hidesUnstatedWeaponNeed(skill, allNeeds, weaponSource, sourceData),
    weaponText,
    mechanics: [...mechanics].map(([name, fromText]) => ({ name, fromText })),
    causes: AILMENTS.flatMap((name) => {
      const fact = combination?.facts.ailments[name];
      return fact?.state === "yes" ? [{ name, conditions: fact.conditions }] : [];
    }),
    matches: matches.map((match) => ({
      preference: match.preference,
      points: match.points,
      how: evidenceLabel(match.evidence, match.source),
      reason: reviewedReason(match, skillId, ranking) ?? ailmentReason(match) ?? (isTextMatch(match) ? UNCONFIRMED : null),
      lines: (match.lines ?? []).map(effectText),
    })),
    misses: ranking.preferences
      .filter(({ used, requestedName }) => used && !matches.some(({ preference }) => preference === requestedName))
      .map(({ requestedName }) => requestedName),
    terms: gameTerms(skill, data),
    note: isTriggeredSkill(skill) ? TRIGGERED_NOTE : hasTriggeredPart(skill) ? TRIGGERED_PART_NOTE : null,
  };
}

/** The reason of a link below the name of the other skill. A reason starts with "It", so a reason of the main skill needs its name. */
export const linkReason = ({ owner, reason }: Pick<Link, "owner" | "reason">, mainSkill: string): string =>
  owner === "main" ? `${mainSkill}: ${reason}` : reason;

export interface CombinationInfo {
  title: string;
  /** "Works well.", "No direct link." or "Not known." It never says that a skill does not work. */
  result: string;
  /** One entry for each reason. */
  reasons: { text: string; conditions: string[] }[];
  /** What the result does not mean, or that two skills that work well need different weapons. */
  note: string | null;
}

/**
 * The part "With [main skill]" of the box. The names are those of the two skills.
 * commonWeapon is false when the known weapon needs of the two skills have no weapon in common.
 */
export function combinationInfo(combination: Combination, mainSkill: string, skill: string, commonWeapon: boolean): CombinationInfo {
  const title = `With ${mainSkill}`;
  if (combination.result === "not known")
    return { title, result: "Not known.", reasons: [], note: "The tool found no link. It does not check each kind of link yet." };
  if (combination.result === "no direct link")
    return {
      title,
      result: "No direct link.",
      reasons: combination.unmet.map(({ reason, fact }) => ({ text: `${skill}: ${reason} ${fact}`, conditions: [] })),
      note: "The skill can still be useful, and another skill can meet this need.",
    };
  return {
    title,
    result: "Works well.",
    reasons: combination.links.map(({ owner, reason, fact, conditions }) => ({
      text: [`${owner === "main" ? mainSkill : skill}: ${reason}`, ...(fact === null ? [] : [fact])].join(" "),
      conditions: conditionTexts(conditions),
    })),
    note: commonWeapon ? null : "These two skills have no weapon in common.",
  };
}

/** How the main skill relates to a mechanic. "unsure": the data does not show it for certain. */
export type MainSkillState = "has" | "from-text" | AilmentState;
/** The states of one of the six ailments. */
type AilmentState = "causes" | "uses" | "unsure" | "none";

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

const AILMENT_TEXT: Record<AilmentState, (skill: string, ailment: string, conditions: readonly string[]) => string> = {
  causes: causeText,
  uses: (skill, ailment) => `${skill} uses ${ailment}.`,
  unsure: (skill, ailment) => `The data does not show for certain if ${skill} can cause or use ${ailment}.`,
  none: (skill, ailment) => `${skill} cannot cause ${ailment} by itself, and does not use it.`,
};

function mainSkillText(
  skill: string,
  mechanic: string,
  state: Exclude<MainSkillState, "causes">,
  isEffect: boolean,
): string {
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
  const checked = isModifier || target.keywordId !== null || target.buildTagId !== undefined;
  // A mechanic with a tag has the definition of the keyword that the tag links to. A similar name is not a link.
  const tagged = data.objects.tags.filter(({ id }) => target.tagIds.includes(id)).map(({ keywordId }) => keywordId);
  const keywordIds = target.tagIds.length > 0 ? tagged : [target.keywordId];
  const definition = keywordIds.flatMap((id) => definitionOf(id, data) ?? [])[0]?.definition ?? null;

  const skill = data.objects.skills.find(({ id }) => id === mainSkillId);
  const ailment = ailmentOf(target);
  const ailmentState = ({ id }: Skill, cause: Ailment): AilmentState => {
    const found = data.rules.skillAilments?.get(id);
    if (found?.causes.includes(cause)) return "causes";
    if (found?.uses.includes(cause)) return "uses";
    const facts = data.combinationSkills?.get(id);
    const known = facts !== undefined && facts.facts.ailments[cause].state === "no" && !facts.uses.some(({ ailments }) => ailments.includes(cause));
    return known ? "none" : "unsure";
  };
  const stateOf = (main: Skill): Exclude<MainSkillState, "causes"> => {
    const match = filters.matchOf(main, evidence, target);
    if (match === "tag" || match === "effect") return "has";
    if (match === "build") return buildMatchSource(filters.buildTagFact(main, target)!) === "text" ? "from-text" : "has";
    if (match === "text" || match === "added") return "from-text";
    if (match === "uses") return "uses";
    const decision = filters.decision(main, target);
    // A mention in the text with no reviewed decision proves nothing.
    return decision === "unsure" || (decision === null && filters.textEvidence(main, target)) ? "unsure" : "none";
  };
  const mainSkillInfo = (main: Skill): MechanicInfo["mainSkill"] => {
    const label = labels.get(main.id) ?? main.displayName;
    if (ailment !== null) {
      const state = ailmentState(main, ailment);
      const conditions = data.combinationSkills?.get(main.id)?.facts.ailments[ailment].conditions ?? [];
      return { state, text: AILMENT_TEXT[state](label, name, conditions) };
    }
    const state = stateOf(main);
    return { state, text: mainSkillText(label, name, state, isModifier) };
  };
  return {
    name,
    definition,
    skills: checked ? skills : null,
    countText: !checked
      ? "The preview cannot check which skills have this mechanic."
      : ailment !== null
        ? `${skills} ${skills === 1 ? "skill" : "skills"} can cause it or use it.`
        : isModifier
          ? `${skills} ${skills === 1 ? "skill gives or changes" : "skills give or change"} it.`
          : `${skills} ${skills === 1 ? "skill has" : "skills have"} it.`,
    mainSkill: skill === undefined || !checked ? null : mainSkillInfo(skill),
  };
}
