// Draws the passive tree on a canvas. It draws only the parts in the view. tree-picture.ts calls it for a prepared picture, not for each movement.
import type { ArtFrame, TreeData, TreePicture } from "../../data/src/tree/schema.js";
import type { SharedTree, TreeLine, TreeNode } from "../../data/src/tree/tree.js";
import type { TreeCamera, ViewSize } from "./tree-camera.js";
import { playerNodes, radiusOf, shapeOf, type NodeShape } from "./tree-nodes.js";

export type TreeImages = ReadonlyMap<string, CanvasImageSource>;

interface Sprite {
  file: string;
  frame: ArtFrame;
  /** The position of the left top corner, in tree units. */
  x: number;
  y: number;
  width: number;
  height: number;
}

interface SceneLine {
  line: TreeLine;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface SceneNode {
  id: number;
  x: number;
  y: number;
  sprites: readonly Sprite[];
}

/** One path of dots for each kind of node. */
type Dots = readonly { colour: string; path: Path2D }[];

/** The parts of a tree, ready to draw. It does not change when the view moves. */
export interface TreeScene {
  /** From the back to the front. The lines are between the pictures and the circle. */
  picture: Sprite | undefined;
  circle: Sprite;
  masteries: readonly SceneNode[];
  mainLines: readonly SceneLine[];
  ascendancyLines: readonly SceneLine[];
  nodes: readonly SceneNode[];
  /** For a small zoom: all lines in one path, and the dots. */
  allMainLines: Path2D;
  allAscendancyLines: Path2D;
  dots: Dots;
}

export interface Ring {
  x: number;
  y: number;
  radius: number;
}

/** The nodes that the page marks: the results of the search, or the nodes that help the build. The page dims the other nodes. */
export interface TreeMarks {
  /** undefined: only rings, and no node is dim. */
  ids: ReadonlySet<number> | undefined;
  dots: Dots;
  /** A marked node has a ring around it, so that the mark is not only a difference of colour. After a selection in a search, only the selected node has a ring. */
  rings: readonly Ring[];
  /** Only for the nodes that help the build: the nodes with a weaker mark. The rings are then only on the art, because more than 1,000 rings hide a small tree. */
  weak?: { dots: Dots; rings: readonly Ring[] };
  /** The nodes that the player locked. */
  locked: readonly Ring[];
  /** The picture from ringArt(). */
  art: CanvasImageSource;
}

/** Below this number of CSS pixels for each tree unit, a small node has less than 8 pixels. The page then draws dots in place of the art. */
export const DETAIL_ZOOM = 0.08;
const LINE_WIDTH = 9;
const LINE_COLOUR = "#6b6252";
const BACKGROUND_COLOUR = "#110f0a";
/** The largest distance from the middle of a node to the edge of its art, in tree units. */
const NODE_EDGE = 120;
const MASTERY_EDGE = 250;
const RING_COLOUR = "#80d8c4";
/** The smallest radius and width of a ring in CSS pixels, so that it is clear at a small zoom. */
const RING_RADIUS = 7;
const RING_WIDTH = 2.5;
const SELECTED_COLOUR = "#f0bf78";
const SELECTED_RADIUS = 13;
const SELECTED_WIDTH = 4;
/** The ring of a selected node, as a part of the radius of the node. */
const SELECTED_SIZE = 1.4;
const LOCKED_COLOUR = "#fff1d6";
const LOCKED_RADIUS = 9;
const LOCKED_WIDTH = 3;
const LOCKED_SIZE = 1.2;
/** The rings of the nodes that help the build. */
const ANSWER_WIDTH = 1.5;
/** How clear a weaker mark is. */
const WEAK = 0.5;
/** How much of a node stays visible when it is not a result. */
const DIMMED = 0.3;

const DOTS: Readonly<Record<NodeShape, { radius: number; colour: string }>> = {
  small: { radius: 34, colour: "#8d8470" },
  notable: { radius: 62, colour: "#c2a566" },
  keystone: { radius: 92, colour: "#ebd3a2" },
  jewel: { radius: 62, colour: "#80a8c8" },
};

/** ownColour: one colour for all kinds. */
const dotsOf = (nodes: readonly TreeNode[], ownColour?: string): Dots =>
  Object.entries(DOTS).map(([shape, { radius, colour }]) => {
    const path = new Path2D();
    for (const node of nodes) {
      // The middle of an ascendancy has a small dot.
      if ((shapeOf(node) ?? "small") !== shape) continue;
      path.moveTo(node.x + radius, node.y);
      path.arc(node.x, node.y, radius, 0, 2 * Math.PI);
    }
    return { colour: ownColour ?? colour, path };
  });

const ringOf = (node: TreeNode, size: number): Ring => ({ x: node.x, y: node.y, radius: radiusOf(node) * size });

/** The ring of a selected node at a zoom, in tree units. Its dark edge has the double width. */
const selectedRing = (radius: number, zoom: number) => ({ radius: Math.max(radius, SELECTED_RADIUS / zoom), width: Math.max(2 * LINE_WIDTH, SELECTED_WIDTH / zoom) });

/** The distance from the middle of a selected node to the outer side of its ring, in CSS pixels. */
export function selectedReach(node: TreeNode, zoom: number): number {
  const { radius, width } = selectedRing(ringOf(node, SELECTED_SIZE).radius, zoom);
  return (radius + width) * zoom;
}

/** The ring of the selected node. It is not a part of the marks, so a new selection does not change the prepared picture of the answers. */
export const selectedMark = (node: TreeNode): Ring => ringOf(node, SELECTED_SIZE);

export const treeMarks = (results: readonly TreeNode[], hasSelected: boolean, art: CanvasImageSource, locked: readonly TreeNode[] = []): TreeMarks => ({
  ids: new Set(results.map(({ id }) => id)),
  dots: dotsOf(results),
  rings: hasSelected ? [] : results.map((node) => ringOf(node, 1.2)),
  locked: locked.map((node) => ringOf(node, LOCKED_SIZE)),
  art,
});

/** The marks without a search and without an answer to show: only the locked nodes have a ring. */
export const ringMarks = (art: CanvasImageSource, locked: readonly TreeNode[]): TreeMarks => ({ ...treeMarks([], false, art, locked), ids: undefined });

/** The marks without a search. The nodes that work have a clear mark, and the nodes that work sometimes or with one more thing have a weaker mark. */
export const answerMarks = (clear: readonly TreeNode[], weak: readonly TreeNode[], art: CanvasImageSource, locked: readonly TreeNode[] = []): TreeMarks => ({
  ...treeMarks([], false, art, locked),
  ids: new Set([...clear, ...weak].map(({ id }) => id)),
  dots: dotsOf(clear, RING_COLOUR),
  rings: clear.map((node) => ringOf(node, 1.2)),
  weak: { dots: dotsOf(weak, RING_COLOUR), rings: weak.map((node) => ringOf(node, 1.2)) },
});

/** The rings in the picture. Each number is the width of the line for a radius of 1. */
const RING_LINES = [0.36, 0.28, 0.22, 0.17, 0.13, 0.1, 0.07] as const;
/** The width and height of one ring in the picture, in pixels. The largest ring is then sharp with 2 screen pixels for each CSS pixel. */
const RING_CELL = 288;
const ringRadius = (line: number): number => (RING_CELL / 2 - 2) / (1 + line / 2);

/**
 * The picture with the rings. A search can have more than 1,500 results.
 * The browser copies a part of a picture for each result, the same as for the icons. It does not have to make and fill a new path with all circles for each drawing.
 */
export function ringArt(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = RING_CELL * RING_LINES.length;
  canvas.height = RING_CELL;
  const context = canvas.getContext("2d")!;
  context.strokeStyle = RING_COLOUR;
  RING_LINES.forEach((line, index) => {
    const radius = ringRadius(line);
    context.lineWidth = line * radius;
    context.beginPath();
    context.arc((index + 0.5) * RING_CELL, RING_CELL / 2, radius, 0, 2 * Math.PI);
    context.stroke();
  });
  return canvas;
}

/** The ring in the picture with the nearest width of the line. */
function ringIndex(line: number): number {
  let best = 0;
  for (let index = 1; index < RING_LINES.length; index += 1) if (Math.abs(RING_LINES[index]! - line) < Math.abs(RING_LINES[best]! - line)) best = index;
  return best;
}

function frameName(node: TreeNode, choices: ReadonlySet<number>): string {
  const { kind, ascendancyId, lock } = node;
  if (kind === "ascendancyStart") return "ascendancyStart";
  if (kind === "keystone" || kind === "jewel") return kind;
  const isNotable = kind === "notable";
  if (ascendancyId !== undefined) return node.options !== undefined || choices.has(node.id) ? "ascendancyChoice" : isNotable ? "ascendancyNotable" : "ascendancySmall";
  // The game has a frame of its own for the nodes that only one ascendancy can see.
  if (lock?.ascendancyId !== undefined) return isNotable ? "oracleNotable" : "oracleSmall";
  return isNotable ? "notable" : "small";
}

const cardinal = [0, 0.5, 1, 1.5].map((part) => part * Math.PI);

/** The rectangle around a line. */
export function lineBox({ from, to, arc }: TreeLine): Omit<SceneLine, "line"> {
  const points = [from, to].map(({ x, y }) => ({ x, y }));
  if (arc !== undefined) {
    for (const angle of cardinal) {
      const turn = (((angle - arc.start) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      if (turn < arc.end - arc.start) points.push({ x: arc.x + arc.radius * Math.cos(angle), y: arc.y + arc.radius * Math.sin(angle) });
    }
  }
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

function addLine(path: CanvasPath, { from, to, arc }: TreeLine): void {
  if (arc === undefined) {
    path.moveTo(from.x, from.y);
    path.lineTo(to.x, to.y);
  } else {
    path.moveTo(arc.x + arc.radius * Math.cos(arc.start), arc.y + arc.radius * Math.sin(arc.start));
    path.arc(arc.x, arc.y, arc.radius, arc.start, arc.end);
  }
}

export function treeScene(tree: SharedTree, { art }: TreeData, picture: TreePicture | undefined): TreeScene {
  const spriteAt = (x: number, y: number, file: string, frame: ArtFrame): Sprite => {
    const [width, height] = [frame[2] * art.unitsPerPixel, frame[3] * art.unitsPerPixel];
    return { file, frame, x: x - width / 2, y: y - height / 2, width, height };
  };
  const all = [...tree.nodes.values()];
  const choices = new Set(all.flatMap(({ optionOf }) => (optionOf === undefined ? [] : [optionOf])));
  const masteries = all.filter(({ kind }) => kind === "mastery").map(({ id, x, y, icon }) => ({ id, x, y, sprites: [spriteAt(x, y, art.masteryIcons.file, art.masteryIcons.frames[icon!]!)] }));
  const drawn = [...all.filter(({ kind }) => kind === "ascendancyStart"), ...playerNodes(tree)];
  const nodes = drawn.map((node): SceneNode => {
    const { id, x, y, icon } = node;
    const frame = spriteAt(x, y, art.frames.file, art.frames.frames[frameName(node, choices)]!);
    return { id, x, y, sprites: icon === undefined ? [frame] : [spriteAt(x, y, art.icons.file, art.icons.frames[icon]!), frame] };
  });
  const lines = tree.lines.map((line): SceneLine => ({ line, ...lineBox(line) }));
  const mainLines = lines.filter(({ line }) => line.from.ascendancyId === undefined);
  const ascendancyLines = lines.filter(({ line }) => line.from.ascendancyId !== undefined);
  const pathOf = (some: readonly SceneLine[]): Path2D => {
    const path = new Path2D();
    for (const { line } of some) addLine(path, line);
    return path;
  };
  return {
    picture: picture && spriteAt(0, 0, picture.file, picture.frame),
    circle: spriteAt(0, 0, art.circle.file, art.circle.frame),
    masteries,
    mainLines,
    ascendancyLines,
    nodes,
    allMainLines: pathOf(mainLines),
    allAscendancyLines: pathOf(ascendancyLines),
    dots: dotsOf(drawn),
  };
}

/** The background of a part of the view, in CSS pixels. It is one colour: the picture of the game data is almost one colour too, and its edges show when it repeats. */
export function drawBackground(context: CanvasRenderingContext2D, pixelRatio: number, left: number, top: number, width: number, height: number): void {
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.fillStyle = BACKGROUND_COLOUR;
  context.fillRect(left, top, width, height);
}

const setTreePosition = (context: CanvasRenderingContext2D, { x, y, zoom }: TreeCamera, { width, height }: ViewSize, pixelRatio: number): void => {
  const scale = zoom * pixelRatio;
  context.setTransform(scale, 0, 0, scale, -(x - width / 2 / zoom) * scale, -(y - height / 2 / zoom) * scale);
};

/** The dark edge keeps the ring clear on the art and on the dots. */
function strokeRings(context: CanvasRenderingContext2D, rings: readonly Ring[], ringColour: string, width: number): void {
  context.beginPath();
  for (const ring of rings) {
    context.moveTo(ring.x + ring.radius, ring.y);
    context.arc(ring.x, ring.y, ring.radius, 0, 2 * Math.PI);
  }
  for (const [colour, lineWidth] of [[BACKGROUND_COLOUR, width * 2], [ringColour, width]] as const) {
    context.strokeStyle = colour;
    context.lineWidth = lineWidth;
    context.stroke();
  }
}

/** The ring of the selected node, over the prepared picture. */
export function drawSelected(context: CanvasRenderingContext2D, ring: Ring, camera: TreeCamera, size: ViewSize, pixelRatio: number): void {
  setTreePosition(context, camera, size, pixelRatio);
  const { radius, width } = selectedRing(ring.radius, camera.zoom);
  strokeRings(context, [{ ...ring, radius }], SELECTED_COLOUR, width);
}

/** Draws one image of the tree without a background. marks is undefined while nothing is marked. A picture that is not loaded is left out. */
export function drawTree(context: CanvasRenderingContext2D, scene: TreeScene, images: TreeImages, camera: TreeCamera, size: ViewSize, pixelRatio: number, marks?: TreeMarks): void {
  const { x, y, zoom } = camera;
  const { width, height } = size;
  const left = x - width / 2 / zoom;
  const top = y - height / 2 / zoom;
  const right = left + width / zoom;
  const bottom = top + height / zoom;
  const detailed = zoom >= DETAIL_ZOOM;

  const scale = zoom * pixelRatio;
  setTreePosition(context, camera, size, pixelRatio);
  context.imageSmoothingQuality = "medium";
  const drawSprite = ({ file, frame, x: spriteX, y: spriteY, width: spriteWidth, height: spriteHeight }: Sprite): void => {
    const image = images.get(file);
    if (image === undefined || spriteX > right || spriteY > bottom || spriteX + spriteWidth < left || spriteY + spriteHeight < top) return;
    context.drawImage(image, frame[0], frame[1], frame[2], frame[3], spriteX, spriteY, spriteWidth, spriteHeight);
  };
  const isVisible = (at: { x: number; y: number }, edge: number): boolean => at.x >= left - edge && at.x <= right + edge && at.y >= top - edge && at.y <= bottom + edge;
  const ids = marks?.ids;
  const drawNodes = (nodes: readonly SceneNode[], edge: number): void => {
    // The dim nodes come first, so that the canvas changes its state only two times.
    if (ids) {
      context.globalAlpha = DIMMED;
      for (const node of nodes) if (isVisible(node, edge) && !ids.has(node.id)) for (const sprite of node.sprites) drawSprite(sprite);
      context.globalAlpha = 1;
    }
    for (const node of nodes) if (isVisible(node, edge) && (ids === undefined || ids.has(node.id))) for (const sprite of node.sprites) drawSprite(sprite);
  };
  const drawDots = (dots: Dots): void => {
    for (const { colour, path } of dots) {
      context.fillStyle = colour;
      context.fill(path);
    }
  };
  const drawLines = (lines: readonly SceneLine[], all: Path2D): void => {
    // A line has at least one pixel, so that it stays visible at a small zoom.
    context.lineWidth = Math.max(LINE_WIDTH, 1 / scale);
    context.strokeStyle = LINE_COLOUR;
    if (!detailed) {
      context.stroke(all);
      return;
    }
    context.beginPath();
    for (const box of lines) if (box.left - LINE_WIDTH < right && box.right + LINE_WIDTH > left && box.top - LINE_WIDTH < bottom && box.bottom + LINE_WIDTH > top) addLine(context, box.line);
    context.stroke();
  };

  if (scene.picture) drawSprite(scene.picture);
  if (detailed) drawNodes(scene.masteries, MASTERY_EDGE);
  drawLines(scene.mainLines, scene.allMainLines);
  // The circle hides the ends of the lines to the start places.
  drawSprite(scene.circle);
  drawLines(scene.ascendancyLines, scene.allAscendancyLines);
  if (detailed) drawNodes(scene.nodes, NODE_EDGE);
  else {
    context.globalAlpha = ids === undefined ? 1 : DIMMED;
    drawDots(scene.dots);
    context.globalAlpha = 1;
    if (marks?.weak) {
      context.globalAlpha = WEAK;
      drawDots(marks.weak.dots);
      context.globalAlpha = 1;
    }
    if (marks) drawDots(marks.dots);
  }
  if (marks) {
    const drawRings = (rings: readonly Ring[], leastRadius: number, leastWidth: number): void => {
      const line = Math.max(LINE_WIDTH, leastWidth / zoom);
      for (const ring of rings) {
        const radius = Math.max(ring.radius, leastRadius / zoom);
        const index = ringIndex(line / radius);
        const half = ((RING_CELL / 2) * radius) / ringRadius(RING_LINES[index]!);
        if (isVisible(ring, half)) context.drawImage(marks.art, index * RING_CELL, 0, RING_CELL, RING_CELL, ring.x - half, ring.y - half, 2 * half, 2 * half);
      }
    };
    if (marks.weak === undefined) drawRings(marks.rings, RING_RADIUS, RING_WIDTH);
    else if (detailed) {
      context.globalAlpha = WEAK;
      drawRings(marks.weak.rings, 0, ANSWER_WIDTH);
      context.globalAlpha = 1;
      drawRings(marks.rings, 0, ANSWER_WIDTH);
    }
    if (marks.locked.length > 0) strokeRings(context, marks.locked.map((ring) => ({ ...ring, radius: Math.max(ring.radius, LOCKED_RADIUS / zoom) })), LOCKED_COLOUR, Math.max(LINE_WIDTH * 1.5, LOCKED_WIDTH / zoom));
  }
}
