// Phase 2D, tag gaps: the differences between mechanic tags and skill text, for the active and spirit skills.
// The result is a pure function of the snapshot set. It changes no object and no score.

import { collectStatTexts } from "../objects/build.js";
import { makeMarkResolver } from "../objects/marks.js";
import type { ObjectSet, SkillObject } from "../objects/schemas.js";
import { readSnapshotJson, type LoadedSnapshotSet } from "../set.js";
import { classifySentence, GAP_CLASSES, strongest, type GapClass, type KeywordOf } from "./classify.js";
import { decide, DECISION_ENTRIES, DECISIONS } from "./decisions.js";

/** Short notes for tags that need one. */
export const TAG_NOTES: Readonly<Record<string, string>> = {
  link: "The tag has no `keywordId`. The skill text has a keyword `Link`, but the data does not connect it to the tag. The report does not compare them.",
  pack: "The tag points to the keyword `PackCompanion`. The word \"Pack\" is another keyword. The report compares only `PackCompanion`.",
};
const NO_KEYWORD_NOTE = "The tag has no `keywordId`. The report cannot compare it with the text.";

export interface Difference {
  skillId: string;
  name: string;
  kind: SkillObject["kind"];
}
export interface TextWithoutTag extends Difference {
  class: GapClass;
  /** The first sentence that has the class of the skill. */
  evidence: string;
}
export interface TagGap {
  tagId: string;
  keywordId: string | null;
  note: string | null;
  taggedSkills: number;
  /** A: the skill text names the keyword, the skill does not have the tag. */
  textWithoutTag: TextWithoutTag[];
  /** B: the skill has the tag, no text names the keyword. Empty when the tag has no keyword. */
  tagWithoutText: Difference[];
}

export interface TagGapInput {
  objects: ObjectSet;
  /** Skill ID to its sentences, in source order. */
  sentences: ReadonlyMap<string, readonly string[]>;
  keywordOf: KeywordOf;
}

export function tagGapInput(set: LoadedSnapshotSet, objects: ObjectSet): TagGapInput {
  const skillsJson = readSnapshotJson(set, "repoe-poe2", "data/skills.json") as Record<string, Record<string, unknown>>;
  const resolver = makeMarkResolver(objects.keywords.map((k) => k.id), []);
  const keywordOf: KeywordOf = (mark) => {
    const r = resolver.resolve(mark);
    return r !== null && r.rule !== "passive" ? r.key : null;
  };
  const sentences = new Map<string, string[]>();
  for (const s of objects.skills) {
    const texts = s.grantedSkills.flatMap((g) => {
      const entry = skillsJson[g.id];
      const t = entry === undefined ? { stat: [], quality: [] } : collectStatTexts(entry);
      return [g.description ?? "", ...t.stat, ...t.quality];
    });
    // The same split as in mentions.ts.
    sentences.set(s.id, texts.flatMap((t) => t.split(/\n|(?<=\.)\s+/)).map((t) => t.trim()).filter((t) => t !== ""));
  }
  return { objects, sentences, keywordOf };
}

const difference = (s: SkillObject): Difference => ({ skillId: s.id, name: s.displayName, kind: s.kind });

/** One entry for each mechanic tag, sorted by tag ID. */
export function tagGaps({ objects, sentences, keywordOf }: TagGapInput): TagGap[] {
  return objects.tags
    .filter((t) => t.class === "mechanic")
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((tag) => {
      const k = tag.keywordId;
      const textWithoutTag: TextWithoutTag[] = [];
      const tagWithoutText: Difference[] = [];
      let taggedSkills = 0;
      for (const s of objects.skills) {
        const tagged = s.tags.includes(tag.id);
        if (tagged) taggedSkills++;
        if (k === null) continue;
        const inText = s.keywords.some((u) => u.id === k && u.found.some((f) => f !== "tag"));
        if (tagged && !inText) tagWithoutText.push(difference(s));
        if (tagged || !inText) continue;
        const found = (sentences.get(s.id) ?? []).flatMap((sentence) => {
          const c = classifySentence(sentence, k, keywordOf);
          return c === null ? [] : [{ sentence, c }];
        });
        const cls = strongest(found.map((f) => f.c));
        textWithoutTag.push({ ...difference(s), class: cls, evidence: found.find((f) => f.c === cls)?.sentence ?? "" });
      }
      const note = TAG_NOTES[tag.id] ?? (k === null ? NO_KEYWORD_NOTE : null);
      return { tagId: tag.id, keywordId: k, note, taggedSkills, textWithoutTag, tagWithoutText };
    });
}

export function classCounts(list: readonly TextWithoutTag[]): Record<GapClass, number> {
  const out = Object.fromEntries(GAP_CLASSES.map((c) => [c, 0])) as Record<GapClass, number>;
  for (const d of list) out[d.class]++;
  return out;
}

/** A display name, with the end of the gem key when two or more skills have the name. */
function namer(gaps: readonly TagGap[]): (d: Difference) => string {
  const ids = new Map<string, Set<string>>();
  for (const g of gaps)
    for (const d of [...g.textWithoutTag, ...g.tagWithoutText]) ids.set(d.name, (ids.get(d.name) ?? new Set()).add(d.skillId));
  return (d) => ((ids.get(d.name)?.size ?? 0) > 1 ? `${d.name} (${d.skillId.split("/").pop()})` : d.name);
}

/** The rules and the counts of the decisions in decisions.ts. */
function decisionLines(gaps: readonly TagGap[]): string[] {
  const all = gaps.flatMap((g) => g.textWithoutTag.map((d) => decide(g.tagId, d)));
  return [
    "",
    "## Decisions for difference A",
    "",
    "The question for each case is: must a player who wants or excludes this mechanic count this skill?",
    "The file `packages/data/src/tags/decisions.ts` has the decisions and their reasons. This report gets the counts from that file.",
    "",
    "| Decision | Meaning | Cases |",
    "|---|---|---:|",
    ...DECISIONS.map((x) => `| ${x} | ${DECISION_MEANING[x]} | ${all.filter((d) => d === x).length} |`),
    `| **Total** | | ${all.length} |`,
    "",
    "Rules:",
    "",
    "- A case with no entry gets `add` for \"does it\", `uses` for \"consumes or benefits\" and `no` for \"negated\" or \"mentions only\".",
    "- A case with no entry in class \"unclear\" gets `unsure`. A test makes sure that each such case has an entry.",
    "- A skill that needs socketed skills of a mechanic gets `uses`. A skill that gets an effect from skills of a mechanic also gets `uses`.",
    "- Damage type: a skill that deals or adds the type gets `add`. A damage type that only the quality text gives gets `unsure`.",
    "- Physical conversion: the rule reads each damage part of the skill. It gives `add` when at least one part converts less than 50%. It gives `no` when each part converts 50% or more.",
    "- An action that only the Minion of the skill does gets `unsure`.",
    "- A developer test skill gets `no`.",
    "- Difference B is not a gap. The tag stays.",
    ...unsureLines(gaps),
  ];
}

/** The cases that the owner must decide, with the reason of each. */
function unsureLines(gaps: readonly TagGap[]): string[] {
  const reasons = new Map(DECISION_ENTRIES.map((e) => [`${e.tagId} ${e.skillId}`, e.reason]));
  const name = namer(gaps);
  const lines = gaps.flatMap((g) =>
    g.textWithoutTag
      .filter((d) => decide(g.tagId, d) === "unsure")
      .map((d) => `- ${g.tagId}, ${name(d)}: ${reasons.get(`${g.tagId} ${d.skillId}`) ?? "The case has no entry."}`)
      .sort(),
  );
  return lines.length === 0 ? [] : ["", `## Unsure cases (${lines.length})`, "", ...lines];
}

const DECISION_MEANING = {
  add: "The skill does, causes, creates or is the mechanic.",
  uses: "The skill consumes it, needs it or gets an effect from it.",
  no: "The skill does not count.",
  unsure: "The text does not settle it. The owner decides.",
} as const;

export function formatTagGaps(gaps: readonly TagGap[], objects: ObjectSet): string {
  const name = namer(gaps);
  const byName = <T extends Difference>(list: readonly T[]): T[] =>
    [...list].sort((a, b) => (name(a) < name(b) ? -1 : name(a) > name(b) ? 1 : a.skillId < b.skillId ? -1 : 1));
  const row = (label: string, g: { textWithoutTag: readonly TextWithoutTag[]; tagWithoutText: readonly Difference[]; taggedSkills: number }): string => {
    const c = classCounts(g.textWithoutTag);
    return `| ${label} | ${g.taggedSkills} | ${g.textWithoutTag.length} | ${GAP_CLASSES.map((x) => c[x]).join(" | ")} | ${g.tagWithoutText.length} |`;
  };
  const lines: string[] = [
    "# Tag gaps (phase 2D)",
    "",
    "This report shows the differences between mechanic tags and skill text. It covers the active and spirit skills. The ranking uses the decisions for difference A (`packages/data/src/tags/decisions.ts`).",
    "",
    `Patch ${objects.patch}${objects.hasUnverifiedPatch ? " (UNVERIFIED)" : ""}. Skills: ${objects.skills.length}. Mechanic tags: ${gaps.length}.`,
    ...objects.sources.map((s) => `Source \`${s.sourceId}\` at commit \`${s.commit}\`.`),
    "",
    "Make this file again with `pnpm --silent tag-gaps -- --allow-unverified > docs/data/TAG_GAPS_2D.md`. Do not edit it.",
    "",
    "## How to read it",
    "",
    "- Difference A: the skill text names the keyword of the tag. The skill does not have the tag.",
    "- Difference B: the skill has the tag. No skill text names the keyword.",
    "- Skill text is the description, the stat text and the quality text of each granted skill.",
    "- The code reads only link marks. A plain word without a link mark does not count.",
    "",
    "## Classes for difference A",
    "",
    "Simple rules give the class. They can be wrong. Read the evidence sentence before you decide.",
    "",
    "| Class | Meaning |",
    "|---|---|",
    "| does it | The skill itself does or causes the mechanic. |",
    "| consumes or benefits | The skill uses up the mechanic or gets a bonus from it. |",
    "| negated | The text says that the skill cannot do it. |",
    "| mentions only | The text speaks about enemies, other skills or a condition. |",
    "| unclear | No rule fits. |",
    "",
    "A skill can have more than one sentence. The skill gets the first class in this order: does it, consumes or benefits, unclear, mentions only, negated.",
    "",
    "## Totals",
    "",
    `| Tag | Tagged skills | A | ${GAP_CLASSES.join(" | ")} | B |`,
    `|---|---:|---:|${GAP_CLASSES.map(() => "---:").join("|")}|---:|`,
    ...gaps.map((g) => row(g.tagId, g)),
    row("**Total**", {
      taggedSkills: gaps.reduce((n, g) => n + g.taggedSkills, 0),
      textWithoutTag: gaps.flatMap((g) => g.textWithoutTag),
      tagWithoutText: gaps.flatMap((g) => g.tagWithoutText),
    }),
  ];
  lines.push(...decisionLines(gaps));
  for (const g of gaps) {
    lines.push("", `## ${g.tagId}`, "", g.keywordId === null ? "Keyword: none." : `Keyword: \`${g.keywordId}\`.`);
    if (g.note !== null) lines.push("", g.note);
    for (const c of GAP_CLASSES) {
      const list = byName(g.textWithoutTag.filter((d) => d.class === c));
      if (list.length === 0) continue;
      lines.push("", `### A: ${c} (${list.length})`, "");
      for (const d of list) lines.push(`- ${name(d)}: \`${d.evidence}\``);
    }
    if (g.tagWithoutText.length > 0) lines.push("", `### B: tag, no text (${g.tagWithoutText.length})`, "", byName(g.tagWithoutText).map(name).join(", ") + ".");
  }
  return lines.join("\n") + "\n";
}
