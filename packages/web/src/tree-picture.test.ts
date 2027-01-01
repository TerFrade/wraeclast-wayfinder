// The prepared pictures of the passive tree (decision 26). The test has no real canvas: it counts the calls and calculates where a node is on the screen.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { treeDataSchema } from "../../data/src/tree/schema.js";
import { passiveTree, type TreeNode } from "../../data/src/tree/tree.js";
import { areaOf, LARGEST_ZOOM, moveBy, NODE_ZOOM, resized, showAll, showPosition, zoomAt, type TreeCamera, type ViewSize } from "./tree-camera.js";
import { answerMarks, DETAIL_ZOOM, drawTree, ringMarks, selectedMark, treeMarks, treeScene, type TreeMarks } from "./tree-draw.js";
import { playerNodes } from "./tree-nodes.js";
import { OVERVIEW_SIDE, SHARP_PIXELS, treePictures, type PictureView } from "./tree-picture.js";

const data = treeDataSchema.parse(JSON.parse(readFileSync(new URL("../public/build/tree-data.json", import.meta.url), "utf8")));
const tree = passiveTree(data, "Witch", "Witch1");
const nodes = playerNodes(tree);
const area = areaOf(tree.bounds);
const { art } = data;
const images = new Map([art.circle.file, art.frames.file, art.icons.file, art.masteryIcons.file].map((name) => [name, { name } as unknown as CanvasImageSource]));
const ringArt = { name: "rings" } as unknown as CanvasImageSource;

class FakePath {
  moveTo() {}
  lineTo() {}
  arc() {}
}
type Transform = readonly [number, number, number];
interface FakeCanvas {
  width: number;
  height: number;
  calls: number;
  /** The scale and the movement of the last drawing of the tree. */
  transform: Transform;
  /** The pictures that a step copied, with their place on the screen. */
  copies: { from: FakeCanvas; x: number; y: number; width: number; height: number }[];
  getContext: () => CanvasRenderingContext2D;
}
/** A canvas that counts each call and each change of a value. */
function fakeCanvas(width = 0, height = 0): FakeCanvas {
  const canvas: FakeCanvas = { width, height, calls: 0, transform: [1, 0, 0], copies: [], getContext: () => context };
  const context = new Proxy({}, {
    get: (_target, name) => (...args: unknown[]) => {
      canvas.calls += 1;
      if (name === "setTransform") canvas.transform = [args[0] as number, args[4] as number, args[5] as number];
      if (name === "drawImage" && args.length === 5) canvas.copies.push({ from: args[0] as FakeCanvas, x: args[1] as number, y: args[2] as number, width: args[3] as number, height: args[4] as number });
      return {};
    },
    set: () => {
      canvas.calls += 1;
      return true;
    },
  }) as CanvasRenderingContext2D;
  return canvas;
}

const few = (): TreeMarks => answerMarks(nodes.slice(0, 5), nodes.slice(5, 8), ringArt);
const many = (): TreeMarks => answerMarks(nodes.slice(0, 1900), nodes.slice(1900), ringArt, nodes.slice(0, 20));

/** The page canvas and the prepared pictures. */
function start(marks: TreeMarks | undefined, size: ViewSize, pixelRatio = 1) {
  const page = fakeCanvas(Math.round(size.width * pixelRatio), Math.round(size.height * pixelRatio));
  const prepared: FakeCanvas[] = [];
  const pictures = treePictures(() => {
    const canvas = fakeCanvas();
    prepared.push(canvas);
    return canvas as unknown as HTMLCanvasElement;
  });
  const content = { scene: treeScene(tree, data, undefined), images, marks, area };
  pictures.change(content);
  const view = (camera: TreeCamera, selected?: TreeNode): PictureView => ({ camera, size, pixelRatio, selected: selected && selectedMark(selected) });
  const count = (canvases: readonly FakeCanvas[], work: () => void): number => {
    const sum = () => canvases.reduce((total, { calls }) => total + calls, 0);
    const before = sum();
    work();
    return sum() - before;
  };
  return {
    page, prepared, pictures, content,
    draw: (camera: TreeCamera, selected?: TreeNode) => {
      page.copies = [];
      return { page: count([page], () => pictures.draw(page.getContext(), view(camera, selected))) };
    },
    /** All of the work after the view stopped. */
    rest: (camera: TreeCamera) => {
      page.copies = [];
      while (pictures.rest(page.getContext(), view(camera)));
    },
    preparedCalls: (work: () => void) => count(prepared, work),
  };
}

beforeEach(() => void vi.stubGlobal("Path2D", FakePath));
afterEach(() => void vi.unstubAllGlobals());

const size = { width: 1880, height: 860 };

/** Moves and zoom steps, one after the other, without a stop. */
function steps(first: TreeCamera): TreeCamera[] {
  const all = [first];
  const add = (next: TreeCamera) => void all.push(next);
  for (let step = 0; step < 15; step += 1) add(moveBy(all.at(-1)!, 61.3, -37.9, area, size));
  for (let step = 0; step < 12; step += 1) add(zoomAt(all.at(-1)!, 1.26, { x: 400, y: 300 }, area, size));
  for (let step = 0; step < 24; step += 1) add(zoomAt(all.at(-1)!, 0.8, { x: 1500, y: 500 }, area, size));
  return all.slice(1);
}

describe("one move or zoom step", () => {
  const zooms = [showAll(area, size).zoom, DETAIL_ZOOM, NODE_ZOOM, LARGEST_ZOOM];
  const from = (zoom: number): TreeCamera => ({ x: 0, y: 0, zoom });

  it("has the same small work with few and with many marks, and draws no part of the tree", () => {
    for (const zoom of zooms) {
      const work = [few(), many(), treeMarks(nodes, false, ringArt), undefined].map((marks) => {
        const one = start(marks, size);
        one.draw(from(zoom));
        one.rest(from(zoom));
        const counts: number[] = [];
        expect(one.preparedCalls(() => { for (const camera of steps(from(zoom))) counts.push(one.draw(camera, nodes[0]).page); }), "calls on the prepared pictures").toBe(0);
        return counts;
      });
      for (const counts of work) expect(counts).toEqual(work[0]);
      // Two backgrounds, two copies and the ring of the selected node.
      expect(Math.max(...work[0]!)).toBeLessThan(40);
    }
  });

  it("had work that grew with the marks and the nodes, when each step drew the tree", () => {
    const direct = (marks: TreeMarks, zoom: number): number => {
      const page = fakeCanvas(size.width, size.height);
      drawTree(page.getContext(), treeScene(tree, data, undefined), images, from(zoom), size, 1, marks);
      return page.calls;
    };
    // This proves that the counter sees the marks.
    expect(direct(many(), DETAIL_ZOOM)).toBeGreaterThan(direct(few(), DETAIL_ZOOM) + 1000);
    expect(direct(treeMarks(nodes, false, ringArt), zooms[0]!)).toBeGreaterThan(direct(few(), zooms[0]!) + 1000);
  });
});

/** Where the page shows a tree position with one copied picture. */
const shownAt = ({ from, x, y, width, height }: FakeCanvas["copies"][number], node: { x: number; y: number }) => {
  const [scale, right, down] = from.transform;
  return { x: x + ((node.x * scale + right) * width) / from.width, y: y + ((node.y * scale + down) * height) / from.height };
};

describe("the prepared pictures", () => {
  it("show each node at its place at each step, and always fill the view", () => {
    for (const pixelRatio of [1, 1.5]) {
      const one = start(many(), size, pixelRatio);
      const first = { x: 0, y: 0, zoom: NODE_ZOOM };
      one.draw(first);
      one.rest(first);
      for (const camera of steps(first)) {
        one.draw(camera);
        const screen = camera.zoom * pixelRatio;
        const place = ({ x, y }: { x: number; y: number }) => ({ x: (x - camera.x) * screen + (size.width * pixelRatio) / 2, y: (y - camera.y) * screen + (size.height * pixelRatio) / 2 });
        const [back] = one.page.copies;
        // The first copy has each part of the tree that is in the view.
        for (const node of nodes) {
          const at = place(node);
          if (at.x < 0 || at.y < 0 || at.x > one.page.width || at.y > one.page.height) continue;
          expect(at.x >= back!.x - 1 && at.x <= back!.x + back!.width + 1 && at.y >= back!.y - 1 && at.y <= back!.y + back!.height + 1).toBe(true);
          for (const copy of one.page.copies) {
            const shown = shownAt(copy, node);
            expect(Math.abs(shown.x - at.x)).toBeLessThan(1.6);
            expect(Math.abs(shown.y - at.y)).toBeLessThan(1.6);
          }
        }
      }
    }
  });

  it("are sharp after the view stops: one pixel of the picture is one pixel of the screen", () => {
    for (const pixelRatio of [1, 1.25, 2]) {
      const one = start(many(), size, pixelRatio);
      const camera = zoomAt(showAll(area, size), 5, { x: 700, y: 300 }, area, size);
      one.draw(showAll(area, size));
      one.draw(camera);
      one.rest(camera);
      expect(one.page.copies).toHaveLength(1);
      const [copy] = one.page.copies;
      expect(copy!.width).toBe(copy!.from.width);
      expect(copy!.height).toBe(copy!.from.height);
      // A small movement needs no new picture.
      const near = moveBy(camera, 60, 30, area, size);
      expect(one.preparedCalls(() => { one.draw(near); one.rest(near); })).toBe(0);
    }
  });

  it("use at most 42 MB, also with a large screen, a high pixel ratio and the largest zoom", () => {
    let largest = 0;
    for (const view of [{ width: 360, height: 600 }, size, { width: 3840, height: 2160 }, { width: 7680, height: 2160 }, { width: 2561, height: 1439 }, { width: 3837, height: 2083 }, { width: 5119, height: 787 }, { width: 333, height: 4001 }]) for (const pixelRatio of [1, 1.1, 1.5, 2, 3, 4]) {
      const one = start(many(), view, pixelRatio);
      for (const zoom of [0, DETAIL_ZOOM, NODE_ZOOM, LARGEST_ZOOM]) {
        const camera = showPosition({ ...showAll(area, view), zoom: Math.max(zoom, showAll(area, view).zoom) }, { x: 900, y: -700 }, area, view);
        one.draw(camera);
        one.rest(camera);
        expect(one.prepared).toHaveLength(2);
        const pixels = one.prepared.map(({ width, height }) => width * height).sort((a, b) => a - b);
        largest = Math.max(largest, pixels[0]! + pixels[1]!);
        // The limits are exact, also after the side of a picture gets a whole number of pixels.
        expect(pixels[1]).toBeLessThanOrEqual(SHARP_PIXELS);
        expect(pixels[0]).toBeLessThanOrEqual(OVERVIEW_SIDE ** 2);
      }
      one.pictures.release();
      expect(one.prepared.every(({ width }) => width === 0)).toBe(true);
    }
    expect((largest * 4) / 1e6).toBeLessThan(42);
  });

  it("are new after a change of the tree, the marks or the images", () => {
    const one = start(few(), size);
    const camera = showAll(area, size);
    one.draw(camera);
    one.rest(camera);
    for (const marks of [many(), ringMarks(ringArt, nodes.slice(0, 1)), undefined]) {
      one.pictures.change({ ...one.content, marks });
      // The next frame already has the new marks.
      expect(one.preparedCalls(() => one.draw(camera))).toBeGreaterThan(10);
      expect(one.preparedCalls(() => one.rest(camera))).toBeGreaterThan(10);
      expect(one.preparedCalls(() => { one.draw(camera); one.rest(camera); })).toBe(0);
      expect(one.prepared).toHaveLength(2);
    }
  });

  it("stay correct after a change of the size of the view", () => {
    const one = start(many(), size);
    const camera = showAll(area, size);
    one.draw(camera);
    one.rest(camera);
    const larger = { width: 2200, height: 1300 };
    const next = resized(camera, area, size, larger);
    const page = fakeCanvas(larger.width, larger.height);
    one.pictures.draw(page.getContext(), { camera: next, size: larger, pixelRatio: 1 });
    while (one.pictures.rest(page.getContext(), { camera: next, size: larger, pixelRatio: 1 }));
    const last = page.copies.at(-1)!;
    expect([last.width, last.height]).toEqual([last.from.width, last.from.height]);
  });
});
