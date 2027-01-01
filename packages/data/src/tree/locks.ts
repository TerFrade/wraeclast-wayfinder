// The check of the notables and keystones that the player locked. It says if the locks can be together, and it gives no route (4.2D).
//
// A lock is the ID of the node itself ("contentId"), not of its place. A class or an ascendancy can put a different node at the same place,
// so a place would silently change its node after a change of the class. A lock whose node is not on the tree has no place.
//
// Model. The tree is a graph, and a node costs 1 point. A start, a free node and an option of a node cost 0. The main tree and the ascendancy are separate parts with their own points.
//   Distance of a lock: the lowest cost of a path from the start of its part. The game locks of other nodes do not count for it, so it can only be too low, and then "atLeast" is true.
//   "not possible": a lock has no place or no path, its distance is larger than the points, or two locks need different options of one node.
//     A node of the ascendancy can open a second start, give points or remove the need for a path. If the tree has such a node, the missing path or points give "not known yet".
//   "possible": a simple common route exists, and checkAllocation accepts it. The route starts with the start places, and it adds the path to the nearest lock again and again.
//     It is not the shortest route, so it proves only that the locks fit.
//   "not known yet": all other cases.
// The route needs one search for each lock and for each node that a lock needs first. One search is linear in the number of nodes and connections, because each cost is 0 or 1.
import { checkAllocation } from "./rules.js";
import type { TreeData } from "./schema.js";
import { passiveTree, type PassiveTree, type TreeNode } from "./tree.js";

export type LockAnswer = "possible" | "not possible" | "not known yet";

export interface TreePoints {
  passive: number;
  ascendancy: number;
}

export interface LockPlace {
  /** The ID of the lock. */
  id: number;
  name: string;
  /** null: the tree of this class and ascendancy does not have the node. */
  node: TreeNode | null;
  /** null: no place or no path. */
  distance: { points: number; atLeast: boolean; of: keyof TreePoints } | null;
}

export interface LockCheck {
  answer: LockAnswer;
  /** Empty for "possible". "locks" has the locks of this reason. */
  reasons: readonly { text: string; locks: readonly number[] }[];
  /** In the order of the locks. */
  places: readonly LockPlace[];
}

/** The player can lock only a notable or a keystone (D-137). A place without one certain node has no lock, because the lock is for the node itself. */
export const canLock = ({ kind, classNodes }: Pick<TreeNode, "kind" | "classNodes">): boolean => classNodes === undefined && (kind === "notable" || kind === "keystone");

const cost = (node: TreeNode): 0 | 1 => (node.free || node.optionOf !== undefined || node.kind === "start" || node.kind === "ascendancyStart" ? 0 : 1);

/** The cost and the previous node of each node that the search reaches from the given nodes. */
function search(tree: PassiveTree, from: Iterable<number>, open: (node: TreeNode) => boolean): Map<number, { points: number; before: number | null }> {
  const found = new Map([...from].map((id) => [id, { points: 0, before: null as number | null }]));
  const done = new Set<number>();
  let level = [...found.keys()];
  for (let points = 0; level.length > 0; points++) {
    const next: number[] = [];
    // The loop also reads the nodes with the cost 0 that it adds.
    for (const id of level) {
      if (done.has(id) || found.get(id)!.points !== points) continue;
      done.add(id);
      for (const other of tree.neighbours.get(id) ?? []) {
        const node = tree.nodes.get(other)!;
        if (node.kind === "mastery" || (node.kind === "start" && other !== tree.start) || !open(node)) continue;
        const total = points + cost(node);
        if (total >= (found.get(other)?.points ?? Infinity)) continue;
        found.set(other, { points: total, before: id });
        (total === points ? level : next).push(other);
      }
    }
    level = next;
  }
  return found;
}

const list = (names: readonly string[]): string => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

export function checkLocks(data: Pick<TreeData, "nodes" | "classes" | "ascendancies">, tree: PassiveTree, locks: Iterable<number>, points: TreePoints): LockCheck {
  const ids = [...new Set(locks)];
  const byContent = new Map([...tree.nodes.values()].map((node) => [node.contentId, node]));
  const nameOf = (id: number): string => byContent.get(id)?.name ?? [...data.nodes, ...data.classes.flatMap((one) => one.replacements), ...data.ascendancies.flatMap((one) => one.replacements)].find((one) => one.id === id)?.name ?? "An unknown passive";
  const starts = [tree.start, ...(tree.ascendancyStart === null ? [] : [tree.ascendancyStart])];
  const all = search(tree, starts, () => true);
  const withoutLocks = search(tree, starts, ({ lock }) => lock === undefined);
  const places = ids.map((id): LockPlace => {
    const node = byContent.get(id) ?? null;
    const lowest = node === null ? undefined : all.get(node.id)?.points;
    const distance = node === null || lowest === undefined ? null : { points: lowest, atLeast: withoutLocks.get(node.id)?.points !== lowest, of: node.ascendancyId === undefined ? ("passive" as const) : ("ascendancy" as const) };
    return { id, name: nameOf(id), node, distance };
  });

  const no: { text: string; locks: number[] }[] = [];
  const open: { text: string; locks: number[] }[] = [];
  const nodes = [...tree.nodes.values()];
  const otherRules = tree.otherEntries.size > 0 || nodes.some((node) => node.freesOthers || node.points === "more");
  const owner = [tree.className, data.ascendancies.find(({ id }) => id === tree.ascendancyId)?.name].filter((name) => name !== undefined).join(" / ");
  const unit = { passive: "passive points", ascendancy: "ascendancy points" } as const;
  for (const { id, name, node, distance } of places) {
    if (node === null) no.push({ text: `${name} is not on the tree of ${owner}.`, locks: [id] });
    else if (distance === null) (otherRules ? open : no).push({ text: `${name} has no path from the start.`, locks: [id] });
    else if (distance.points > points[distance.of]) (otherRules && distance.of === "passive" ? open : no).push({ text: `${name} needs at least ${distance.points} ${unit[distance.of]}, and the character has ${points[distance.of]}.`, locks: [id] });
  }

  // The nodes that the game wants before a lock, and the selected option of each node with options.
  const hosts = new Map(nodes.flatMap((node) => (node.options ?? []).map((option) => [option.id, node] as const)));
  const options = new Map<number, { option: number; lock: number; sure: boolean }>();
  const targets = new Set<number>();
  /** "sure": each node on the way to this one needs only one node. The data does not show if a node with more than one needed node needs all of them. */
  const need = (node: TreeNode, lock: number, sure: boolean): void => {
    if (targets.has(node.id)) return;
    targets.add(node.id);
    const only = sure && node.lock?.nodes.length === 1;
    for (const needed of node.lock?.nodes ?? []) {
      const host = tree.nodes.get(needed) ?? hosts.get(needed);
      if (host === undefined) continue;
      if (!tree.nodes.has(needed)) {
        const other = options.get(host.id);
        if (other !== undefined && other.option !== needed) (only && other.sure ? no : open).push({ text: `${nameOf(other.lock)} and ${nameOf(lock)} need different options of ${host.name}, and it can have only one.`, locks: [other.lock, lock] });
        else options.set(host.id, { option: needed, lock, sure: only });
      }
      need(host, lock, only);
    }
  };
  for (const { id, node } of places) if (node !== null) need(node, id, true);
  if (no.length > 0) return { answer: "not possible", reasons: no, places };
  if (open.length > 0) return { answer: "not known yet", reasons: open, places };

  const taken = new Set(starts);
  const isOpen = ({ id, lock }: TreeNode): boolean => taken.has(id) || (lock?.nodes ?? []).every((needed) => taken.has(needed) || (hosts.has(needed) && options.get(hosts.get(needed)!.id)?.option === needed && taken.has(hosts.get(needed)!.id)));
  const waiting = new Set([...targets].filter((id) => !taken.has(id)));
  while (waiting.size > 0) {
    const found = search(tree, taken, isOpen);
    const nearest = [...waiting].filter((id) => found.has(id)).sort((a, b) => found.get(a)!.points - found.get(b)!.points || a - b)[0];
    if (nearest === undefined) {
      const left = places.filter(({ node }) => node !== null && waiting.has(node.id));
      return { answer: "not known yet", reasons: [{ text: `The tool found no simple route to ${list(left.map(({ name }) => name))}.`, locks: left.map(({ id }) => id) }], places };
    }
    for (let id: number | null = nearest; id !== null; id = found.get(id)!.before) {
      taken.add(id);
      waiting.delete(id);
    }
  }
  const { answer, reasons } = checkAllocation(tree, { nodes: taken, options: new Map([...options].filter(([host]) => taken.has(host)).map(([host, { option }]) => [host, option])), passivePoints: points.passive, ascendancyPoints: points.ascendancy });
  if (answer === "yes") return { answer: "possible", reasons: [], places };
  // The simple route is not the shortest one. Thus a "no" for it is not a "no" for the locks.
  return { answer: "not known yet", reasons: reasons.map(({ text }) => ({ text: answer === "no" ? `The tool tried only a simple route. ${text}` : text, locks: ids })), places };
}

/** The result of the lock check for one class, if the player did not select a class. */
export interface ClassLocks {
  className: string;
  answer: LockAnswer;
  /** The ascendancies that have this answer, if the class without an ascendancy has a different one. Then the locks need an ascendancy. */
  ascendancies: readonly string[];
}

/**
 * Checks the locks for one class (decision 24). The class can also have one of its ascendancies, because a lock can be a node of an ascendancy.
 *   "possible": the class has all locks, without an ascendancy or with one of "ascendancies".
 *   "not possible": this is the answer without an ascendancy and with each ascendancy.
 *   "not known yet": all other cases.
 * It is one check for each ascendancy, so a page asks for one class at a time.
 */
export function classLocks(data: TreeData, className: string, locks: readonly number[], points: TreePoints): ClassLocks {
  const answerOf = (ascendancyId: string | null): LockAnswer => checkLocks(data, passiveTree(data, className, ascendancyId), locks, points).answer;
  const alone = answerOf(null);
  if (alone === "possible") return { className, answer: alone, ascendancies: [] };
  const all = data.ascendancies.filter((one) => one.className === className).map(({ id, name }) => ({ name, answer: answerOf(id) }));
  const answer = (["possible", "not known yet", "not possible"] as const).find((one) => one === alone || all.some((other) => other.answer === one))!;
  return { className, answer, ascendancies: answer === alone ? [] : all.filter((one) => one.answer === answer).map(({ name }) => name) };
}
