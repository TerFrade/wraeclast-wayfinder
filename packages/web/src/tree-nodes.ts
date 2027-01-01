// Finds the nodes of the passive tree: at a position of the view, and by text. It also gives the texts and the place of the information. It draws nothing.
import type { SharedTree, TreeNode } from "../../data/src/tree/tree.js";
import { treePosition, type TreeCamera, type ViewSize } from "./tree-camera.js";

export type NodeShape = "small" | "notable" | "keystone" | "jewel";

/** undefined: a start place or a mastery picture. The player cannot get them, so the page gives no information for them. */
export function shapeOf({ kind }: TreeNode): NodeShape | undefined {
  if (kind === "start" || kind === "ascendancyStart" || kind === "mastery") return undefined;
  return kind === "attribute" ? "small" : kind;
}

export const playerNodes = (tree: SharedTree): TreeNode[] => [...tree.nodes.values()].filter((node) => shapeOf(node) !== undefined);

/** The distance from the middle to the edge of the art, in tree units. */
const RADIUS: Readonly<Record<NodeShape, number>> = { small: 51, notable: 76, keystone: 109, jewel: 76 };
export const radiusOf = (node: TreeNode): number => RADIUS[shapeOf(node) ?? "small"];

/** A node is easy to find at a small zoom, because the pointer can be this far from its middle, in CSS pixels. */
export const REACH = { mouse: 8, touch: 18 } as const;

/**
 * The node at a point of the view. nodes must have only the nodes of the player.
 * When more than one node is near, it is the node with the smallest distance for its size. Thus a point on the art of one node finds that node.
 */
export function nodeAt(nodes: readonly TreeNode[], camera: TreeCamera, size: ViewSize, point: { x: number; y: number }, reach: number): TreeNode | undefined {
  const at = treePosition(camera, size, point);
  let best: { node: TreeNode; part: number } | undefined;
  for (const node of nodes) {
    const radius = radiusOf(node);
    const distance = Math.hypot(node.x - at.x, node.y - at.y);
    if (distance <= Math.max(radius, reach / camera.zoom) && (best === undefined || distance / radius < best.part)) best = { node, part: distance / radius };
  }
  return best?.node;
}

const KIND_NAMES: Readonly<Record<NodeShape | "attribute", string>> = {
  small: "Small passive",
  attribute: "Attribute passive",
  notable: "Notable",
  keystone: "Keystone",
  jewel: "Jewel socket",
};

/** One of the nodes at a place that depends on the class (decision 24). */
export interface PlaceVariant extends Pick<TreeNode, "name" | "stats" | "kind"> {
  contentIds: readonly number[];
  classes: readonly string[];
}

/** The different nodes at a place without a certain node. Classes with a node of the same text are one entry. It is empty for each other node. */
export function variantsOf({ classNodes = [] }: Pick<TreeNode, "classNodes">): PlaceVariant[] {
  const found = new Map<string, PlaceVariant & { contentIds: number[]; classes: string[] }>();
  for (const { contentId, name, stats, kind, classes } of classNodes) {
    const key = JSON.stringify([name, stats, kind]);
    const same = found.get(key);
    if (same === undefined) found.set(key, { name, stats, kind, contentIds: [contentId], classes: [...classes] });
    else {
      same.contentIds.push(contentId);
      same.classes.push(...classes);
    }
  }
  return [...found.values()];
}

export function kindName(tree: SharedTree, node: TreeNode): string {
  if (node.classNodes !== undefined) return `${[...new Set(node.classNodes.map(({ kind }) => KIND_NAMES[kind as keyof typeof KIND_NAMES]))].join(" or ")}, depends on the class`;
  if (node.optionOf !== undefined) return `Option of ${nameOf(tree, node.optionOf)}`;
  const name = KIND_NAMES[node.kind as keyof typeof KIND_NAMES];
  return node.ascendancyId === undefined ? name : `Ascendancy ${name.toLowerCase()}`;
}

/** A lock can name a node, or an option of a node. */
function nameOf(tree: SharedTree, id: number): string {
  const node = tree.nodes.get(id);
  if (node !== undefined) return node.name;
  for (const parent of tree.nodes.values()) {
    const option = parent.options?.find((one) => one.id === id);
    if (option !== undefined) return `${option.name} (option of ${parent.name})`;
  }
  return "a node that is not on this tree";
}

/** undefined: the node has no lock. */
export function lockText(tree: SharedTree, { lock }: TreeNode): string | undefined {
  if (lock === undefined) return undefined;
  const names = lock.nodes.map((id) => nameOf(tree, id));
  if (names.length === 1) return `It needs this node: ${names[0]}.`;
  return `The data names these nodes for the lock: ${names.join(", ")}. It does not show if one or all of them are necessary.`;
}

/** The options are a part of the node, or they are nodes near it. */
export const optionsOf = (tree: SharedTree, node: TreeNode): readonly { id: number; name: string; stats: readonly string[] }[] =>
  node.options ?? [...tree.nodes.values()].filter(({ optionOf }) => optionOf === node.id);

/** A selection in the list. It is valid only while the tree has the same node object. Each change of the tree makes new nodes, so it removes the selection. */
export const validSelection = <T extends { node: TreeNode }>(tree: SharedTree, selection: T | undefined): T | undefined =>
  selection !== undefined && tree.nodes.get(selection.node.id) === selection.node ? selection : undefined;

/** A click on a different node removes the selection. Its ring would else stay on a node that is not in the information. */
export const selectionAfterClick = <T extends { node: TreeNode }>(selection: T | undefined, clicked: TreeNode): T | undefined => (selection?.node === clicked ? selection : undefined);

export interface TreeResult {
  node: TreeNode;
  /** The game text with the searched text. Not given: the name has it. */
  text?: string;
}

/** The same text without accents, capital letters and extra spaces. A player can write "morrigan" for "Mórrigan". */
const searchable = (text: string): string => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replaceAll("’", "'").replace(/\s+/g, " ").trim();

const SHAPE_ORDER: readonly NodeShape[] = ["keystone", "notable", "jewel", "small"];

/** The nodes with the text in the name, the game text or an option. The names come first. undefined: the field is empty. */
export function searchNodes(tree: SharedTree, text: string): TreeResult[] | undefined {
  const searched = searchable(text);
  if (searched === "") return undefined;
  const found: (TreeResult & { order: number })[] = [];
  for (const node of playerNodes(tree)) {
    const variants = variantsOf(node);
    const names = (variants.length === 0 ? [node] : variants).map((one) => searchable(one.name));
    const shape = SHAPE_ORDER.indexOf(shapeOf(node)!);
    if (names.some((name) => name.includes(searched))) {
      found.push({ node, order: (names.includes(searched) ? 0 : names.some((name) => name.startsWith(searched)) ? 10 : 20) + shape });
      continue;
    }
    const texts = [...node.stats, ...variants.flatMap(({ stats }) => stats), ...(node.options ?? []).flatMap((option) => [option.name, ...option.stats.map((stat) => `${option.name}: ${stat}`)])];
    const match = texts.find((one) => searchable(one).includes(searched));
    if (match !== undefined) found.push({ node, text: match, order: 30 + shape });
  }
  return found
    .sort((a, b) => a.order - b.order || a.node.name.localeCompare(b.node.name, "en") || a.node.id - b.node.id)
    .map(({ node, text: match }) => (match === undefined ? { node } : { node, text: match }));
}

const BOX_SPACE = 8;
/** The height of the row with the zoom buttons at the bottom of the view. */
const BUTTON_ROW = 56;

/** The smallest height of the information, for three lines. */
const SMALLEST_BOX = 90;

/**
 * The left top corner of the information, in CSS pixels. It is beside, above or below the node if there is space, and always inside the free part of the view.
 * canScroll: the player can scroll the information. If there is not enough space, it is then lower, so that it does not cover the node.
 */
export function boxPlace(node: { x: number; y: number; radius: number }, box: ViewSize, view: ViewSize, canScroll = false): { x: number; y: number; height?: number } {
  const left = (view.covered ?? 0) + BOX_SPACE;
  const [right, bottom] = [view.width - BOX_SPACE - box.width, view.height - BUTTON_ROW - BOX_SPACE - box.height];
  const inside = (x: number, y: number) => ({ x: Math.max(left, Math.min(x, right)), y: Math.max(BOX_SPACE, Math.min(y, bottom)) });
  const away = node.radius + BOX_SPACE;
  const middle = { x: node.x - box.width / 2, y: node.y - box.height / 2 };
  if (node.x + away <= right) return inside(node.x + away, middle.y);
  if (node.x - away - box.width >= left) return inside(node.x - away - box.width, middle.y);
  if (node.y - away - box.height >= BOX_SPACE) return inside(middle.x, node.y - away - box.height);
  if (node.y + away <= bottom || !canScroll) return inside(middle.x, node.y + away);
  const above = node.y - away - BOX_SPACE;
  const below = bottom + box.height - node.y - away;
  const height = Math.max(above, below);
  // The node is at the edge of a very low view.
  if (height < SMALLEST_BOX) return inside(middle.x, node.y + away);
  return { x: inside(middle.x, 0).x, y: above > below ? BOX_SPACE : node.y + away, height };
}
