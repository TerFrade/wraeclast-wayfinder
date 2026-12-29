// The rules of the passive tree. checkAllocation says if a character can have a set of nodes.
//
// Model. The tree is a graph with two separate parts: the main tree and the selected ascendancy. S is the set of allocated places.
// S is valid when each of these is true:
//   1. Each place of S is a node of this class and ascendancy. It is not a mastery picture. It is not the start place of another class,
//      if no allocated node opens that place.
//   2. In each part, each place of S has a path to the start of that part, and all nodes of the path are in S.
//   3. An order exists that adds the nodes one at a time: each node connects to an earlier node, and its lock is open before the character takes it.
//      A lock is open when all nodes or options that it names are there.
//   4. The number of nodes in each part is not larger than the number of points. A start and a free node cost nothing.
// A breadth-first search from each start answers 2. For 3, a set grows from the starts and takes each node that it can take. A new node never closes a lock,
// so the sequence of the growth does not change its result. When the growth stops before all nodes are in the set, no order exists.
// The time is linear in the number of nodes and connections of S, and the growth also looks at the waiting locked nodes for each new node.
//
// A set that needs an order that does not exist gives "not known": the data does not show if one named node opens a lock,
// or if the character can take the named nodes on a different route and refund that route.
//
// "not known" is an answer of its own. The data does not settle some cases, and the function does not guess. A "no" is stronger than a "not known".
import type { PassiveTree, TreeNode } from "./tree.js";

export type RuleAnswer = "yes" | "no" | "not known";

export interface Allocation {
  /** The IDs of the places, not of the replacements. The start places are not necessary. */
  nodes: Iterable<number>;
  /** The selected option of a node with options. The key is the ID of the node. */
  options?: ReadonlyMap<number, number>;
  passivePoints: number;
  ascendancyPoints: number;
}

export interface RuleReason {
  answer: "no" | "not known";
  text: string;
  /** The nodes of this reason. */
  nodes: readonly number[];
}

export interface AllocationCheck {
  answer: RuleAnswer;
  /** Empty for "yes". */
  reasons: readonly RuleReason[];
}

/** All nodes that connect to the start through the given nodes. The start is always in the result. */
export function reachableFrom(neighbours: PassiveTree["neighbours"], start: number, allowed: { has(id: number): boolean }): Set<number> {
  const reached = new Set([start]);
  // A Set gives also the values that the loop adds.
  for (const id of reached) for (const next of neighbours.get(id) ?? []) if (allowed.has(next)) reached.add(next);
  return reached;
}

const isStart = ({ kind }: TreeNode): boolean => kind === "start" || kind === "ascendancyStart";

function checkPoints(points: number, name: string): void {
  if (!Number.isInteger(points) || points < 0) throw new Error(`The number of ${name} ${points} is not a whole number from 0.`);
}

/** Checks one allocation. It throws only for a number of points that is not valid. */
export function checkAllocation(tree: PassiveTree, { nodes: places, options = new Map(), passivePoints, ascendancyPoints }: Allocation): AllocationCheck {
  checkPoints(passivePoints, "passive points");
  checkPoints(ascendancyPoints, "ascendancy points");
  const reasons: RuleReason[] = [];
  const add = (answer: RuleReason["answer"], text: string, nodes: readonly number[]): void => void reasons.push({ answer, text, nodes });

  // 1. The nodes and the options.
  const allocated = new Map<number, TreeNode>();
  const otherStarts: TreeNode[] = [];
  for (const id of new Set(places)) {
    const node = tree.nodes.get(id);
    if (node === undefined) add("no", `The tree of this class and ascendancy does not have the node ${id}.`, [id]);
    else if (node.kind === "mastery") add("no", `${node.name} is only a picture.`, [id]);
    else if (node.kind === "start" && id !== tree.start) otherStarts.push(node);
    else allocated.set(id, node);
  }
  const hasEntry = (id: number): boolean => tree.otherEntries.get(id)?.some((entry) => allocated.has(entry)) ?? false;
  for (const node of otherStarts) {
    if (tree.neighbours.get(node.id)!.some(hasEntry)) {
      allocated.set(node.id, node);
      add("not known", `An allocated node opens the start place ${node.id} of another class. The rules do not support it.`, [node.id]);
    } else add("no", `The node ${node.id} is the start place of another class.`, [node.id]);
  }
  for (const [id, option] of options) {
    const node = allocated.get(id);
    if (node === undefined) add("no", `The node ${id} has a selected option, but it is not allocated.`, [id]);
    else if (!node.options?.some((one) => one.id === option)) add("no", `${node.name} does not have the option ${option}.`, [id]);
  }

  // 2. The connections.
  const separate = new Set([...allocated.keys()]);
  for (const start of [tree.start, tree.ascendancyStart]) if (start !== null) for (const id of reachableFrom(tree.neighbours, start, allocated)) separate.delete(id);
  const connected = new Set([...allocated.keys()].filter((id) => !separate.has(id)));
  const freesOthers = [...allocated.values()].some((node) => node.freesOthers) && [...allocated.values()].some(({ kind }) => kind === "keystone");
  while (separate.size > 0) {
    const first = separate.values().next().value!;
    const group = [...reachableFrom(tree.neighbours, first, allocated)];
    for (const id of group) separate.delete(id);
    const names = group.length === 1 ? allocated.get(first)!.name : `A group of ${group.length} nodes with ${allocated.get(first)!.name}`;
    const inMainTree = allocated.get(first)!.ascendancyId === undefined;
    // An allocated start place of another class is here only if an allocated node opens it.
    if (inMainTree && group.some((id) => hasEntry(id) || allocated.get(id)!.kind === "start")) {
      add("not known", `${names} connects only to the second start place. The rules do not support it.`, group);
    } else if (inMainTree && freesOthers && group.some((id) => allocated.get(id)!.kind !== "keystone")) {
      add("not known", `${names} has no connection to the start. An allocated node can remove this need. The rules do not support it.`, group);
    } else add("no", `${names} has no connection to the start through allocated nodes.`, group);
  }

  // 3. The locks.
  const optionHosts = new Map<number, TreeNode>();
  for (const node of tree.nodes.values()) for (const { id } of node.options ?? []) optionHosts.set(id, node);
  /** The place that a lock needs: the node, or the node that has the option. */
  const placeOf = (id: number): number => (tree.nodes.has(id) ? id : (optionHosts.get(id)?.id ?? id));
  const lockState = (id: number): RuleAnswer => {
    const host = tree.nodes.has(id) ? undefined : optionHosts.get(id);
    if (host === undefined) return allocated.has(id) ? "yes" : "no";
    if (!allocated.has(host.id)) return "no";
    const option = options.get(host.id);
    return option === undefined ? "not known" : option === id ? "yes" : "no";
  };
  for (const [id, { name, lock }] of allocated) {
    if (lock === undefined) continue;
    const states = lock.nodes.map(lockState);
    if (states.every((state) => state === "yes")) continue;
    if (states.every((state) => state === "no")) add("no", `${name} is locked.`, [id]);
    else if (lock.nodes.length > 1) add("not known", `${name} needs more than one node, and only a part of them is allocated. The data does not show if it needs all of them.`, [id]);
    else add("not known", `${name} needs one option of a node, and no option is selected.`, [id]);
  }

  // The order. The checks above have a reason for each place that is not allocated or not connected, so the growth does not wait for it.
  const grown = new Set([tree.start, ...(tree.ascendancyStart === null ? [] : [tree.ascendancyStart])]);
  const waiting = new Set<number>();
  // A Set gives also the values that the loop adds.
  for (const id of grown) {
    for (const next of tree.neighbours.get(id)!) if (connected.has(next) && !grown.has(next)) waiting.add(next);
    for (const next of waiting) {
      if (!(allocated.get(next)!.lock?.nodes ?? []).every((needed) => grown.has(placeOf(needed)) || !connected.has(placeOf(needed)))) continue;
      waiting.delete(next);
      grown.add(next);
    }
  }
  for (const id of waiting) add("not known", `The character must take ${allocated.get(id)!.name} before the nodes that open its lock. The data does not show if one of them is enough, or if a different route and a refund are possible.`, [id]);

  // The options that are nodes, and the free nodes of one node. The data does not give the permitted number.
  const together = new Map<number, number[]>();
  for (const [id, { optionOf }] of allocated) if (optionOf !== undefined) together.set(optionOf, [...(together.get(optionOf) ?? []), id]);
  for (const [parent, ids] of together) if (ids.length > 1) add("not known", `${tree.nodes.get(parent)?.name ?? parent} has more than one allocated option. The data does not show if this is possible.`, ids);
  for (const [id, { name }] of allocated) {
    const free = tree.neighbours.get(id)!.filter((other) => allocated.get(other)?.free);
    if (free.length > 1) add("not known", `${name} has more than one allocated free node. The rules do not check how many of them can be free.`, free);
  }

  // 4. The points.
  const costly = [...allocated.values()].filter((node) => !isStart(node) && !node.free);
  const changes = (points: TreeNode["points"]): number[] => [...allocated.values()].filter((node) => node.points === points).map(({ id }) => id);
  const more = changes("more");
  const main = costly.filter(({ ascendancyId }) => ascendancyId === undefined).length;
  if (main > passivePoints) {
    const text = `The tree needs ${main} passive points, and the character has ${passivePoints}.`;
    if (more.length > 0) add("not known", `${text} An allocated node gives more points. The rules do not count them.`, more);
    else add("no", text, []);
  }
  const weaponSet = changes("weaponSet");
  if (main > 0 && weaponSet.length > 0) add("not known", "An allocated node changes passive points to weapon set points. The rules do not support it.", weaponSet);
  const inAscendancy = costly.filter(({ ascendancyId }) => ascendancyId !== undefined);
  // COMMUNITY EVIDENCE (Path of Building, PassiveSpec.lua at cce19dded): an option of a node costs no ascendancy point. The official data does not say it.
  const withoutOptions = inAscendancy.filter(({ optionOf }) => optionOf === undefined).length;
  if (withoutOptions > ascendancyPoints) add("no", `The ascendancy needs ${withoutOptions} points, and the character has ${ascendancyPoints}.`, []);
  else if (inAscendancy.length > ascendancyPoints) add("not known", "The data does not show if an option costs an ascendancy point.", inAscendancy.filter(({ optionOf }) => optionOf !== undefined).map(({ id }) => id));

  return { answer: reasons.some(({ answer }) => answer === "no") ? "no" : reasons.length > 0 ? "not known" : "yes", reasons };
}
