// Makes the tree of one class and one ascendancy from the page file: the replacements, the visible nodes, the connections and the lines. It also makes the tree that all classes share.
// It has no file access, so the page and a Web Worker can use it.
import type { TreeData, TreeDataNode, TreeReplacement } from "./schema.js";

export interface TreeNode extends TreeDataNode {
  /** The ID of the replacement, or the same as "id". The field "id" is always the ID of the place. */
  contentId: number;
  /** Only on a tree without a class: the classes have different nodes at this place. The fields of the node then have only what all of them have, and "stats" is empty. */
  classNodes?: readonly ClassNode[];
}

/** One of the nodes at a place that depends on the class. */
export interface ClassNode extends Pick<TreeDataNode, "name" | "stats" | "kind"> {
  contentId: number;
  classes: readonly string[];
}

export interface TreeArc {
  x: number;
  y: number;
  radius: number;
  /** The angles in radians. The line goes from the first to the second angle, and "end" is the larger one. */
  start: number;
  end: number;
}

export interface TreeLine {
  from: TreeNode;
  to: TreeNode;
  /** Not given: the line is straight. */
  arc?: TreeArc;
}

/** The parts of a tree that the page draws. The rules of a character need a PassiveTree. */
export interface SharedTree {
  nodes: ReadonlyMap<number, TreeNode>;
  /** The connections inside the main tree and inside the ascendancy. */
  neighbours: ReadonlyMap<number, readonly number[]>;
  /** The connections from an ascendancy node to the main tree (Path Seeker): the key is the node in the main tree. */
  otherEntries: ReadonlyMap<number, readonly number[]>;
  /** The lines that the page draws. */
  lines: readonly TreeLine[];
  bounds: { left: number; top: number; right: number; bottom: number };
}

export interface PassiveTree extends SharedTree {
  className: string;
  ascendancyId: string | null;
  start: number;
  /** null: no ascendancy is selected. */
  ascendancyStart: number | null;
}

const FULL_TURN = 2 * Math.PI;

/**
 * The arc between two points, on the short side of the circle.
 * The line from 31517 to 11722 is a half circle, so it has no short side, and the data gives no side. The side of this line is not known.
 */
function arcBetween(from: { x: number; y: number }, to: { x: number; y: number }, [x, y]: readonly [number, number]): TreeArc {
  const first = Math.atan2(from.y - y, from.x - x);
  const second = Math.atan2(to.y - y, to.x - x);
  const turn = (((second - first) % FULL_TURN) + FULL_TURN) % FULL_TURN;
  const [start, sweep] = turn <= Math.PI ? [first, turn] : [second, FULL_TURN - turn];
  return { x, y, radius: Math.hypot(from.x - x, from.y - y), start, end: start + sweep };
}

function boundsOf(points: Iterable<{ x: number; y: number }>): SharedTree["bounds"] {
  const bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const { x, y } of points) {
    bounds.left = Math.min(bounds.left, x);
    bounds.right = Math.max(bounds.right, x);
    bounds.top = Math.min(bounds.top, y);
    bounds.bottom = Math.max(bounds.bottom, y);
  }
  return bounds;
}

/** Throws for a class or an ascendancy that the data does not have. */
export function passiveTree(data: TreeData, className: string, ascendancyId: string | null): PassiveTree {
  const ownClass = data.classes.find(({ name }) => name === className);
  if (ownClass === undefined) throw new Error(`The passive tree has no class with the name "${className}".`);
  const ascendancy = ascendancyId === null ? undefined : data.ascendancies.find(({ id }) => id === ascendancyId);
  if (ascendancyId !== null && ascendancy?.className !== className) throw new Error(`The class ${className} has no ascendancy with the ID "${ascendancyId}" in the passive tree.`);

  const visible = data.nodes.filter(({ ascendancyId: owner, lock }) =>
    (owner === undefined || owner === ascendancy?.nodesOf) && (lock?.ascendancyId === undefined || lock.ascendancyId === ascendancyId));
  const replacements = new Map<number, TreeReplacement>([...ownClass.replacements, ...(ascendancy?.replacements ?? [])].map((one) => [one.place, one]));
  // The ascendancies are far from the main tree in the data. The middle of the selected one moves to the middle of the main tree.
  const own = boundsOf(visible.filter(({ ascendancyId: owner }) => owner !== undefined));
  const move = ascendancy === undefined ? { x: 0, y: 0 } : { x: (own.left + own.right) / 2, y: (own.top + own.bottom) / 2 };
  const nodes = new Map(visible.map((node): [number, TreeNode] => {
    const { place: _place, id: contentId, ...content } = replacements.get(node.id) ?? { place: node.id, id: node.id };
    const at = node.ascendancyId === undefined ? { x: node.x, y: node.y } : { x: node.x - move.x, y: node.y - move.y };
    return [node.id, { ...node, ...content, ...at, contentId }];
  }));

  const ascendancyStart = [...nodes.values()].find(({ kind }) => kind === "ascendancyStart")?.id ?? null;
  return { className, ascendancyId, start: ownClass.start, ascendancyStart, ...connected(data, nodes, move) };
}

/**
 * The main tree without a class (decision 24). It has no start, so no rule can use it.
 * A place where at least one class has a different node has all of these nodes. The tree does not select one of them.
 */
export function sharedTree(data: TreeData): SharedTree {
  const replaced = new Map<number, Map<string, TreeReplacement>>();
  for (const { name, replacements } of data.classes)
    for (const one of replacements) replaced.set(one.place, (replaced.get(one.place) ?? new Map<string, TreeReplacement>()).set(name, one));
  const nodes = new Map(data.nodes.filter(({ ascendancyId, lock }) => ascendancyId === undefined && lock?.ascendancyId === undefined).map((node): [number, TreeNode] => {
    const others = replaced.get(node.id);
    if (others === undefined) return [node.id, { ...node, contentId: node.id }];
    const found = new Map<number, ClassNode & { icon?: number | undefined; classes: string[] }>();
    for (const { name } of data.classes) {
      const { id, name: title, stats, kind, icon } = others.get(name) ?? node;
      const known = found.get(id);
      if (known === undefined) found.set(id, { contentId: id, name: title, stats, kind, icon, classes: [name] });
      else known.classes.push(name);
    }
    const all = [...found.values()];
    const [first] = all;
    const same = (key: "kind" | "icon"): boolean => all.every((one) => one[key] === first![key]);
    const { icon: _icon, options: _options, ...place } = node;
    return [node.id, {
      ...place,
      name: [...new Set(all.map((one) => one.name))].join(" or "),
      stats: [],
      kind: same("kind") ? first!.kind : "small",
      ...(same("icon") && first!.icon !== undefined ? { icon: first!.icon } : {}),
      contentId: node.id,
      classNodes: all.map(({ icon: _own, ...one }) => one),
    }];
  }));
  return connected(data, nodes, { x: 0, y: 0 });
}

/** The connections and the lines between the nodes. "move": how far the ascendancy moved. */
function connected(data: TreeData, nodes: ReadonlyMap<number, TreeNode>, move: { x: number; y: number }): SharedTree {
  const neighbours = new Map([...nodes.keys()].map((id): [number, number[]] => [id, []]));
  const otherEntries = new Map<number, number[]>();
  const lines: TreeLine[] = [];
  for (const { from: fromId, to: toId, centre, hidden } of data.links) {
    const from = nodes.get(fromId);
    const to = nodes.get(toId);
    if (from === undefined || to === undefined) continue;
    if (from.ascendancyId === to.ascendancyId) {
      neighbours.get(fromId)!.push(toId);
      neighbours.get(toId)!.push(fromId);
    } else {
      const [main, other] = from.ascendancyId === undefined ? [fromId, toId] : [toId, fromId];
      otherEntries.set(main, [...(otherEntries.get(main) ?? []), other]);
    }
    if (hidden) continue;
    const moved = from.ascendancyId === undefined ? centre : centre && ([centre[0] - move.x, centre[1] - move.y] as const);
    lines.push({ from, to, ...(moved === undefined ? {} : { arc: arcBetween(from, to, moved) }) });
  }
  return { nodes, neighbours, otherEntries, lines, bounds: boundsOf(nodes.values()) };
}
