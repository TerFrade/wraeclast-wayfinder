// The calculations for the view of the passive tree: the zoom limits, the movement and the edges. It draws nothing.
import type { PassiveTree } from "../../data/src/tree/tree.js";

/** What the player sees. x and y are the tree position in the middle of the view. zoom is the number of CSS pixels for each tree unit. */
export interface TreeCamera {
  x: number;
  y: number;
  zoom: number;
}

/** A point of the view, in CSS pixels from the left side and the top. */
interface ViewPoint {
  x: number;
  y: number;
}

export interface ViewSize {
  width: number;
  height: number;
  /** The width at the left side that the open list of the search covers. A node and its information go into the free part. Not given: nothing covers the view. */
  covered?: number;
  /** The width at the left side that can be outside the tree. It does not change when the list hides or opens, so the view then stays. Not given: 0. */
  space?: number;
}

/** The list of the search: its distance from the left side and its width (22rem). */
const LIST_EDGE = 8;
const LIST_WIDTH = 352;
/** From this width, a node in the middle of the free part has space for its information beside it, also with an open list. */
export const WIDE_VIEW = 1030;

/** In a narrow view, the list closes after a selection, so it does not count. */
export function leftSide(width: number, isSearch: boolean, isListOpen: boolean): Required<Pick<ViewSize, "covered" | "space">> {
  const space = isSearch && width >= WIDE_VIEW ? LIST_EDGE + LIST_WIDTH : 0;
  return { space, covered: isListOpen ? space : 0 };
}

/** The part of the tree that the view must not leave, in tree units. */
export type TreeArea = PassiveTree["bounds"];

/** The art has its real size. A larger zoom is not sharp. */
export const LARGEST_ZOOM = 0.5;
/** The space around the positions of the outer nodes, for their frames. */
const MARGIN = 300;

export const areaOf = ({ left, top, right, bottom }: PassiveTree["bounds"]): TreeArea => ({
  left: left - MARGIN,
  top: top - MARGIN,
  right: right + MARGIN,
  bottom: bottom + MARGIN,
});

/** The zoom that shows the full tree. */
export const smallestZoom = ({ left, top, right, bottom }: TreeArea, { width, height }: ViewSize): number =>
  Math.min(width / (right - left), height / (bottom - top), LARGEST_ZOOM);

/**
 * Keeps one axis inside the tree. The tree is in the middle when the view shows all of it.
 * Only the space for the list can be outside the tree. Without this, the list would cover the nodes at the left side.
 */
function limitAxis(position: number, start: number, end: number, visible: number, space = 0): number {
  const half = visible / 2;
  if (visible >= end - start) return (start + end) / 2;
  return Math.min(Math.max(position, start - space + half), end - half);
}

export function limitCamera({ x, y, zoom }: TreeCamera, area: TreeArea, size: ViewSize): TreeCamera {
  const limited = Math.min(Math.max(zoom, smallestZoom(area, size)), LARGEST_ZOOM);
  return {
    x: limitAxis(x, area.left, area.right, size.width / limited, (size.space ?? 0) / limited),
    y: limitAxis(y, area.top, area.bottom, size.height / limited),
    zoom: limited,
  };
}

export const showAll = (area: TreeArea, size: ViewSize): TreeCamera => limitCamera({ x: 0, y: 0, zoom: 0 }, area, size);

/** The tree position at a point of the view, in CSS pixels from the left side and the top. */
export const treePosition = ({ x, y, zoom }: TreeCamera, { width, height }: ViewSize, point: { x: number; y: number }): { x: number; y: number } => ({
  x: x + (point.x - width / 2) / zoom,
  y: y + (point.y - height / 2) / zoom,
});

/** Changes the zoom. The tree position at the point stays at the point, if the edges permit it. */
export function zoomAt(camera: TreeCamera, factor: number, point: { x: number; y: number }, area: TreeArea, size: ViewSize): TreeCamera {
  const zoom = Math.min(Math.max(camera.zoom * factor, smallestZoom(area, size)), LARGEST_ZOOM);
  const { x, y } = treePosition(camera, size, point);
  return limitCamera({ x: x - (point.x - size.width / 2) / zoom, y: y - (point.y - size.height / 2) / zoom, zoom }, area, size);
}

/** Moves the tree with the pointer, in CSS pixels. */
export const moveBy = (camera: TreeCamera, right: number, down: number, area: TreeArea, size: ViewSize): TreeCamera =>
  limitCamera({ ...camera, x: camera.x - right / camera.zoom, y: camera.y - down / camera.zoom }, area, size);

/** The view after a change of its size. A view of the full tree still shows the full tree. */
export const resized = (camera: TreeCamera, area: TreeArea, before: ViewSize, after: ViewSize): TreeCamera =>
  camera.zoom <= smallestZoom(area, before) ? showAll(area, after) : limitCamera(camera, area, after);

/** The zoom of a view on one node: the art is clear, and the nodes around it are visible. */
export const NODE_ZOOM = 0.2;

/** The view with the node in the middle of the free part, if the edges permit it. A larger zoom stays. */
export function showPosition(camera: TreeCamera, { x, y }: { x: number; y: number }, area: TreeArea, size: ViewSize): TreeCamera {
  const zoom = Math.max(camera.zoom, NODE_ZOOM);
  return limitCamera({ x: x - (size.covered ?? 0) / 2 / zoom, y, zoom }, area, size);
}

/** A part of the view, in CSS pixels from the left side and the top. */
export type ViewArea = Record<"left" | "top" | "right" | "bottom", number>;

/** The list covers a part of the node or of its ring. reach is the distance to the outer side of the ring, in CSS pixels. */
export function isCovered({ x, y, zoom }: TreeCamera, node: { x: number; y: number }, reach: number, list: ViewArea, { width, height }: ViewSize): boolean {
  const at = { x: width / 2 + (node.x - x) * zoom, y: height / 2 + (node.y - y) * zoom };
  const right = at.x - Math.min(Math.max(at.x, list.left), list.right);
  const down = at.y - Math.min(Math.max(at.y, list.top), list.bottom);
  return Math.hypot(right, down) < reach;
}

/** Two fingers: the tree position between the fingers stays between them, and the zoom changes with their distance. */
export function pinch(camera: TreeCamera, [first, second]: readonly [ViewPoint, ViewPoint], [nextFirst, nextSecond]: readonly [ViewPoint, ViewPoint], area: TreeArea, size: ViewSize): TreeCamera {
  const distance = (a: ViewPoint, b: ViewPoint) => Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1);
  const middle = (a: ViewPoint, b: ViewPoint): ViewPoint => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const zoom = Math.min(Math.max((camera.zoom * distance(nextFirst, nextSecond)) / distance(first, second), smallestZoom(area, size)), LARGEST_ZOOM);
  const position = treePosition(camera, size, middle(first, second));
  const point = middle(nextFirst, nextSecond);
  return limitCamera({ x: position.x - (point.x - size.width / 2) / zoom, y: position.y - (point.y - size.height / 2) / zoom, zoom }, area, size);
}
