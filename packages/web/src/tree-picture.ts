// The prepared pictures of the passive tree with its marks (phase 4.2B, decision 26).
// One drawing of the tree draws each node in the view and each mark, so its work grows with them. Thus a movement or a zoom step does not draw the tree again.
// It copies two prepared pictures to the page:
//   the sharp picture: the view and a margin around it, at the zoom of its drawing;
//   the overview: the full tree, not sharp. It fills the parts of the view that the sharp picture does not have.
// When the view stops, the page draws the sharp picture again, but only if the view has a different zoom or left the picture.
// A change of the tree, the marks or the images makes both pictures again.
import type { TreeArea, TreeCamera, ViewSize } from "./tree-camera.js";
import { drawBackground, drawSelected, drawTree, type Ring, type TreeImages, type TreeMarks, type TreeScene } from "./tree-draw.js";

/** The margin at each side of the view, as a part of the view. */
const MARGIN = 0.25;
/**
 * The largest number of pixels of the sharp picture. One pixel has 4 bytes, so this is 32 MB at each zoom and at each pixel ratio of the screen.
 * A larger view first gets a smaller margin. Then the picture gets fewer pixels than the screen, and it is a little less sharp.
 */
export const SHARP_PIXELS = 8_000_000;
/** The longer side of the overview, in pixels. It has less than 10 MB. */
export const OVERVIEW_SIDE = 1536;
/** The space for the smallest rings of the outer nodes, in CSS pixels. */
const EDGE = 20;

/** What the pictures show. */
export interface PictureContent {
  scene: TreeScene;
  images: TreeImages;
  marks: TreeMarks | undefined;
  area: TreeArea;
}

export interface PictureView {
  camera: TreeCamera;
  size: ViewSize;
  pixelRatio: number;
  /** The ring of the selected node. It is over the pictures, so it is always sharp. */
  selected?: Ring | undefined;
}

interface Picture {
  canvas: HTMLCanvasElement;
  /** The tree position of the left top corner. */
  left: number;
  top: number;
  /** The number of pixels for each tree unit. */
  scale: number;
  /** The view of the drawing. */
  zoom: number;
  pixelRatio: number;
}

const viewArea = ({ camera: { x, y, zoom }, size: { width, height } }: PictureView): TreeArea => ({ left: x - width / 2 / zoom, top: y - height / 2 / zoom, right: x + width / 2 / zoom, bottom: y + height / 2 / zoom });
const inside = (a: TreeArea, b: TreeArea): TreeArea => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });
const wider = ({ left, top, right, bottom }: TreeArea, x: number, y = x): TreeArea => ({ left: left - x, top: top - y, right: right + x, bottom: bottom + y });

export interface TreePictures {
  /** The tree, the marks or the images are different. The next drawing makes the pictures again. */
  change: (content: PictureContent) => void;
  /** One step: it copies the pictures to the page. */
  draw: (context: CanvasRenderingContext2D, view: PictureView) => void;
  /** The view stopped. It does one part of the work that is left, and it returns true if there is more. */
  rest: (context: CanvasRenderingContext2D, view: PictureView) => boolean;
  /** Gives the memory back. */
  release: () => void;
}

export function treePictures(newCanvas: () => HTMLCanvasElement = () => document.createElement("canvas")): TreePictures {
  let content: PictureContent | undefined;
  let sharp: Picture | undefined;
  let overview: Picture | undefined;
  /** The pictures that show the present content. */
  const made = { sharp: false, overview: false };

  /** Draws a part of the tree into a picture. It uses the canvas of the old picture again, so there are never more than two. */
  const make = ({ scene, images, marks }: PictureContent, old: Picture | undefined, { left, top, right, bottom }: TreeArea, zoom: number, pixelRatio: number, scale: number): Picture => {
    const canvas = old?.canvas ?? newCanvas();
    // A new size also clears the canvas.
    canvas.width = Math.max(1, Math.ceil((right - left) * scale));
    canvas.height = Math.max(1, Math.ceil((bottom - top) * scale));
    const size = { width: (canvas.width / scale) * zoom, height: (canvas.height / scale) * zoom };
    drawTree(canvas.getContext("2d")!, scene, images, { x: left + canvas.width / 2 / scale, y: top + canvas.height / 2 / scale, zoom }, size, scale / zoom, marks);
    return { canvas, left, top, scale, zoom, pixelRatio };
  };
  const makeSharp = (now: PictureContent, view: PictureView): void => {
    const { camera: { zoom }, size: { width, height }, pixelRatio } = view;
    /** The side of the picture as a part of the side of the view. Below 1, the picture has fewer pixels than the screen. "make" can add one pixel to each side, so this is the solution of (largest * wide + 1) * (largest * high + 1) = SHARP_PIXELS. */
    const [wide, high] = [width * pixelRatio, height * pixelRatio];
    const largest = (Math.sqrt((wide - high) ** 2 + 4 * wide * high * SHARP_PIXELS) - wide - high) / (2 * wide * high);
    const margin = Math.min(MARGIN, Math.max(0, (largest - 1) / 2));
    const area = inside(wider(viewArea(view), (margin * width) / zoom, (margin * height) / zoom), wider(now.area, EDGE / zoom));
    sharp = make(now, sharp, area, zoom, pixelRatio, zoom * pixelRatio * Math.min(1, largest));
    made.sharp = true;
  };
  const makeOverview = (now: PictureContent): void => {
    const { left, top, right, bottom } = now.area;
    const zoom = OVERVIEW_SIDE / Math.max(right - left, bottom - top);
    overview = make(now, overview, now.area, zoom, 1, zoom);
    made.overview = true;
  };
  const covers = ({ canvas, left, top, scale }: Picture, view: PictureView, area: TreeArea): boolean => {
    const needed = inside(viewArea(view), area);
    // The last pixel can be a part of a pixel.
    const picture = wider({ left, top, right: left + canvas.width / scale, bottom: top + canvas.height / scale }, 1 / scale);
    return needed.left >= picture.left && needed.top >= picture.top && needed.right <= picture.right && needed.bottom <= picture.bottom;
  };

  /** The place of a picture in the view, in pixels of the screen. Whole pixels keep a picture with the same zoom sharp. */
  const placeOf = ({ canvas, left, top, scale }: Picture, view: PictureView): { x: number; y: number; width: number; height: number } => {
    const own = viewArea(view);
    const screen = view.camera.zoom * view.pixelRatio;
    const [x, y] = [Math.round((left - own.left) * screen), Math.round((top - own.top) * screen)];
    return { x, y, width: Math.round((canvas.width / scale) * screen), height: Math.round((canvas.height / scale) * screen) };
  };
  const put = (context: CanvasRenderingContext2D, picture: Picture, view: PictureView): void => {
    const { x, y, width, height } = placeOf(picture, view);
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.imageSmoothingQuality = "low";
    context.drawImage(picture.canvas, x, y, width, height);
  };

  const draw = (context: CanvasRenderingContext2D, view: PictureView): void => {
    if (content === undefined) return;
    const { area } = content;
    const { size: { width, height }, pixelRatio } = view;
    if (!made.sharp) makeSharp(content, view);
    drawBackground(context, pixelRatio, 0, 0, width, height);
    if (!covers(sharp!, view, area)) {
      if (!made.overview) makeOverview(content);
      put(context, overview!, view);
      // The sharp picture has no background. Without this, the overview would be visible between its nodes.
      const place = placeOf(sharp!, view);
      drawBackground(context, pixelRatio, place.x / pixelRatio, place.y / pixelRatio, place.width / pixelRatio, place.height / pixelRatio);
    }
    put(context, sharp!, view);
    if (view.selected) drawSelected(context, view.selected, view.camera, view.size, pixelRatio);
  };

  return {
    change(next) {
      content = next;
      made.sharp = false;
      made.overview = false;
    },
    draw,
    rest(context, view) {
      if (content === undefined) return false;
      if (!made.sharp || sharp!.zoom !== view.camera.zoom || sharp!.pixelRatio !== view.pixelRatio || !covers(sharp!, view, content.area)) {
        made.sharp = false;
        draw(context, view);
        return !made.overview;
      }
      if (!made.overview) makeOverview(content);
      return false;
    },
    release() {
      for (const picture of [sharp, overview]) if (picture) picture.canvas.width = 0;
      sharp = undefined;
      overview = undefined;
      made.sharp = false;
      made.overview = false;
    },
  };
}
