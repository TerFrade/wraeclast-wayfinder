// Reads each line of the passive tree. A line is one entry of "stats" of a node, and it can have more than one line of text.
// 1. A reviewed entry (reviewed-nodes.ts, reviewed-texts.ts) decides first.
// 2. If there is none, the reading of Path of Building decides, but only if it covers the full text and each of its words is in effect-words.ts.
// 3. All other lines are "not read". The data tests do not allow such a line, because a rest of a text or a new text is not safe to use.
import { readMod, type PobMod, UnknownWord } from "./effect-words.js";
import { parseEffects, type TreeEffect } from "./effects.js";
import { REVIEWED_NODES, type ReviewedNode } from "./reviewed-nodes.js";
import { ASCENDANCY_TEXTS, CORRECTED_TEXTS, MAIN_TEXTS, NO_CONDITION_TEXTS, type ReviewedText } from "./reviewed-texts.js";
import type { TreeData } from "./schema.js";

/** One entry of ModCache.json: the effects, and the rest of the text that Path of Building does not read. */
export type PobCache = Readonly<Record<string, readonly [mods: readonly PobMod[] | null, rest?: string | null] | undefined>>;

export interface LineReading {
  source: "reviewed" | "Path of Building" | "not read";
  effects: readonly TreeEffect[];
  /** The answer for this line is "Not known", with this reason. */
  unknown?: string;
  /** What the node takes away, from the review of the node. */
  breaks?: string;
}

/** The form of a text: each number is "#". A changed number keeps the review, and a changed word does not. */
export const textForm = (text: string): string => text.replace(/\d+(\.\d+)?/g, "#");

/** Words that name a condition in a game text. If Path of Building gives no state for such a text, the text needs a review. */
const CONDITION_WORDS = /\b(?:if|while|when|whenever|during|after|against|recently|unless|until)\b|\bon (?:\w+ ){0,3}(?:hit|kill|block|critical)/i;

const formsOf = (lists: readonly (readonly ReviewedText[])[]): ReadonlyMap<string, string> => {
  const forms = new Map<string, string>();
  for (const [form, effects] of lists.flat()) {
    if (forms.has(form)) throw new Error(`The text form "${form}" has two reviewed entries.`);
    forms.set(form, effects);
  }
  return forms;
};
const REVIEWED = formsOf([MAIN_TEXTS, ASCENDANCY_TEXTS, CORRECTED_TEXTS]);
const NO_CONDITION: ReadonlySet<string> = new Set(NO_CONDITION_TEXTS);
const NODES: ReadonlyMap<string, ReviewedNode> = new Map(REVIEWED_NODES.map((node) => [node.text, node]));

const same = (a: TreeEffect, b: TreeEffect): boolean => JSON.stringify(a) === JSON.stringify(b);
const withoutCopies = (effects: readonly TreeEffect[]): TreeEffect[] => effects.filter((effect, place) => effects.findIndex((other) => same(other, effect)) === place);
const notRead = (reason: string): LineReading => ({ source: "not read", effects: [], unknown: reason });
/** "? reason" is a reviewed "not known". */
const reviewed = (effects: string, text: string): LineReading => (effects.startsWith("? ") ? { source: "reviewed", effects: [], unknown: effects.slice(2) } : { source: "reviewed", effects: withoutCopies(parseEffects(effects, text)) });

export function readLine(text: string, cache: PobCache): LineReading {
  const node = NODES.get(text);
  if (node !== undefined) return { ...reviewed(node.effects, text), breaks: node.breaks };
  const form = textForm(text);
  const entry = REVIEWED.get(form);
  if (entry !== undefined) return reviewed(entry, text);
  const [mods, rest] = cache[text] ?? cache[text.replace(/\n/g, " ")] ?? [null, null];
  if (mods === null || mods.length === 0) return notRead("Path of Building does not read this text, and it has no review.");
  if ((rest ?? "").trim() !== "") return notRead(`Path of Building does not read the part "${rest!.trim()}", and the text has no review.`);
  let effects: TreeEffect[];
  try {
    effects = withoutCopies(mods.flatMap(readMod));
  } catch (error) {
    if (!(error instanceof UnknownWord)) throw error;
    return notRead(`The vocabulary does not have ${error.message}.`);
  }
  if (effects.length === 0) return notRead("Path of Building gives no effect that this project knows.");
  if (CONDITION_WORDS.test(text) && effects.every(({ states }) => states.length === 0) && !NO_CONDITION.has(form)) return notRead("The text has the word of a condition, but Path of Building gives no condition.");
  return { source: "Path of Building", effects };
}

export interface TreeText {
  text: string;
  /** The nodes, options and replacements that have the text. */
  places: { id: number; name: string; kind: string; ascendancyId: string | null }[];
}

/** Each different text of the tree, with its places. A replacement of a class is on the main tree. */
export function treeTexts(tree: Pick<TreeData, "nodes" | "classes" | "ascendancies">): TreeText[] {
  const texts = new Map<string, TreeText>();
  const add = (stats: readonly string[], place: TreeText["places"][number]): void => {
    for (const text of stats) {
      const known = texts.get(text) ?? { text, places: [] };
      known.places.push(place);
      texts.set(text, known);
    }
  };
  for (const { id, name, kind, ascendancyId = null, stats, options = [] } of tree.nodes) {
    add(stats, { id, name, kind, ascendancyId });
    for (const option of options) add(option.stats, { id: option.id, name: option.name, kind: "option", ascendancyId });
  }
  for (const { replacements } of tree.classes) for (const { id, name, kind, stats } of replacements) add(stats, { id, name, kind, ascendancyId: null });
  for (const { id: ascendancyId, replacements } of tree.ascendancies) for (const { id, name, kind, stats } of replacements) add(stats, { id, name, kind, ascendancyId });
  return [...texts.values()];
}

/** The reading of each text of the tree. */
export const readTexts = (tree: Pick<TreeData, "nodes" | "classes" | "ascendancies">, cache: PobCache): Map<string, LineReading> => new Map(treeTexts(tree).map(({ text }) => [text, readLine(text, cache)]));
