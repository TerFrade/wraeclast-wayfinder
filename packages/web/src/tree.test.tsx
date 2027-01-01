// The passive tree of step 3: the view calculations, the parts that the page draws and the texts of a node. It makes no picture. tree-step.test.tsx has the step.
import { readFileSync } from "node:fs";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readEffects } from "../../data/src/tree/effects-file.js";
import { matchTree } from "../../data/src/tree/match.js";
import { treeDataSchema } from "../../data/src/tree/schema.js";
import { passiveTree, sharedTree, type PassiveTree, type SharedTree, type TreeNode } from "../../data/src/tree/tree.js";
import { pinnedCommits } from "./local-preview-data.js";
import { areaOf, isCovered, LARGEST_ZOOM, leftSide, limitCamera, moveBy, NODE_ZOOM, pinch, resized, showAll, showPosition, smallestZoom, treePosition, WIDE_VIEW, zoomAt, type TreeCamera, type ViewSize } from "./tree-camera.js";
import { answerMarks, DETAIL_ZOOM, drawSelected, drawTree, lineBox, ringArt, ringMarks, selectedMark, selectedReach, treeMarks, treeScene, type TreeMarks } from "./tree-draw.js";
import { CLICK_MOVEMENT, keyAction, nextInput, pressLocks, START_INPUT, WHEEL_PAUSE, wheelFactor, wheelZooms, type InputEvent, type PointerKind } from "./tree-input.js";
import { boxPlace, nodeAt, playerNodes, radiusOf, REACH, searchNodes, selectionAfterClick, shapeOf, validSelection, variantsOf } from "./tree-nodes.js";
import { LIST_STEP, NodeInfo, ResultList, resultText, SearchField } from "./tree-parts.js";

const file = JSON.parse(readFileSync(new URL("../public/build/tree-data.json", import.meta.url), "utf8")) as unknown;
const data = treeDataSchema.parse(file);
const effects = readEffects(JSON.parse(readFileSync(new URL("../public/build/tree-effects.json", import.meta.url), "utf8")));
const text = (markup: string): string => markup.replace(/<[^>]+>/g, " ").replaceAll("&#x27;", "'").replace(/\s+/g, " ").trim();

it("has the tree of the pinned snapshot", () => {
  expect(data.commit, "Run pnpm build:data --allow-unverified in the repository root.").toBe(pinnedCommits().find(({ sourceId }) => sourceId === "ggg-skilltree")!.commit);
});

describe("the view of the tree", () => {
  const area = areaOf(passiveTree(data, "Witch", null).bounds);
  const sizes: ViewSize[] = [{ width: 1880, height: 860 }, { width: 360, height: 600 }, { width: 3800, height: 1700 }];
  const inside = ({ x, y, zoom }: TreeCamera, { width, height }: ViewSize): boolean => {
    const axis = (position: number, visible: number, start: number, end: number) =>
      visible >= end - start - 0.01 ? Math.abs(position - (start + end) / 2) < 0.01 : position - visible / 2 >= start - 0.01 && position + visible / 2 <= end + 0.01;
    return axis(x, width / zoom, area.left, area.right) && axis(y, height / zoom, area.top, area.bottom);
  };

  it("shows the full tree at the smallest zoom", () => {
    for (const size of sizes) {
      const camera = showAll(area, size);
      expect(camera.zoom).toBe(smallestZoom(area, size));
      const [start, end] = [treePosition(camera, size, { x: 0, y: 0 }), treePosition(camera, size, { x: size.width, y: size.height })];
      expect(start.x).toBeLessThanOrEqual(area.left + 0.01);
      expect(start.y).toBeLessThanOrEqual(area.top + 0.01);
      expect(end.x).toBeGreaterThanOrEqual(area.right - 0.01);
      expect(end.y).toBeGreaterThanOrEqual(area.bottom - 0.01);
      expect(zoomAt(camera, 0.1, { x: 10, y: 10 }, area, size)).toEqual(camera);
    }
  });

  it("stops at the largest zoom", () => {
    for (const size of sizes) {
      let camera = showAll(area, size);
      for (let step = 0; step < 30; step += 1) camera = zoomAt(camera, 1.5, { x: size.width / 2, y: size.height / 2 }, area, size);
      expect(camera.zoom).toBe(LARGEST_ZOOM);
      expect(LARGEST_ZOOM).toBe(0.5);
    }
  });

  it("keeps the tree position under the pointer", () => {
    const size = sizes[0]!;
    const camera = { x: 1200, y: -900, zoom: 0.2 };
    const point = { x: 300, y: 700 };
    const before = treePosition(camera, size, point);
    for (const factor of [1.5, 0.8]) {
      const after = zoomAt(camera, factor, point, area, size);
      expect(after.zoom).toBeCloseTo(0.2 * factor);
      expect(treePosition(after, size, point).x).toBeCloseTo(before.x);
      expect(treePosition(after, size, point).y).toBeCloseTo(before.y);
    }
  });

  it("moves with the pointer and never leaves the tree", () => {
    const size = sizes[0]!;
    expect(moveBy({ x: 0, y: 0, zoom: 0.2 }, 100, -50, area, size)).toEqual({ x: -500, y: 250, zoom: 0.2 });
    for (const view of sizes) for (const zoom of [0, 0.05, 0.2, 0.5]) for (const [right, down] of [[1e6, 1e6], [-1e6, 1e6], [1e6, -1e6], [-1e6, -1e6]] as const) {
      const camera = moveBy(limitCamera({ x: 0, y: 0, zoom }, area, view), right, down, area, view);
      expect(inside(camera, view), JSON.stringify({ camera, view })).toBe(true);
    }
  });

  it("puts a found node in the middle, and stays inside the tree at the edge", () => {
    const size = sizes[0]!;
    expect(showPosition(showAll(area, size), { x: 900, y: -700 }, area, size)).toEqual({ x: 900, y: -700, zoom: NODE_ZOOM });
    // A larger zoom stays.
    expect(showPosition({ x: 0, y: 0, zoom: 0.4 }, { x: 900, y: -700 }, area, size).zoom).toBe(0.4);
    for (const view of sizes) for (const node of [{ x: area.left, y: area.top }, { x: area.right, y: 0 }]) {
      const camera = showPosition(showAll(area, view), node, area, view);
      expect(inside(camera, view)).toBe(true);
      const right = Math.abs(node.x - camera.x) * camera.zoom;
      expect(right).toBeLessThanOrEqual(view.width / 2 + 0.01);
    }
  });

  it("puts a found node in the middle of the part that the list does not cover, for each node", () => {
    expect(leftSide(1048, true, true)).toEqual({ space: 360, covered: 360 });
    const size = { width: 1048, height: 700, ...leftSide(1048, true, true) };
    const free = (camera: TreeCamera, node: { x: number; y: number }) => ({ x: size.width / 2 + (node.x - camera.x) * camera.zoom, y: size.height / 2 + (node.y - camera.y) * camera.zoom });
    const middle = free(showPosition(showAll(area, size), { x: 900, y: -700 }, area, size), { x: 900, y: -700 });
    expect(middle.x).toBeCloseTo((360 + 1048) / 2);
    expect(middle.y).toBeCloseTo(350);
    for (const className of ["Witch", "Druid"]) {
      const tree = passiveTree(data, className, className === "Druid" ? "Druid1" : null);
      const own = areaOf(tree.bounds);
      for (const node of playerNodes(tree)) for (const zoom of [NODE_ZOOM, LARGEST_ZOOM]) {
        const at = free(showPosition({ x: 0, y: 0, zoom }, node, own, size), node);
        // The list ends at 360, and the buttons are in the last 56 pixels.
        expect(at.x - 20 > 360 && at.x + 20 < size.width && at.y > 20 && at.y < size.height - 56, `${node.id} ${JSON.stringify(at)}`).toBe(true);
      }
    }
    // The list does not change the view of the full tree.
    expect(showAll(area, size)).toEqual(showAll(area, { width: 1048, height: 700 }));
    // Only the space for the list can be outside the tree.
    const left = moveBy({ x: 0, y: 0, zoom: 0.2 }, 1e6, 0, area, size);
    expect(treePosition(left, size, { x: 360, y: 0 }).x).toBeCloseTo(area.left);
  });

  it("keeps the view when the list hides and opens again, also at the left edge", () => {
    const sizeOf = (width: number, isSearch: boolean, isListOpen: boolean): ViewSize => ({ width, height: 700, ...leftSide(width, isSearch, isListOpen) });
    const [open, hidden] = [sizeOf(1048, true, true), sizeOf(1048, true, false)];
    for (const zoom of [0.08, NODE_ZOOM, LARGEST_ZOOM]) {
      const atEdge = moveBy({ x: 0, y: 0, zoom }, 1e6, 0, area, open);
      expect(treePosition(atEdge, open, { x: 360, y: 0 }).x).toBeCloseTo(area.left);
      const afterHide = limitCamera(atEdge, area, hidden);
      expect(afterHide).toEqual(atEdge);
      expect(limitCamera(afterHide, area, open)).toEqual(atEdge);
      // Also when the window gets a new height while the list is hidden.
      expect(resized(atEdge, area, hidden, { ...hidden, height: 690 }).x).toBe(atEdge.x);
      // Without a search, the space goes away.
      expect(treePosition(limitCamera(atEdge, area, sizeOf(1048, false, false)), hidden, { x: 0, y: 0 }).x).toBeCloseTo(area.left);
    }
    // A hidden list covers nothing, so a selected node goes to the middle of the full view.
    expect(showPosition(showAll(area, hidden), { x: 900, y: -700 }, area, hidden)).toEqual({ x: 900, y: -700, zoom: NODE_ZOOM });
    expect(leftSide(WIDE_VIEW - 1, true, true)).toEqual({ space: 0, covered: 0 });
  });

  it("moves the view for a list that opens again only when the list covers the selected node or its ring", () => {
    const size = { width: 1048, height: 700, covered: 360 };
    const list = { left: 8, top: 8, right: 360, bottom: 400 };
    const camera = { x: 0, y: 0, zoom: 0.2 };
    const covered = (x: number, y: number, reach = 20) => isCovered(camera, { x: (x - size.width / 2) / camera.zoom, y: (y - size.height / 2) / camera.zoom }, reach, list, size);
    expect([covered(200, 200), covered(379, 200), covered(200, 419)]).toEqual([true, true, true]);
    // Beside the list, below it, at its corner, and outside the view.
    expect([covered(381, 200), covered(200, 421), covered(375, 415), covered(-20, 200), covered(200, -20)]).toEqual([false, false, false, false, false]);
    // "Show all" with a selected node at the right side: the view stays.
    const all = showAll(area, size);
    const node = { ...playerNodes(passiveTree(data, "Witch", null))[0]!, y: 0 };
    expect(isCovered(all, { ...node, x: area.right / 2 }, selectedReach(node, all.zoom), list, size)).toBe(false);
    expect(isCovered(all, { ...node, x: area.left / 2 }, selectedReach(node, all.zoom), list, size)).toBe(true);
    // The ring has a smallest size: 13 for the radius and 4 for the line. At a large zoom, the node decides.
    expect(selectedReach(node, all.zoom)).toBeCloseTo(17);
    expect(selectedReach(node, 0.5)).toBeCloseTo((radiusOf(node) * 1.4 + 18) * 0.5);
  });

  it("keeps the tree position between two fingers", () => {
    const size = sizes[0]!;
    const camera = { x: 1200, y: -900, zoom: 0.2 };
    const [before, after] = [[{ x: 400, y: 300 }, { x: 600, y: 300 }], [{ x: 380, y: 340 }, { x: 680, y: 340 }]] as const;
    const next = pinch(camera, before, after, area, size);
    expect(next.zoom).toBeCloseTo(0.3);
    const [from, to] = [treePosition(camera, size, { x: 500, y: 300 }), treePosition(next, size, { x: 530, y: 340 })];
    expect(to.x).toBeCloseTo(from.x);
    expect(to.y).toBeCloseTo(from.y);
    // Two fingers on one point, and the limits of the zoom.
    const point = { x: 5, y: 5 };
    expect(pinch(camera, [point, point], [{ x: 0, y: 5 }, { x: 900, y: 5 }], area, size).zoom).toBe(LARGEST_ZOOM);
    const small = pinch(camera, [{ x: 0, y: 5 }, { x: 900, y: 5 }], [point, point], area, size);
    expect(small.zoom).toBe(smallestZoom(area, size));
    expect(inside(small, size)).toBe(true);
  });

  it("stays inside the limits after a change of the window size", () => {
    for (const before of sizes) for (const after of sizes) {
      // A view of the full tree still shows the full tree.
      expect(resized(showAll(area, before), area, before, after)).toEqual(showAll(area, after));
      const camera = resized(moveBy(limitCamera({ x: 0, y: 0, zoom: 0.1 }, area, before), 1e6, 1e6, area, before), area, before, after);
      expect(inside(camera, after)).toBe(true);
      expect(camera.zoom).toBeGreaterThanOrEqual(smallestZoom(area, after));
      expect(camera.zoom).toBeLessThanOrEqual(LARGEST_ZOOM);
    }
  });
});

describe("the mouse, the fingers and the keys", () => {
  const play = (...events: InputEvent[]) => events.reduce<{ input: typeof START_INPUT; effects: unknown[] }>(({ input, effects }, event) => {
    const next = nextInput(input, event);
    return { input: next.input, effects: next.effect === undefined ? effects : [...effects, next.effect] };
  }, { input: START_INPUT, effects: [] });
  const down = (kind: PointerKind, x = 0, y = 0, id = 1): InputEvent => ({ type: "down", id, kind, at: { x, y } });
  const move = (x: number, y = 0, id = 1): InputEvent => ({ type: "move", id, at: { x, y } });
  const up = (outside = false, id = 1): InputEvent => ({ type: "up", id, outside });

  const hover = (time: number, moved = true): InputEvent => ({ type: "hover", time, moved });
  const wheel = (time: number): InputEvent => ({ type: "wheel", time });
  const isActive = (...events: InputEvent[]) => play(...events).input.active;

  it("zooms when the mouse moves over the tree, until it leaves", () => {
    expect(isActive({ type: "enter" }, hover(0))).toBe(true);
    expect(isActive({ type: "enter" }, hover(0, false))).toBe(false);
    expect(isActive(hover(0), { type: "leave" })).toBe(false);
    expect(isActive(hover(0), { type: "leave" }, { type: "enter" }, hover(10))).toBe(true);
    // Its own zoom is not a scroll of the page.
    expect(play(hover(0), wheel(10), wheel(20)).input).toEqual(play(hover(0)).input);
    expect(isActive(hover(0), wheel(10), { type: "leave" }, { type: "enter" }, hover(30))).toBe(true);
  });

  it("lets a scroll of the page go past the tree", () => {
    // The mouse does not move. The browser sends movements of zero, also after the pause.
    expect(isActive(wheel(0), { type: "enter" }, hover(10, false), hover(5000, false))).toBe(false);
    // A line of wheel events that is much longer than the pause, with small movements of the hand. Each wheel event starts the time again.
    const line = Array.from({ length: 200 }, (_, index) => [wheel(index * 16), hover(index * 16 + 8)]).flat();
    const last = 199 * 16;
    expect(isActive(...line)).toBe(false);
    expect(isActive(...line, hover(last + WHEEL_PAUSE - 1))).toBe(false);
    expect(isActive(...line, hover(last + WHEEL_PAUSE))).toBe(true);
    // Only a wheel event starts the time again. The end of the pause without a movement changes nothing.
    expect(isActive(wheel(0), hover(200), hover(249), hover(250))).toBe(true);
    expect(isActive(wheel(0), hover(200), hover(1000, false))).toBe(false);
    // Slow steps of a wheel, and a scroll that continues when the mouse leaves and comes back.
    expect(isActive(wheel(0), hover(100), wheel(240), hover(300), wheel(480), hover(729))).toBe(false);
    expect(isActive(wheel(0), { type: "leave" }, { type: "enter" }, hover(100))).toBe(false);
  });

  it("starts immediately with a click or a drag, also during a scroll of the page", () => {
    expect(isActive(wheel(0), down("mouse"), up())).toBe(true);
    expect(isActive(wheel(0), down("mouse"), move(30))).toBe(true);
  });

  it("gives the wheel to the page after Escape, until the mouse leaves or the player clicks or drags", () => {
    const escaped = [hover(0), { type: "escape" } as const, hover(1000), hover(9000)];
    expect(isActive(...escaped)).toBe(false);
    expect(isActive(...escaped, { type: "leave" }, { type: "enter" }, hover(9100))).toBe(true);
    for (const press of [[down("mouse"), up()], [down("mouse"), move(30), up()]]) {
      expect(isActive(...escaped, ...press)).toBe(true);
      expect(isActive(...escaped, ...press, { type: "leave" }, hover(9100))).toBe(true);
    }
    // Escape before the first movement, and Escape while the mouse is outside.
    expect(isActive({ type: "enter" }, { type: "escape" }, hover(1000))).toBe(false);
    expect(isActive({ type: "escape" }, { type: "enter" }, hover(1000))).toBe(true);
    // Escape during a drag that ends outside.
    expect(isActive(down("mouse"), move(30), { type: "escape" }, up(true), hover(1000))).toBe(true);
    expect(isActive(down("mouse"), move(30), { type: "escape" }, up(), hover(1000))).toBe(false);
  });

  it("does not let a mouse make the tree active for the fingers", () => {
    const swipe = play(hover(0), down("touch"), move(0, 40));
    expect(swipe).toMatchObject({ input: { active: false, fingers: false }, effects: [] });
    expect(play(hover(0), down("touch"), up()).input).toMatchObject({ active: true, fingers: true });
    expect(play(hover(0), down("mouse"), up()).input.fingers).toBe(false);
    // A movement of the mouse during a press of a finger does nothing.
    expect(isActive(down("touch"), hover(1000))).toBe(false);
  });

  it("lets a scroll of the page with the mouse go past the tree after a tap", () => {
    const tap = [down("touch"), up()];
    const scroll = [0, 16, 32, 48, 64].map(wheel);
    expect(isActive(...tap, ...scroll, { type: "enter" }, hover(70, false), wheel(80))).toBe(false);
    expect(isActive(...tap, ...scroll, { type: "enter" }, hover(70), wheel(80), hover(90))).toBe(false);
    // The mouse then makes the tree active in the usual way, but not for the fingers.
    expect(play(...tap, ...scroll, { type: "enter" }, hover(64 + WHEEL_PAUSE)).input).toMatchObject({ active: true, fingers: false });
    // A finger that is down keeps the tree.
    expect(play(...tap, down("touch"), { type: "enter" }, move(0, 40))).toMatchObject({ input: { active: true, fingers: true }, effects: [{ type: "move", right: 0, down: 40 }] });
  });

  it("takes the tree from the fingers with a press outside, Escape and a mouse that leaves", () => {
    for (const type of ["stop", "escape", "leave"] as const) expect(play(down("touch"), up(), { type }).input).toMatchObject({ active: false, fingers: false });
    expect(isActive(hover(0), down("mouse"))).toBe(true);
  });

  it("gives the wheel to the page before the tree is active, and Ctrl and the wheel always to the tree", () => {
    expect(wheelZooms(START_INPUT, false)).toBe(false);
    expect(wheelZooms(START_INPUT, true)).toBe(true);
    const { input, effects } = play(down("mouse"), move(CLICK_MOVEMENT.mouse), up());
    expect(wheelZooms(input, false)).toBe(true);
    // A click with a small movement does not move the tree.
    expect(effects).toEqual([]);
  });

  it("stops a click when the mouse leaves, with Escape and with a press outside", () => {
    for (const type of ["leave", "escape", "stop"] as const) expect(play(down("mouse"), up(), { type }).input.active).toBe(false);
  });

  it("moves the tree with a drag, and does not stop it in the middle when the mouse goes outside", () => {
    const outside = play(down("mouse"), move(3), move(30, 5), { type: "leave" }, move(300, 5));
    expect(outside.input.active).toBe(true);
    // The first movement includes the small part before the drag.
    expect(outside.effects).toEqual([{ type: "move", right: 30, down: 5 }, { type: "move", right: 270, down: 0 }]);
    expect(nextInput(outside.input, up(true)).input).toMatchObject({ active: false, pointers: [] });
    expect(nextInput(outside.input, up(false)).input).toMatchObject({ active: true, pointers: [] });
  });

  it("ends a drag with Escape", () => {
    const { input, effects } = play(down("mouse"), move(30), { type: "escape" }, move(60), up());
    expect(input.active).toBe(false);
    expect(effects).toHaveLength(1);
  });

  it("scrolls the page with a finger until a tap", () => {
    const scroll = play(down("touch"), move(0, 40), { type: "cancel", id: 1 });
    expect(scroll).toEqual({ input: START_INPUT, effects: [] });
    // Also when the browser does not take the pointer.
    expect(play(down("touch"), move(0, 40), up())).toEqual({ input: START_INPUT, effects: [] });
    const tap = [down("touch"), move(0, CLICK_MOVEMENT.touch), up()];
    expect(play(...tap).input.active).toBe(true);
    expect(play(...tap, down("touch"), move(0, 40)).effects).toEqual([{ type: "move", right: 0, down: 40 }]);
    // A finger that goes up also leaves the tree. This does not stop it.
    expect(play(...tap, down("touch"), move(0, 40), up(true)).input.active).toBe(true);
  });

  it("locks with each mouse click, but not with the first tap of a finger (decision 27)", () => {
    /** Can the press that ends after these events lock a node? */
    const locks = (kind: PointerKind, ...events: InputEvent[]): boolean => pressLocks(play(...events, down(kind)).input, kind);
    const tap = [down("touch"), up()];
    expect(locks("mouse")).toBe(true);
    expect(locks("mouse", ...tap)).toBe(true);
    expect(locks("touch")).toBe(false);
    expect(locks("touch", ...tap)).toBe(true);
    // A movement or a pinch of the active tree changes nothing. A mouse that made the tree active does not count for the fingers.
    expect(locks("touch", ...tap, down("touch"), move(0, 40), up())).toBe(true);
    expect(locks("touch", hover(1000))).toBe(false);
    // A swipe is not a tap.
    expect(locks("touch", down("touch"), move(0, 40), up())).toBe(false);
    // After a stop, the next tap is the first one again.
    for (const type of ["stop", "escape"] as const) expect(locks("touch", ...tap, { type })).toBe(false);
  });

  it("only closes the menu “Show” or the list with a click or a tap, and the next one locks", () => {
    const press = (kind: PointerKind): InputEvent => ({ type: "down", id: 1, kind, at: { x: 0, y: 0 }, closes: true });
    const tap = [down("touch"), up()];
    // The tree is active, so without the menu each of these presses locks a node.
    for (const [kind, before] of [["mouse", []], ["touch", tap]] as const) {
      const closing = play(...before, press(kind));
      expect(closing.input.isClick, "it can show the information").toBe(true);
      expect(pressLocks(closing.input, kind)).toBe(false);
      expect(pressLocks(play(...before, press(kind), up(), down(kind)).input, kind)).toBe(true);
      // The start of a drag moves the tree.
      expect(play(...before, press(kind), move(30)).effects).toEqual([{ type: "move", right: 30, down: 0 }]);
      expect(pressLocks(play(...before, press(kind), { type: "cancel", id: 1 }, down(kind)).input, kind)).toBe(true);
    }
    // This tap is also the first tap of a finger, so it makes the tree active.
    expect(pressLocks(play(press("touch"), up(), down("touch")).input, "touch")).toBe(true);
  });

  it("does not take a hold as a tap", () => {
    expect(play(down("touch"), { type: "hold" }, up()).input.active).toBe(false);
  });

  it("does not move an active tree with a finger that shows the information", () => {
    const tap = [down("touch"), up()];
    const held = play(...tap, down("touch"), { type: "hold" }, move(1), move(200, 90));
    expect(held.effects).toEqual([]);
    expect(held.input).toMatchObject({ active: true, held: true, isClick: false });
    // A second finger does nothing, also after the first finger goes up.
    const second = play(...tap, down("touch"), { type: "hold" }, down("touch", 50, 0, 2), move(90, 0, 2), move(30, 0, 1), up(false, 1), move(140, 0, 2), up(false, 2));
    expect(second).toEqual({ input: { ...START_INPUT, active: true, fingers: true }, effects: [] });
    // The browser takes the second finger. The first finger still holds.
    const cancelled = play(...tap, down("touch"), { type: "hold" }, down("touch", 50, 0, 2), { type: "cancel", id: 2 }, move(90, 0, 1));
    expect(cancelled.effects).toEqual([]);
    expect(cancelled.input.held).toBe(true);
    // The next press moves the tree again, also when the browser took the finger.
    for (const end of [up(), { type: "cancel", id: 1 } as const])
      expect(play(...tap, down("touch"), { type: "hold" }, move(40), end, down("touch"), move(30)).effects).toEqual([{ type: "move", right: 30, down: 0 }]);
    // Escape during the hold does not free the finger.
    expect(play(...tap, down("touch"), { type: "hold" }, { type: "escape" }, move(40), up())).toEqual({ input: { ...START_INPUT, stopped: true }, effects: [] });
  });

  it("zooms with two fingers, and continues with one", () => {
    const tap = [down("touch"), up()];
    const two = [...tap, down("touch", 0, 0, 1), down("touch", 100, 0, 2), down("touch", 50, 50, 3)];
    const { input, effects } = play(...two, move(150, 0, 2), move(9, 9, 3), up(false, 2), move(20, 0, 1));
    expect(effects).toEqual([
      { type: "pinch", before: [{ x: 0, y: 0 }, { x: 100, y: 0 }], after: [{ x: 0, y: 0 }, { x: 150, y: 0 }] },
      { type: "move", right: 20, down: 0 },
    ]);
    expect(input.pointers).toHaveLength(1);
    // Two fingers on the tree are not a tap.
    expect(play(down("touch", 0, 0, 1), down("touch", 9, 0, 2), up(false, 1), up(false, 2)).input.active).toBe(false);
  });

  it("has a zoom for the wheel, the lines of a wheel and a pinch", () => {
    expect(wheelFactor({ deltaY: -300, deltaMode: 0, ctrlKey: false })).toBeCloseTo(2);
    expect(wheelFactor({ deltaY: 3, deltaMode: 1, ctrlKey: false })).toBeCloseTo(2 ** -0.33);
    expect(wheelFactor({ deltaY: -100, deltaMode: 0, ctrlKey: true })).toBeCloseTo(wheelFactor({ deltaY: -100, deltaMode: 0, ctrlKey: false }));
    expect(wheelFactor({ deltaY: -5, deltaMode: 0, ctrlKey: true })).toBeGreaterThan(wheelFactor({ deltaY: -5, deltaMode: 0, ctrlKey: false }));
  });

  it("uses the arrow keys, plus and minus, but not the keys of the browser", () => {
    const press = (key: string, ctrlKey = false) => keyAction({ key, ctrlKey, altKey: false, metaKey: false });
    expect(press("ArrowRight")).toEqual({ right: -80, down: 0 });
    expect(press("ArrowUp")).toEqual({ right: 0, down: 80 });
    expect([press("+"), press("="), press("-")]).toEqual([{ factor: 1.5 }, { factor: 1.5 }, { factor: 1 / 1.5 }]);
    expect([press("+", true), press("Tab"), press("Escape")]).toEqual([undefined, undefined, undefined]);
  });
});

describe("the node at a position", () => {
  const size = { width: 1000, height: 600 };
  const node = (id: number, kind: TreeNode["kind"], x: number, y = 0): TreeNode => ({ id, contentId: id, name: `${id}`, stats: [], kind, x, y });
  const tree = passiveTree(data, "Druid", "Druid1");
  const nodes = playerNodes(tree);

  it("finds the node of each middle, in each tree and at each zoom with art", () => {
    for (const { id, className } of data.ascendancies) {
      const all = playerNodes(passiveTree(data, className, id));
      // The main tree is the same for each class, so one tree has a sample of it.
      for (const one of all.filter(({ ascendancyId }, index) => ascendancyId !== undefined || (id === "Druid1" && index % 7 === 0)))
        for (const zoom of [DETAIL_ZOOM, LARGEST_ZOOM]) expect(nodeAt(all, { x: one.x + 100, y: one.y - 50, zoom }, size, { x: 500 - 100 * zoom, y: 300 + 50 * zoom }, REACH.mouse)?.id).toBe(one.id);
    }
  });

  it("uses the size of the node, and the reach at a small zoom", () => {
    const camera = { x: 0, y: 0, zoom: 0.5 };
    const at = (nodesHere: TreeNode[], x: number, zoom = camera.zoom) => nodeAt(nodesHere, { ...camera, zoom }, size, { x: 500 + x * zoom, y: 300 }, REACH.mouse)?.id;
    expect([at([node(1, "small", 0)], 50), at([node(1, "small", 0)], 53)]).toEqual([1, undefined]);
    expect([at([node(1, "keystone", 0)], 108), at([node(1, "keystone", 0)], 111)]).toEqual([1, undefined]);
    // 8 CSS pixels are 200 units here.
    expect([at([node(1, "small", 0)], 199, 0.04), at([node(1, "small", 0)], 201, 0.04)]).toEqual([1, undefined]);
    // The nodes overlap: a point is nearer to the middle of the small node, but it is on the art of the keystone only.
    const overlap = [node(1, "keystone", 0), node(2, "small", 150)];
    expect([at(overlap, 0), at(overlap, 95), at(overlap, 150)]).toEqual([1, 1, 2]);
    expect(at([...overlap].reverse(), 95)).toBe(1);
    expect(at([node(1, "small", 0), node(2, "keystone", 60)], 0)).toBe(1);
  });

  it("ignores mastery pictures, start places and hidden nodes", () => {
    const camera = { x: 0, y: 0, zoom: 0.5 };
    const others = [...tree.nodes.values()].filter(({ kind }) => ["mastery", "start", "ascendancyStart"].includes(kind));
    expect(others.length).toBeGreaterThan(400);
    for (const { x, y, id } of others) expect(nodeAt(nodes, { ...camera, x, y }, size, { x: 500, y: 300 }, REACH.mouse)?.id).not.toBe(id);
    // A node that only the Oracle can see.
    const hidden = nodes.find(({ lock }) => lock?.ascendancyId === "Druid1")!;
    const [own, other] = [nodes, playerNodes(passiveTree(data, "Druid", null))].map((all) => nodeAt(all, { ...camera, x: hidden.x, y: hidden.y }, size, { x: 500, y: 300 }, REACH.mouse)?.id);
    expect(own).toBe(hidden.id);
    expect(other).not.toBe(hidden.id);
  });
});

describe("the place of the information", () => {
  it("is always inside the view, and beside the node when there is space", () => {
    const box = { width: 352, height: 240 };
    for (const view of [{ width: 1700, height: 860 }, { width: 380, height: 600 }]) for (let x = -50; x <= view.width + 50; x += 50) for (let y = -50; y <= view.height + 50; y += 50) {
      const at = boxPlace({ x, y, radius: 20 }, box, view);
      expect(at.x >= 0 && at.y >= 0 && at.x + box.width <= view.width && at.y + box.height <= view.height - 56, JSON.stringify({ x, y, at })).toBe(true);
      // It does not cover the node in a wide view.
      if (view.width === 1700 && x >= 0 && x <= view.width) expect(at.x >= x + 20 || at.x + box.width <= x - 20).toBe(true);
    }
    expect(boxPlace({ x: 190, y: 400, radius: 20 }, box, { width: 380, height: 600 }).y + box.height).toBeLessThanOrEqual(380);
  });

  it("does not go below the list", () => {
    const [box, view] = [{ width: 288, height: 240 }, { width: 1048, height: 700, covered: 360 }];
    for (let x = 360; x <= 1048; x += 40) for (let y = 0; y <= 700; y += 50) expect(boxPlace({ x, y, radius: 20 }, box, view).x).toBeGreaterThan(360);
    // A selected node is in the middle of the free part. The information is beside it.
    expect(boxPlace({ x: 704, y: 350, radius: 33 }, { width: 288, height: 600 }, view)).toEqual({ x: 745, y: 36 });
  });

  it("is lower when it would cover a selected node in a narrow view", () => {
    const view = { width: 360, height: 400 };
    const node = { x: 180, y: 200, radius: 15 };
    expect(boxPlace(node, { width: 344, height: 300 }, view, true)).toEqual({ x: 8, y: 8, height: 169 });
    expect(boxPlace(node, { width: 344, height: 100 }, view, true).height).toBeUndefined();
    // The player cannot scroll the information of a hover, so it keeps its height.
    expect(boxPlace(node, { width: 344, height: 300 }, view).height).toBeUndefined();
  });
});

describe("the search", () => {
  const tree = passiveTree(data, "Witch", null);

  it("finds a node by its name", () => {
    for (const searched of ["Avatar of Fire", "  avatar  OF fire "]) {
      const [first] = searchNodes(tree, searched)!;
      expect(first).toMatchObject({ node: { id: 18684, kind: "keystone" } });
      expect(first!.text).toBeUndefined();
    }
  });

  it("finds each node with the game text, after the names", () => {
    const results = searchNodes(tree, "deal no non-fire damage")!;
    expect(results.map(({ node }) => node.id)).toEqual([18684]);
    expect(results[0]!.text).toContain("Deal no Non-Fire Damage");
    const contains = ({ name, stats, options = [] }: TreeNode) => [name, ...stats, ...options.flatMap((option) => [option.name, ...option.stats])].some((one) => one.toLowerCase().replace(/\s+/g, " ").includes("minion"));
    const minions = searchNodes(tree, "minion")!;
    expect(minions.map(({ node }) => node.id).sort()).toEqual(playerNodes(tree).filter(contains).map(({ id }) => id).sort());
    const firstText = minions.findIndex((one) => one.text !== undefined);
    expect(firstText).toBeGreaterThan(0);
    expect(minions.slice(firstText).every((one) => one.text !== undefined)).toBe(true);
  });

  it("finds an option, and only nodes that the character can see", () => {
    const infernalist = passiveTree(data, "Witch", "Witch1");
    expect(searchNodes(infernalist, "Surrender to Beidat")![0]).toMatchObject({ node: { name: "Infernal Covenant" } });
    expect(searchNodes(tree, "Surrender to Beidat")).toEqual([]);
  });

  it("finds a name with an accent, with and without the accent", () => {
    const spiritWalker = passiveTree(data, "Huntress", "Huntress2");
    for (const searched of ["morrigan", "Mórrigan", "MO\u0301RRIGAN"]) expect(searchNodes(spiritWalker, searched)!.map(({ node }) => node.name)).toContain("The Mórrigan's Balance");
  });

  it("has no result for an empty field, and an empty list for an unknown text", () => {
    expect(searchNodes(tree, "  ")).toBeUndefined();
    expect(searchNodes(tree, "no such text")).toEqual([]);
  });

  it("shows the number and a list with a limit", () => {
    const show = (searched: string, selected?: number) => renderToStaticMarkup(<ResultList tree={tree} results={searchNodes(tree, searched)!} selected={selected} onSelect={() => undefined} onClose={() => undefined} />);
    expect(text(show("Avatar of Fire"))).toBe("1 node found Hide list Avatar of Fire Keystone");
    expect(text(show("no such text"))).toBe("No node has this text. Hide list");
    const long = show("damage");
    expect([...long.matchAll(/<li>/g)]).toHaveLength(LIST_STEP);
    expect(text(long)).toContain("Show 100 more");
    expect(long).not.toContain("aria-current");
    // The list opens again with the selected node, also when it is not one of the first nodes.
    const results = searchNodes(tree, "damage")!;
    const again = show("damage", results[250]!.node.id);
    expect([...again.matchAll(/<li>/g)]).toHaveLength(300);
    expect([...again.matchAll(/<button[^>]*aria-current="true"[^>]*>(.*?)<\/button>/gs)].map((match) => text(match[1]!))).toEqual([expect.stringContaining(results[250]!.node.name.replace(/\s+/g, " "))]);
  });

  it("removes the selection with a click on a different node", () => {
    const tree = passiveTree(data, "Sorceress", null);
    const [first, second] = searchNodes(tree, "energy shield")!.map(({ node }) => node);
    const selection = { node: first! };
    expect(selectionAfterClick(selection, first!)).toBe(selection);
    expect(selectionAfterClick(selection, second!)).toBeUndefined();
    expect(selectionAfterClick(undefined, second!)).toBeUndefined();
  });

  it("removes the selection with each change of the tree", () => {
    const before = passiveTree(data, "Sorceress", "Sorceress1");
    for (const node of [searchNodes(before, "damage")!.find((one) => one.node.ascendancyId !== undefined)!.node, before.nodes.get(18684)!]) {
      const selection = { node };
      expect(validSelection(before, selection)).toBe(selection);
      // Another sample, no ascendancy, and the same character again. The keystone is in each tree.
      for (const [className, ascendancyId] of [["Duelist", null], ["Sorceress", null], ["Sorceress", "Sorceress1"]] as const) expect(validSelection(passiveTree(data, className, ascendancyId), selection)).toBeUndefined();
    }
    expect(validSelection(before, undefined)).toBeUndefined();
  });

  it("opens the list with a focus from the page and a click, but not when the player comes back to the window", () => {
    const onOpen = vi.fn();
    const { children } = (SearchField({ id: "search", text: "fire", results: [], onText: () => undefined, onOpen }) as ReactElement<{ children: ReactElement<{ onFocus?: (event: object) => void; onClick?: () => void }>[] }>).props;
    const { onFocus, onClick } = children.find(({ props }) => props.onFocus !== undefined)!.props;
    onFocus!({ relatedTarget: null });
    expect(onOpen).not.toHaveBeenCalled();
    onFocus!({ relatedTarget: {} });
    expect(onOpen).toHaveBeenCalledTimes(1);
    onClick!();
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it("gives the number of results to a screen reader", () => {
    const field = (searched: string) => text(renderToStaticMarkup(<SearchField id="search" text={searched} results={searchNodes(tree, searched)} onText={() => undefined} onOpen={() => undefined} />));
    expect(field("Avatar of Fire")).toBe("Search the tree 1 node found");
    expect(field("")).toBe("Search the tree");
    expect(resultText(searchNodes(tree, "damage"))).toMatch(/^1,?\d+ nodes found$/);
  });
});

describe("the information of a node", () => {
  /** The information of a hover, for a build without a skill. */
  const show = (tree: SharedTree, id: number, match = matchTree(effects, tree.nodes.values(), { set: { main: null, offHand: null }, mainSkill: null, otherSkills: [], mainDefence: null, secondDefence: null, preferences: [] })) =>
    text(renderToStaticMarkup(<NodeInfo tree={tree} node={tree.nodes.get(id)!} match={match} locks={new Set()} isOpen={false} onLock={() => undefined} onShow={() => undefined} />));
  const named = (tree: PassiveTree, name: string) => [...tree.nodes.values()].find((one) => one.name === name)!.id;
  const druid = passiveTree(data, "Druid", "Druid1");

  it("has the name, the kind and the full game text without link marks", () => {
    expect(show(druid, 18684)).toMatch(/^Avatar of Fire Keystone Click to lock this node\. 75% of Damage Converted to Fire Damage Deal no Non-Fire Damage No answer yet Select a main skill to get this answer\.$/);
    for (const { id, className } of data.ascendancies) {
      const tree = passiveTree(data, className, id);
      const match = matchTree(effects, tree.nodes.values(), { set: { main: null, offHand: null }, mainSkill: null, otherSkills: [], mainDefence: null, secondDefence: null, preferences: [] });
      for (const { id: nodeId, name, stats, ascendancyId } of playerNodes(tree)) {
        // The main tree is the same for each class, except for the replacements.
        if (ascendancyId === undefined && id !== "Druid1" && tree.nodes.get(nodeId)!.contentId === nodeId) continue;
        const shown = show(tree, nodeId, match);
        expect(shown).not.toMatch(/\[[^\]]*\||<[a-z]+>\{|undefined|that is not on this tree/);
        for (const one of [name, ...stats]) expect(shown.replaceAll("&amp;", "&").replaceAll("&quot;", '"')).toContain(one.replace(/\s+/g, " ").trim());
      }
    }
  });

  it("shows the lock of an Oracle node and the name of the necessary node", () => {
    const oracle = playerNodes(druid).filter(({ lock }) => lock?.ascendancyId === "Druid1");
    expect(oracle).toHaveLength(176);
    for (const { id } of oracle) expect(show(druid, id)).toContain("Needs a different node first It needs this node: The Unseen Path.");
  });

  it("does not say if one or all nodes are necessary, and names an option with its node", () => {
    expect(show(druid, named(druid, "Master of the Arena"))).toMatch(/Needs a different node first The data names these nodes for the lock: Champion of \w+, Champion of \w+\. It does not show if one or all of them are necessary\.$/);
    const arms = passiveTree(data, "Duelist", "Duelist1");
    expect(show(arms, 29066)).toContain("It needs this node: Redblade (option of Lessons in War).");
  });

  it("shows the options, also when they are nodes near the node", () => {
    expect(show(passiveTree(data, "Witch", "Witch1"), 18158)).toMatch(/^Infernal Covenant Ascendancy notable Click to lock this node\. Options Surrender to Beidat .+ Surrender to Ghorr .+ Surrender to K'Tash /);
    const pathfinder = passiveTree(data, "Ranger", "Ranger3");
    expect(show(pathfinder, 16433)).toMatch(/Options .*Path of the Sorceress/);
    expect(show(pathfinder, 12795)).toContain("Path of the Sorceress Option of Path Seeker");
  });

  it("shows each node of a place that depends on the class, with its classes and without a lock (decision 24)", () => {
    const tree = sharedTree(data);
    const places = playerNodes(tree).filter(({ classNodes }) => classNodes !== undefined);
    expect(places).toHaveLength(156);
    const match = matchTree(effects, tree.nodes.values(), { set: { main: null, offHand: null }, mainSkill: null, otherSkills: [], mainDefence: null, secondDefence: null, preferences: [] });
    for (const node of places) {
      const shown = show(tree, node.id, match);
      expect(shown).toContain("depends on the class The classes have different nodes at this place");
      expect(shown).not.toMatch(/Click to lock|has no game text|undefined/);
      const variants = variantsOf(node);
      expect(variants.flatMap(({ classes }) => classes).sort()).toEqual(data.classes.map(({ name }) => name).sort());
      if (variants.length > 1) for (const { classes, name } of variants) expect(shown).toContain(`${classes.join(", ")} ${name}`);
      else expect(shown).toContain("the text is the same. ".trim());
    }
    // The Huntress has Reflex Action at the place of Eagle Eye. The search finds the place by both names and by a text of one class.
    const place = places.find(({ classNodes }) => classNodes!.some(({ name }) => name === "Reflex Action"))!;
    expect(show(tree, place.id, match)).toMatch(/Huntress Reflex Action/);
    expect(show(tree, place.id, match)).toContain("Select a class to lock its node.");
    for (const { name, stats } of place.classNodes!) {
      expect(searchNodes(tree, name)!.map(({ node }) => node)).toContain(place);
      expect(searchNodes(tree, stats[0]!)!.map(({ node }) => node)).toContain(place);
    }
  });

  it("says that a jewel socket has no game text", () => {
    expect(show(druid, named(druid, "Jewel Socket"))).toBe("Jewel Socket Jewel socket The data has no game text for this node.");
  });
});

describe("the parts that the page draws", () => {
  class FakePath {
    parts = 0;
    moveTo() { this.parts += 1; }
    lineTo() {}
    arc() {}
  }
  beforeEach(() => void vi.stubGlobal("Path2D", FakePath));
  afterEach(() => void vi.unstubAllGlobals());

  const draw = (className: string, ascendancyId: string | null, camera: TreeCamera, size: ViewSize, searched = "", selected?: number, own?: (tree: PassiveTree, art: CanvasImageSource) => TreeMarks) => {
    const tree = passiveTree(data, className, ascendancyId);
    const picture = (ascendancyId === null ? data.classes.find(({ name }) => name === className) : data.ascendancies.find(({ id }) => id === ascendancyId))!.picture;
    const scene = treeScene(tree, data, picture);
    const images = new Map([data.art.circle.file, data.art.frames.file, data.art.icons.file, data.art.masteryIcons.file, picture!.file].map((name) => [name, { name } as unknown as CanvasImageSource]));
    const drawn: { name: string; from: number; cell: number; x: number; y: number; width: number; height: number; alpha: number }[] = [];
    const circles: { x: number; y: number; radius: number }[] = [];
    const strokes: { colour: string; width: number }[] = [];
    let alphaChanges = 0;
    let alpha = 1;
    const filled: { path: unknown; alpha: number }[] = [];
    const results = searchNodes(tree, searched)?.map(({ node }) => node);
    const context: FakePath & { globalAlpha: number; strokeStyle: string; lineWidth: number } = Object.assign(new FakePath(), {
      globalAlpha: 1,
      strokeStyle: "",
      lineWidth: 0,
      setTransform() {}, fillRect() {}, beginPath() { circles.length = 0; },
      stroke: () => void strokes.push({ colour: context.strokeStyle, width: context.lineWidth }),
      fill: (path: unknown) => void filled.push({ path, alpha: context.globalAlpha }),
      arc: (x: number, y: number, radius: number) => void circles.push({ x, y, radius }),
      drawImage: (image: { name: string }, ...[from, , cell, , x, y, width, height]: [number, number, number, number, number, number, number, number]) => void drawn.push({ name: image.name, from, cell, x, y, width, height, alpha: context.globalAlpha }),
    });
    Object.defineProperty(context, "globalAlpha", { get: () => alpha, set: (next: number) => { alpha = next; alphaChanges += 1; } });
    const art = { name: "rings" } as unknown as CanvasImageSource;
    drawTree(context as unknown as CanvasRenderingContext2D, scene, images, camera, size, 1, own ? own(tree, art) : results && treeMarks(results, selected !== undefined, art));
    if (selected !== undefined) drawSelected(context as unknown as CanvasRenderingContext2D, selectedMark(tree.nodes.get(selected)!), camera, size, 1);
    const rings = drawn.filter(({ name }) => name === "rings").map(({ from, cell, x, y, width }) => ({ x: Math.round(x + width / 2), y: Math.round(y + width / 2), width, from, cell }));
    const ringAlphas = drawn.filter(({ name }) => name === "rings").map((ring) => ring.alpha);
    return { ringAlphas, tree, scene, drawn: drawn.filter(({ name }) => name !== "rings"), rings, circles, strokes, filled, results, alphaChanges, lines: context.parts };
  };

  it("puts a ring around each result and dims the other nodes, with the art and with the dots", () => {
    const size = { width: 1880, height: 860 };
    const camera = { x: 0, y: 0, zoom: DETAIL_ZOOM };
    const detailed = draw("Witch", null, camera, size, "fire damage");
    const visible = detailed.results!.filter(({ x, y }) => Math.abs(x) < 940 / camera.zoom && Math.abs(y) < 430 / camera.zoom);
    expect(visible.length).toBeGreaterThan(20);
    for (const node of visible) expect(detailed.rings.filter(({ x, y }) => x === Math.round(node.x) && y === Math.round(node.y))).toHaveLength(1);
    for (const { width } of detailed.rings) expect(width).toBeGreaterThan((2 * 7) / camera.zoom);
    const frames = detailed.drawn.filter(({ name }) => name === data.art.frames.file);
    const bright = new Set(detailed.results!.map(({ x, y }) => `${Math.round(x)} ${Math.round(y)}`));
    for (const { x, y, width, height, alpha } of frames) expect(alpha).toBe(bright.has(`${Math.round(x + width / 2)} ${Math.round(y + height / 2)}`) ? 1 : 0.3);

    const small = draw("Witch", null, { x: 0, y: 0, zoom: 0.03 }, size, "fire damage");
    expect(small.rings).toHaveLength(small.results!.length);
    for (const { width } of small.rings) expect(width * 0.03).toBeGreaterThan(14);
    expect(small.filled.map(({ alpha }) => alpha)).toEqual([0.3, 0.3, 0.3, 0.3, 1, 1, 1, 1]);
    expect(small.filled.slice(4).reduce((sum, { path }) => sum + (path as FakePath).parts, 0)).toBe(small.results!.length);

    const none = draw("Witch", null, camera, size);
    expect(none.drawn.every(({ alpha }) => alpha === 1)).toBe(true);
  });

  it("does not make a path with all rings, and does not change the canvas state for each node", () => {
    const size = { width: 1048, height: 720 };
    for (const zoom of [0.03, DETAIL_ZOOM, 0.2, LARGEST_ZOOM]) {
      const [none, damage] = [draw("Witch", null, { x: 0, y: 0, zoom }, size), draw("Witch", null, { x: 0, y: 0, zoom }, size, "damage")];
      expect(damage.results!.length).toBeGreaterThan(1500);
      expect(damage.lines).toBe(none.lines);
      expect(damage.strokes).toEqual(none.strokes);
      expect(damage.alphaChanges).toBeLessThanOrEqual(4);
    }
  });

  it("gives each ring the correct radius and width of the line, at each zoom", () => {
    // The circles in the picture of the rings.
    const circles: { x: number; radius: number; line: number }[] = [];
    const context = { lineWidth: 0, strokeStyle: "", beginPath() {}, stroke() {}, arc: (x: number, _y: number, radius: number) => void circles.push({ x, radius, line: context.lineWidth }) };
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => context }) });
    ringArt();
    const results = searchNodes(passiveTree(data, "Witch", null), "damage")!.map(({ node }) => node);
    for (const shape of ["small", "notable", "keystone"] as const) for (const zoom of [0.03, DETAIL_ZOOM, 0.2, LARGEST_ZOOM]) {
      const node = results.find((one) => shapeOf(one) === shape)!;
      const ring = draw("Witch", null, { x: node.x, y: node.y, zoom }, { width: 1048, height: 720 }, "damage").rings.find(({ x, y }) => x === Math.round(node.x) && y === Math.round(node.y))!;
      const circle = circles.find(({ x }) => x > ring.from && x < ring.from + ring.cell)!;
      const scale = (ring.width / ring.cell) * zoom;
      const [radius, line] = [Math.max(radiusOf(node) * 1.2 * zoom, 7), Math.max(9 * zoom, 2.5)];
      expect(Math.abs((circle.radius * scale) / radius - 1), `radius of ${shape} at ${zoom}`).toBeLessThan(0.01);
      expect(Math.abs((circle.line * scale) / line - 1), `line of ${shape} at ${zoom}`).toBeLessThan(0.18);
      // The circle is inside its part of the picture.
      expect(circle.radius + circle.line / 2).toBeLessThan(ring.cell / 2);
    }
  });

  it("puts the only ring around the selected node, and keeps the other results bright", () => {
    const size = { width: 1048, height: 720 };
    for (const zoom of [0.03, DETAIL_ZOOM, 0.2, LARGEST_ZOOM]) {
      const camera = { x: -10198.3, y: 3732.13, zoom };
      const [all, one] = [draw("Witch", null, camera, size, "fire damage"), draw("Witch", null, camera, size, "fire damage", 18684)];
      expect(all.rings.length).toBeGreaterThan(0);
      expect(one.rings).toEqual([]);
      expect(one.circles).toHaveLength(1);
      expect(one.circles[0]).toMatchObject({ x: -10198.3, y: 3732.13 });
      expect(one.circles[0]!.radius * zoom).toBeGreaterThanOrEqual(13 - 1e-9);
      const last = one.strokes.at(-1)!;
      expect(last.colour).toBe("#f0bf78");
      expect(last.width * zoom).toBeGreaterThanOrEqual(4 - 1e-9);
      expect([one.drawn, one.filled.map(({ alpha }) => alpha)]).toEqual([all.drawn, all.filled.map(({ alpha }) => alpha)]);
    }
  });

  it("gives a clear mark, a weaker mark and a ring for each lock", () => {
    const size = { width: 1880, height: 860 };
    const nodesOf = (tree: PassiveTree) => {
      const inView = playerNodes(tree).filter(({ x, y }) => Math.abs(x) < 4000 && Math.abs(y) < 4000);
      return { clear: inView.slice(0, 20), weak: inView.slice(20, 50), locked: inView.slice(60, 62) };
    };
    const own = (tree: PassiveTree, art: CanvasImageSource) => {
      const { clear, weak, locked } = nodesOf(tree);
      return answerMarks(clear, weak, art, locked);
    };
    const { clear, weak, locked } = nodesOf(passiveTree(data, "Witch", null));
    const detailed = draw("Witch", null, { x: 0, y: 0, zoom: DETAIL_ZOOM }, size, "", undefined, own);
    expect(detailed.rings).toHaveLength(50);
    const ringAlphas = detailed.ringAlphas;
    expect(ringAlphas.filter((alpha) => alpha === 1)).toHaveLength(clear.length);
    expect(ringAlphas.filter((alpha) => alpha === 0.5)).toHaveLength(weak.length);
    expect(detailed.circles.map(({ x, y }) => [x, y])).toEqual(locked.map(({ x, y }) => [x, y]));
    expect(detailed.strokes.at(-1)!.colour).toBe("#fff1d6");
    expect(detailed.alphaChanges).toBeLessThanOrEqual(8);

    // With the full tree in the view, only the dots show the answers, and each lock has a ring of 9 pixels or more.
    const small = draw("Witch", null, { x: 0, y: 0, zoom: 0.03 }, size, "", undefined, own);
    expect(small.rings).toEqual([]);
    expect(small.filled.map(({ alpha }) => alpha)).toEqual([0.3, 0.3, 0.3, 0.3, 0.5, 0.5, 0.5, 0.5, 1, 1, 1, 1]);
    const parts = (from: number, to: number) => small.filled.slice(from, to).reduce((sum, { path }) => sum + (path as FakePath).parts, 0);
    expect([parts(4, 8), parts(8, 12)]).toEqual([weak.length, clear.length]);
    for (const { radius } of small.circles) expect(radius * 0.03).toBeGreaterThanOrEqual(9 - 1e-9);
  });

  it("keeps the ring of a lock without another mark, and then no node is dim", () => {
    for (const zoom of [0.03, DETAIL_ZOOM]) {
      const { drawn, filled, circles } = draw("Witch", null, { x: 0, y: 0, zoom }, { width: 1880, height: 860 }, "", undefined, (tree, art) => ringMarks(art, [tree.nodes.get(18684)!]));
      expect(drawn.every(({ alpha }) => alpha === 1)).toBe(true);
      expect(filled.every(({ alpha }) => alpha === 1)).toBe(true);
      expect(circles).toHaveLength(1);
    }
  });

  it("draws the nodes and the lines in the view, and no others", () => {
    const [camera, size] = [{ x: 3000, y: -2000, zoom: 0.2 }, { width: 1000, height: 600 }];
    const { tree, drawn, lines } = draw("Witch", "Witch3b", camera, size);
    const [left, top, right, bottom] = [500, -3500, 5500, -500];
    const frames = drawn.filter(({ name }) => name === data.art.frames.file);
    const middles = new Set(frames.map(({ x, y, width, height }) => `${Math.round(x + width / 2)} ${Math.round(y + height / 2)}`));
    for (const { x, y, kind } of tree.nodes.values()) {
      if (kind === "start" || kind === "mastery") continue;
      if (x > left && x < right && y > top && y < bottom) expect(middles.has(`${Math.round(x)} ${Math.round(y)}`)).toBe(true);
    }
    for (const { x, y, width, height } of drawn) expect(x <= right && y <= bottom && x + width >= left && y + height >= top).toBe(true);
    expect(frames.length).toBeGreaterThan(100);
    expect(frames.length).toBeLessThan(1000);
    const visible = tree.lines.filter(({ from, to }) => [from, to].some(({ x, y }) => x > left && x < right && y > top && y < bottom));
    expect(lines).toBeGreaterThanOrEqual(visible.length);
    expect(lines).toBeLessThan(tree.lines.length / 2);
  });

  it("hides the small details at a small zoom, and leaves out a picture that is not loaded", () => {
    const size = { width: 1880, height: 860 };
    const { drawn, scene } = draw("Witch", null, { x: 0, y: 0, zoom: 0.03 }, size);
    expect(drawn.map(({ name }) => name)).toEqual(["background-witch.webp", "group-background.webp"]);
    expect(scene.dots.map(({ path }) => (path as unknown as FakePath).parts).reduce((sum, count) => sum + count, 0)).toBe(scene.nodes.length);
    expect(draw("Witch", null, { x: 0, y: 0, zoom: DETAIL_ZOOM }, size).drawn.length).toBeGreaterThan(1000);
    expect(() => drawTree({ setTransform() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, arc() {}, stroke() {}, fill() {} } as unknown as CanvasRenderingContext2D, scene, new Map(), { x: 0, y: 0, zoom: 0.2 }, size, 1)).not.toThrow();
  });

  it("has a frame and a picture for each node of each character, and no start place", () => {
    for (const { id, className } of data.ascendancies) {
      const { tree, scene } = draw(className, id, { x: 0, y: 0, zoom: 0.03 }, { width: 100, height: 100 });
      expect(scene.nodes).toHaveLength([...tree.nodes.values()].filter(({ kind }) => kind !== "start" && kind !== "mastery").length);
      for (const { sprites } of [...scene.nodes, ...scene.masteries]) for (const { frame, width } of sprites) expect(frame.length === 4 && width > 0).toBe(true);
    }
  });

  it("puts the full arc in the box of its line", () => {
    for (const line of passiveTree(data, "Druid", "Druid1").lines) {
      if (line.arc === undefined) continue;
      const { left, top, right, bottom } = lineBox(line);
      const { x, y, radius, start, end } = line.arc;
      for (let part = 0; part <= 10; part += 1) {
        const angle = start + ((end - start) * part) / 10;
        const [atX, atY] = [x + radius * Math.cos(angle), y + radius * Math.sin(angle)];
        expect(atX > left - 0.2 && atX < right + 0.2 && atY > top - 0.2 && atY < bottom + 0.2).toBe(true);
      }
    }
  });
});
