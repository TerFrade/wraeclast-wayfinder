// The answers of the passive tree for the page (phase 4.2B). match.ts and words.ts have all rules. This file only decides when the page asks for an answer, and it puts the nodes in groups.
import type { EffectsData } from "../../data/src/tree/load-effects.js";
import { canLock } from "../../data/src/tree/locks.js";
import { lockChangesAnswers, statesWithName, type AnswerId, type FoundWay, type NodeAnswer, type TreeBuild, type TreeMatch, type WayGroup } from "../../data/src/tree/match.js";
import type { SharedTree, TreeNode } from "../../data/src/tree/tree.js";
import { STATES } from "../../data/src/tree/states.js";
import type { TreeWord } from "../../data/src/tree/words.js";
import { TREE_GROUPS, type TreeGroup } from "./planner-actions.js";
import { variantsOf } from "./tree-nodes.js";

export { canLock };

/** null: the file does not know a skill that the player selected. The file is then not from the same data as the page. */
export function knownBuild({ skills }: Pick<EffectsData, "skills">, build: TreeBuild): TreeBuild | null {
  const isKnown = (id: string): boolean => Object.hasOwn(skills, id);
  if (![...(build.mainSkill === null ? [] : [build.mainSkill]), ...build.otherSkills].every(isKnown)) return null;
  return { ...build, candidates: (build.candidates ?? []).filter(isKnown) };
}

/** The IDs of the locks that can change an answer. After a lock of a different node, the page keeps its answers. The text is the same for the same locks. */
export const actingLocks = (effects: Pick<EffectsData, "texts">, locked: readonly TreeNode[]): string =>
  locked.filter((node) => lockChangesAnswers(effects, node)).map(({ contentId }) => contentId).sort((a, b) => a - b).join(",");

export const idsOf = (acting: string): number[] => (acting === "" ? [] : acting.split(",").map(Number));

/** The place of each lock. Without a class, one place can have the nodes of more than one lock. */
export const placesOfLocks = (tree: SharedTree): Map<number, TreeNode> =>
  new Map([...tree.nodes.values()].flatMap((node) => (node.classNodes === undefined ? [node.contentId] : node.classNodes.map(({ contentId }) => contentId)).map((id) => [id, node] as const)));

/** The nodes of the locks that the tree has. A place that depends on the class has no text of its own, so it gets the name and the text of the locked node. */
export const lockedNodes = (byLock: ReadonlyMap<number, TreeNode>, locks: readonly number[]): TreeNode[] =>
  locks.flatMap((lock) => {
    const place = byLock.get(lock);
    if (place === undefined) return [];
    const own = place.classNodes?.find(({ contentId }) => contentId === lock);
    return own === undefined ? [place] : [{ ...place, name: own.name, stats: own.stats, contentId: lock }];
  });

/** The nodes that the rules read: a place that depends on the class has a text only if one of its nodes is locked. */
export const nodesOfRules = (tree: SharedTree, locked: readonly TreeNode[]): TreeNode[] =>
  [...tree.nodes.values()].map((node) => (node.classNodes === undefined ? node : { ...node, stats: locked.filter(({ id }) => id === node.id).flatMap(({ stats }) => stats) }));

/** For each word of the menu "Show", the best answer of the lines that help it. A word without a line that has a mark is not in it. */
type WordAnswers = ReadonlyMap<string, TreeGroup>;
export type NodeAnswers = ReadonlyMap<number, WordAnswers>;

const isGroup = (answer: AnswerId | null): answer is TreeGroup => TREE_GROUPS.some((group) => group === answer);
/** TREE_GROUPS has the best answer first. */
const isBetter = (answer: TreeGroup, before: TreeGroup | undefined): boolean => before === undefined || TREE_GROUPS.indexOf(answer) < TREE_GROUPS.indexOf(before);

function wordAnswers({ node }: Pick<TreeMatch, "node">, one: TreeNode, words: readonly TreeWord[]): WordAnswers {
  const of = (content: TreeNode): Map<string, TreeGroup> => {
    const found = new Map<string, TreeGroup>();
    const { lines, options } = node(content);
    for (const line of [...lines, ...options.flatMap((option) => option.lines)]) {
      // No word has a better answer than the line.
      if (!isGroup(line.answer)) continue;
      for (const word of words) {
        const answer = word.answer(line);
        if (isGroup(answer) && isBetter(answer, found.get(word.id))) found.set(word.id, answer);
      }
    }
    return found;
  };
  if (one.classNodes === undefined) return of(one);
  // A mark must be correct for each class. If the nodes of the classes have different answers, the place has no mark.
  const [first, ...others] = variantsOf(one).map(({ name, stats }) => of({ ...one, name, stats }));
  return new Map([...first!].filter(([id, answer]) => others.every((other) => other.get(id) === answer)));
}

/**
 * Calculates the answers of each node in short parts, so that the page can react between them.
 * "work" stops at the first node after the given time, and it returns the answers when all nodes have them.
 */
export function answerWork(match: Pick<TreeMatch, "node">, nodes: readonly TreeNode[], words: readonly TreeWord[], now: () => number = () => performance.now()) {
  const answers = new Map<number, WordAnswers>();
  let next = 0;
  return (time: number): NodeAnswers | undefined => {
    const end = now() + time;
    while (next < nodes.length) {
      const one = nodes[next]!;
      answers.set(one.id, wordAnswers(match, one, words));
      next += 1;
      if (now() >= end) break;
    }
    return next === nodes.length ? answers : undefined;
  };
}

/** The words that show their nodes. The player switched some words, and the others follow the start of the menu. */
export const wordsOn = (words: readonly TreeWord[], switched: Readonly<Record<string, boolean>>): Set<string> => new Set(words.filter(({ id, start }) => switched[id] ?? start).map(({ id }) => id));

/** The nodes of the given words, in the group of each switch. A node with more than one of these words is one time in the group of its best answer. */
export function groupNodes(nodes: readonly TreeNode[], answers: NodeAnswers, on: ReadonlySet<string>): Record<TreeGroup, TreeNode[]> {
  const groups: Record<TreeGroup, TreeNode[]> = { works: [], "works sometimes": [], possible: [] };
  for (const node of nodes) {
    let best: TreeGroup | undefined;
    for (const [id, answer] of answers.get(node.id) ?? []) if (on.has(id) && isBetter(answer, best)) best = answer;
    if (best !== undefined) groups[best].push(node);
  }
  return groups;
}

/** For each word, the number of nodes that it marks alone, in the group of each switch. */
export type WordCounts = ReadonlyMap<string, Readonly<Record<TreeGroup, number>>>;

export function wordCounts(words: readonly TreeWord[], answers: NodeAnswers): WordCounts {
  const counts = new Map(words.map(({ id }) => [id, { works: 0, "works sometimes": 0, possible: 0 }]));
  for (const found of answers.values()) for (const [id, answer] of found) counts.get(id)![answer] += 1;
  return counts;
}

/** The nodes of a word that have a mark, and those that a switch hides (decision 30). Both numbers together are the nodes with all switches on. */
export function shownAndHidden(counts: Readonly<Record<TreeGroup, number>>, hidden: readonly TreeGroup[]): { shown: number; hidden: number } {
  const sum = (isHidden: boolean): number => TREE_GROUPS.reduce((all, group) => (hidden.includes(group) === isHidden ? all + counts[group] : all), 0);
  return { shown: sum(false), hidden: sum(true) };
}

export interface HiddenWords {
  words: readonly { name: string; nodes: number }[];
  /** No selected word has a node with a mark. */
  isAll: boolean;
  /** The switches that hide the nodes of these words. */
  groups: readonly TreeGroup[];
}

/** The selected words whose nodes are all hidden by the switches (decision 30). undefined: there is no such word. */
export function hiddenWords(words: readonly TreeWord[], on: ReadonlySet<string>, counts: WordCounts, hidden: readonly TreeGroup[]): HiddenWords | undefined {
  const selected = words.filter(({ id }) => on.has(id)).map(({ id, name }) => ({ name, counts: counts.get(id)!, ...shownAndHidden(counts.get(id)!, hidden) }));
  const gone = selected.filter((word) => word.shown === 0 && word.hidden > 0);
  if (gone.length === 0) return undefined;
  return {
    words: gone.map((word) => ({ name: word.name, nodes: word.hidden })),
    isAll: selected.every(({ shown }) => shown === 0),
    groups: hidden.filter((group) => gone.some((word) => word.counts[group] > 0)),
  };
}

export interface WantedState {
  id: string;
  name: string;
  answer: AnswerId | null;
  reason: string;
  /** The ways to a state that the build does not have. */
  ways: readonly FoundWay[];
  /** The other ways to a state that the build has (decision 31). */
  more: readonly FoundWay[];
}

/** The states that the player named in "Preferences", with the ways to get them (decision 11). A preference for more than one state also gets the name of each state. */
export const wantedStates = (match: Pick<TreeMatch, "state" | "moreWays">, preferences: readonly string[]): WantedState[] =>
  preferences.flatMap((name) => statesWithName(name).map((id, _place, all) => ({ id, name: all.length === 1 ? name : `${name}: ${STATES[id]!.name}`, ...match.state(id), more: match.moreWays.state(id) })));

/** What a locked node needs: the groups of its "possible" lines. Two lines with the same needs are one entry. */
export function needsOfLock({ lines, options }: NodeAnswer): { texts: string[]; groups: readonly WayGroup[] }[] {
  const found = new Map<string, { texts: string[]; groups: readonly WayGroup[] }>();
  for (const { text, groups } of [...lines, ...options.flatMap((option) => option.lines)]) {
    if (groups.length === 0) continue;
    const key = JSON.stringify(groups);
    const before = found.get(key);
    if (before === undefined) found.set(key, { texts: [text], groups });
    else if (!before.texts.includes(text)) before.texts.push(text);
  }
  return [...found.values()];
}
