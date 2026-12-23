// Finds the skills that need a reviewed decision in ailment-decisions.ts and reviewed-lists.ts.
// A word search finds only the candidates. It never makes a decision: "shockwave" is not Shock, and "Sacrifice" is a skill name and a normal word.

import { skillLines } from "../objects/skill-effects.js";
import type { SkillObject } from "../objects/schemas.js";
import { withoutLinkMarks } from "../preview/browser.js";
import { AILMENTS, statValues, type Ailment, type RawSkillEntries, type SkillFacts } from "./ailments.js";

type RawText = { active_skill?: { description?: string } | null; is_support?: boolean };
export type NamedSkill = Pick<SkillObject, "id" | "displayName" | "grantedSkills">;

/** The description and the stat texts of a skill, with link marks. One text for each stat: the texts of the levels differ only in the numbers. Quality texts do not count. */
export function skillTexts(skill: NamedSkill, entries: RawSkillEntries): string[] {
  return skill.grantedSkills.flatMap(({ id }) => {
    const entry = entries[id];
    const { active_skill: active, is_support: support } = (entry ?? {}) as RawText;
    return [active?.description ?? "", ...(support ? [] : skillLines(entry as Parameters<typeof skillLines>[0]).map(({ texts }) => texts[0]!.text))].filter((text) => text !== "");
  });
}

/** The sentences without link marks. A stat text is one sentence for each of its paragraphs. */
export function skillSentences(skill: NamedSkill, entries: RawSkillEntries): string[] {
  return [...new Set(skillTexts(skill, entries).flatMap((text) => withoutLinkMarks(text).split(/(?<=[.!])\s+|\n\n/)).map((text) => text.replace(/\s+/g, " ").trim()))].filter((text) => text !== "");
}

const typesOf = (skill: NamedSkill): Set<string> => new Set(skill.grantedSkills.flatMap(({ activeSkillTypes }) => activeSkillTypes ?? []));
const statsOf = (skill: NamedSkill, entries: RawSkillEntries): string[] => skill.grantedSkills.flatMap(({ id }) => (entries[id]?.stat_sets ?? []).flatMap((statSet) => [...statValues(statSet).keys()]));

const AILMENT_WORD = /\bshock(?:ed|s|ing)?\b|\bignit|flammab|\bfreez|\bfroze|\bshatter|\bchill|\bpoison|\bbleed|ailment|immobili|blood loss/i;
const AILMENT_TARGET = /(?:shocked|ignited|chilled|frozen|poisoned|bleeding)_(?:enem|target)/;
const CONSUMES_AILMENT = /^SkillConsumes(?:Freeze|Shock|Ignite|Bleeding)$/;

/** The text that names an ailment, or null when the skill is no candidate for the list "uses an ailment". */
export function ailmentUseEvidence(skill: NamedSkill, entries: RawSkillEntries): string[] | null {
  const texts = skillSentences(skill, entries).filter((text) => AILMENT_WORD.test(text));
  const stats = statsOf(skill, entries).filter((stat) => AILMENT_TARGET.test(stat));
  return texts.length > 0 ? texts : stats.length > 0 ? stats : [...typesOf(skill)].some((type) => CONSUMES_AILMENT.test(type)) ? ["(type only)"] : null;
}

/** null when the skill is no candidate for the list "empowers". */
export function empowerEvidence(skill: NamedSkill, entries: RawSkillEntries): string[] | null {
  const texts = skillSentences(skill, entries).filter((text) => /empower/i.test(text));
  return texts.length > 0 ? texts : typesOf(skill).has("EmpowersOtherSkill") ? ["(type only)"] : null;
}

/** null when the skill is no candidate for the list "Glory". */
export function gloryEvidence(skill: NamedSkill, entries: RawSkillEntries): string[] | null {
  const texts = skillSentences(skill, entries).filter((text) => /\bglor(?:y|ious)/i.test(text));
  return texts.length > 0 ? texts : typesOf(skill).has("CanGainGlory") ? ["(type only)"] : null;
}

const letters = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The names of other skills in the text of a skill: the name in the text with its capital letters, or the key of a link mark. */
export function nameEvidence(skill: NamedSkill, entries: RawSkillEntries, names: readonly string[]): Map<string, string[]> {
  const sentences = skillSentences(skill, entries);
  const keys = skillTexts(skill, entries).flatMap((text) => [...text.matchAll(/\[([^\]|]+)/g)].map((mark) => letters(mark[1]!)));
  const out = new Map<string, string[]>();
  for (const name of names) {
    if (name === skill.displayName) continue;
    const word = new RegExp(`(?<![\\w'])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}s?(?!\\w)`);
    const found = sentences.filter((text) => word.test(text));
    if (found.length > 0) out.set(name, found);
    else if (keys.includes(letters(name))) out.set(name, ["(link mark only)"]);
  }
  return out;
}

const chance = (ailment: string): string => `(?:inflict|caus|appl|chance to|always|creat|can|burst|makes?)\\w*\\b[^.]*\\b${ailment}\\b`;
/** Words that can mean that the skill causes the ailment. */
const CAUSES: Readonly<Record<Ailment, RegExp>> = {
  Shock: new RegExp(`\\bshocks\\b|\\bshocking\\b|shocked ground|${chance("shock")}`, "i"),
  Ignite: new RegExp(`\\bignites\\b|\\bigniting\\b|(?:ignited|burning) ground|${chance("(?:ignite|flammability)")}`, "i"),
  Freeze: new RegExp(`\\bfreezes\\b|\\bfreezing\\b|\\bfreeze build|${chance("freeze")}`, "i"),
  Chill: new RegExp(`\\bchills\\b|\\bchilling\\b|chilled ground|${chance("chill")}`, "i"),
  Poison: new RegExp(`\\bpoisons\\b|\\bpoisoning\\b|poison(?:ed|ous) (?:ground|gas)|\\bpoison on hit\\b|${chance("poison")}`, "i"),
  Bleeding: new RegExp(chance("bleed(?:ing)?"), "i"),
};

const CANNOT_CAUSE = /\bcannot (?:otherwise )?(?:inflict|cause|shock|ignite|freeze|chill|poison|bleed)/i;

/** The ailments that the text of a skill can mean, but that no hit of the skill gives. Each one needs a decision in AILMENT_DECISIONS. A Minion needs none. */
export function causeEvidence(skill: NamedSkill, entries: RawSkillEntries, facts: SkillFacts): Map<Ailment, string[]> {
  const sentences = skillSentences(skill, entries).filter((text) => !CANNOT_CAUSE.test(text));
  return new Map(
    AILMENTS.filter((ailment) => !["damage", "chance", "minion"].includes(facts.ailments[ailment].basis))
      .map((ailment) => [ailment, sentences.filter((text) => CAUSES[ailment].test(text))] as const)
      .filter(([, texts]) => texts.length > 0),
  );
}
