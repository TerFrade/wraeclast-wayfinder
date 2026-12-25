// All names of one skill or support, with the group and the source of each one (D-126, decision 4). The command-line tool shows them.
// It has no match rule of its own: the matcher of the ranking (blueprint/rules.ts) gives each answer.

import type { GameData } from "../blueprint/filters.js";
import { ailmentOf, makeMatcher, mechanicTagIds, type GemRecord, type Target } from "../blueprint/rules.js";
import { reviewedDecisionReason } from "../blueprint/skill-rules.js";
import { snapshotIdOf } from "../intent/map.js";
import type { ModifierSet } from "../objects/modifier-schemas.js";
import { skillEffectsFromData } from "../objects/skill-effects.js";
import type { ObjectSet, SkillObject } from "../objects/schemas.js";
import { BUILD_TAGS } from "./definitions.js";
import { buildTagsFromData } from "./facts.js";
import { groupOf, type BuildTagGroupName } from "./groups.js";
import type { SkillEntries } from "./texts.js";

export interface NameSource {
  /** "yes": the record has it. "uses": it uses the thing, but does not have it. "not known": the data does not settle it. */
  answer: "yes" | "uses" | "not known";
  source: "tag" | "keyword" | "type" | "hidden stat" | "stat text" | "text" | "reviewed text" | "ailment facts";
  /** What the tool found: the tag, the type, the stat with its value, or the game text. */
  from: string;
}

export interface RecordName extends NameSource {
  name: string;
  /** null for a name that the search of the page does not offer. */
  group: BuildTagGroupName | null;
}

const KEYWORD_PLACE: Readonly<Record<string, string>> = { description: "description", "support-text": "support text", "stat-text": "stat text", "quality-text": "quality text" };

/** The names that a record has. data is the data of the ranking for skills, or supportData for supports. */
export function recordNames(record: GemRecord, objects: ObjectSet, { modifiers }: Pick<ModifierSet, "modifiers">, data: GameData): RecordName[] {
  const { matchOf, decision, buildTagFact, effectLines } = makeMatcher(data);
  const s = record;
  const out: RecordName[] = [];
  const put = (name: string, found: NameSource): void => {
    out.push({ name, group: groupOf(name) ?? null, ...found });
  };
  const places = (keywordId: string): string =>
    `${keywordId} in the ${(s.keywords.find(({ id }) => id === keywordId)?.found ?? []).filter((place) => place !== "tag").map((place) => KEYWORD_PLACE[place] ?? place).join(", ")}`;

  for (const tag of objects.tags) {
    if (tag.class !== "mechanic") continue;
    const t: Target = { keywordId: tag.keywordId, tagIds: [tag.id], reason: null };
    const name = tag.display ?? tag.id;
    const found = matchOf(s, "tag", t);
    if (found === "tag") put(name, { answer: "yes", source: "tag", from: tag.id });
    else if (found === "added" || found === "uses") put(name, { answer: found === "added" ? "yes" : "uses", source: "reviewed text", from: reviewedDecisionReason(s.id, [tag.id], found === "added" ? "add" : "uses", snapshotIdOf(objects)) ?? places(tag.keywordId!) });
    else if (decision(s, t) === "unsure") put(name, { answer: "not known", source: "reviewed text", from: places(tag.keywordId!) });
  }
  for (const { id } of s.keywords) {
    const keyword = objects.keywords.find((k) => k.id === id);
    if (keyword?.class !== "mechanic") continue;
    const tagIds = mechanicTagIds(id, objects);
    const t: Target = { keywordId: id, tagIds, reason: null };
    // A tag decision settles the text of a skill for a keyword with a tag. A support has no tag decisions, so its text counts here.
    // The ailment facts settle an ailment of a skill. They do not exist for a support.
    if (tagIds.length > 0 ? data.tagDecisions !== undefined : ailmentOf(t) !== null && data.skillAilments !== undefined) continue;
    if (matchOf(s, "text", t) !== null) put(keyword.term || id, { answer: "yes", source: "keyword", from: places(id) });
  }
  if (data.skillAilments !== undefined)
    for (const [name, answer] of [...(data.skillAilments.get(s.id)?.causes ?? []).map((x) => [x, "yes"] as const), ...(data.skillAilments.get(s.id)?.uses ?? []).map((x) => [x, "uses"] as const)]) {
      const keyword = objects.keywords.find((k) => k.id === name);
      put(keyword?.term || name, { answer, source: "ailment facts", from: answer === "yes" ? "it can cause it" : "it uses it" });
    }
  for (const modifier of modifiers) {
    const t: Target = { keywordId: null, tagIds: [], modifierId: modifier.id, reason: null };
    if (matchOf(s, "effect", t) === null) continue;
    put(modifier.name, { answer: "yes", source: "stat text", from: effectLines(s, t).filter(({ helps }) => helps).map(({ texts }) => texts.map(({ text }) => text.replaceAll("\n", " ")).join(" / ")).join("; ") });
  }
  for (const { id, name } of BUILD_TAGS) {
    const fact = buildTagFact(s, { keywordId: null, tagIds: [], buildTagId: id, reason: null });
    if (fact !== null) put(name, { answer: fact.answer, source: fact.source === "stat" ? "hidden stat" : fact.source, from: fact.from });
  }
  return out;
}

/**
 * The data that the matcher needs for the supports. There are no tag decisions and no ailment facts for a support.
 * From the build tags, a support has only the charges and the "Grows with" names (decision 10): a support does not move you.
 * If a support gives a thing or needs it is not known.
 */
export function supportData(entries: SkillEntries, objects: ObjectSet, modifiers: ModifierSet, negated: GameData["negated"]): GameData {
  const { supports } = objects;
  const wanted = (id: string): boolean => id.endsWith("-charge") || id.startsWith("build:grows-with-");
  const all = buildTagsFromData(entries, supports);
  return {
    negated,
    skillEffects: skillEffectsFromData(entries, supports, modifiers),
    buildTags: new Map([...all].map(([id, tags]) => [id, new Map([...tags].filter(([tagId]) => wanted(tagId)))])),
  };
}

/** The text of a support is not in its granted skills. This form has it there, so that the search for negative mentions reads it. */
export const supportsAsSkills = ({ supports }: Pick<ObjectSet, "supports">): SkillObject[] =>
  supports.map((support) => ({ ...support, grantedSkills: [...support.grantedSkills, { ...support.grantedSkills[0]!, id: "", description: support.supportText }] }) as unknown as SkillObject);

