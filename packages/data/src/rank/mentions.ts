// Negative mentions (phase 2D). "Cannot inflict [Bleeding]" names Bleeding, but it is not evidence for Bleeding.
// The code reads the text of each granted skill. A keyword is "negated only" when each of its link marks in that text follows a negation.

import { collectStatTexts } from "../objects/build.js";
import { parseMarks } from "../objects/keywords.js";
import { makeMarkResolver } from "../objects/marks.js";
import type { ObjectSet } from "../objects/schemas.js";
import { readSnapshotJson, type LoadedSnapshotSet } from "../set.js";

/** Skill ID to the keyword IDs that its text names only in a negation. */
export type NegatedMentions = ReadonlyMap<string, ReadonlySet<string>>;

const MARK = String.raw`\[[^\[\]]+\]`;
const VERB = String.raw`(?:(?:otherwise|be|inflict|cause|apply|gain|consume|extract|recover|deal|use)\s+(?:or\s+)?)`;
/** A negation, its verbs and the list of marks that it covers. */
const NEGATION = new RegExp(String.raw`(?:\bcannot|\bcan't|\bdoes not|\bdo not)\s+${VERB}*(?:${MARK}(?:\s+buildup)?(?:\s*(?:,\s*)?(?:\b(?:or|and)\s+)?${VERB}*(?=\[))?)+`, "gi");
/** "Cannot apply X to enemies above level N" is a limit. The skill does apply X to other enemies. */
const LEVEL_LIMIT = /\b(?:above level|level higher than)\b/i;

/** The mark keys of one text, split into negated marks and other marks. */
export function splitMentions(text: string): { negated: string[]; other: string[] } {
  const negated: string[] = [];
  const other: string[] = [];
  for (const sentence of text.split(/\n|(?<=\.)\s+/)) {
    let rest = sentence;
    if (!LEVEL_LIMIT.test(sentence)) {
      rest = sentence.replace(NEGATION, (span) => {
        negated.push(...parseMarks(span).map((m) => m.key));
        return " ";
      });
    }
    other.push(...parseMarks(rest).map((m) => m.key));
  }
  return { negated, other };
}

/** For each skill, the texts of its granted skills and a function from a mark key to a keyword ID. */
function skillTexts(set: LoadedSnapshotSet, objects: ObjectSet): { id: string; texts: string[]; idOf: (mark: string) => string | null }[] {
  const skillsJson = readSnapshotJson(set, "repoe-poe2", "data/skills.json") as Record<string, Record<string, unknown>>;
  const resolver = makeMarkResolver(objects.keywords.map((k) => k.id), []);
  const idOf = (mark: string): string | null => {
    const r = resolver.resolve(mark);
    return r !== null && r.rule !== "passive" ? r.key : null;
  };
  return objects.skills.map((s) => ({
    id: s.id,
    idOf,
    texts: s.grantedSkills.flatMap((g) => {
      const entry = skillsJson[g.id];
      const t = entry === undefined ? { stat: [], quality: [] } : collectStatTexts(entry);
      return [g.description ?? "", ...t.stat, ...t.quality];
    }),
  }));
}

export function negatedMentions(set: LoadedSnapshotSet, objects: ObjectSet): NegatedMentions {
  const out = new Map<string, Set<string>>();
  for (const { id, texts, idOf } of skillTexts(set, objects)) {
    const parts = texts.map(splitMentions);
    const other = new Set(parts.flatMap((p) => p.other).map(idOf));
    const only = parts.flatMap((p) => p.negated).map(idOf).filter((k): k is string => k !== null && !other.has(k));
    if (only.length > 0) out.set(id, new Set(only));
  }
  return out;
}

