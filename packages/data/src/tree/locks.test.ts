// The check of the locks with small made-up trees and known answers.
import { describe, expect, it } from "vitest";
import { canLock, checkLocks, classLocks, type LockCheck } from "./locks.js";
import type { TreeData, TreeDataNode } from "./schema.js";
import { passiveTree, sharedTree } from "./tree.js";

const node = (id: number, more: Partial<TreeDataNode> = {}): TreeDataNode => ({ id, name: `Node ${id}`, stats: [], kind: "small", x: id * 10, y: 0, ...more });
const NOTABLE = { kind: "notable" } as const;
const IN_A1 = { ascendancyId: "A1" };
const options = [{ id: 901, name: "Left", stats: [] }, { id: 902, name: "Right", stats: [] }];
/** 1-3-4-5(notable), 4-6-7(notable), 5 and 7 are 3 and 4 points from the start 1. 8 is a notable without a connection. 2 is the start of class Two, and 9 is a notable behind it. */
const NODES = [
  node(1, { kind: "start" }), node(2, { kind: "start" }), node(3), node(4), node(5, NOTABLE), node(6), node(7, NOTABLE), node(8, { kind: "keystone" }), node(9, NOTABLE),
  node(20, { ...IN_A1, kind: "ascendancyStart" }), node(21, { ...IN_A1, ...NOTABLE, options }), node(22, { ...IN_A1, ...NOTABLE, lock: { nodes: [901] } }), node(23, { ...IN_A1, ...NOTABLE, lock: { nodes: [902] } }), node(24, { ...IN_A1, ...NOTABLE }),
];
const LINKS: [number, number][] = [[1, 3], [3, 4], [4, 5], [4, 6], [6, 7], [3, 2], [2, 9], [20, 21], [21, 22], [21, 23], [20, 24]];
type Changes = Record<number, Partial<TreeDataNode>>;
const dataOf = (changes: Changes = {}, more: TreeDataNode[] = [], links: [number, number][] = []): TreeData => ({
  schemaVersion: "1.0",
  commit: "test",
  nodes: [...NODES.map((one) => ({ ...one, ...changes[one.id] })), ...more],
  links: [...LINKS, ...links].map(([from, to]) => ({ from, to })),
  classes: [{ name: "One", start: 1, replacements: [] }, { name: "Two", start: 2, replacements: [{ place: 5, id: 500, name: "Other Five", stats: [], kind: "notable" }] as TreeData["classes"][number]["replacements"] }],
  ascendancies: [{ id: "A1", name: "First", className: "One", nodesOf: "A1", replacements: [] }],
  art: { unitsPerPixel: 2, background: "", circle: { file: "", frame: [0, 0, 1, 1] }, frames: { file: "", frames: {} }, icons: { file: "", frames: [] }, masteryIcons: { file: "", frames: [] } },
});
const check = (locks: number[], points: { passive?: number; ascendancy?: number } = {}, data = dataOf(), of: [string, string | null] = ["One", "A1"]): LockCheck =>
  checkLocks(data, passiveTree(data, ...of), locks, { passive: 100, ascendancy: 8, ...points });
const short = ({ answer, reasons }: LockCheck) => [answer, ...reasons.map(({ text }) => text)];
const distances = ({ places }: LockCheck) => places.map(({ distance }) => distance && [distance.points, distance.atLeast, distance.of]);

describe("the points of the locks", () => {
  it("accepts one lock exactly at the limit, and refuses it one above the limit", () => {
    expect(short(check([7], { passive: 4 }))).toEqual(["possible"]);
    expect(short(check([7], { passive: 3 }))).toEqual(["not possible", "Node 7 needs at least 4 passive points, and the character has 3."]);
    expect(short(check([24], { ascendancy: 1 }))).toEqual(["possible"]);
    expect(short(check([24], { ascendancy: 0 }))).toEqual(["not possible", "Node 24 needs at least 1 ascendancy points, and the character has 0."]);
  });

  it("shares the path of two locks, and does not refuse them if only the simple route is too long", () => {
    expect(short(check([7, 5], { passive: 5 }))).toEqual(["possible"]);
    expect(short(check([7, 5], { passive: 4 }))).toEqual(["not known yet", "The tool tried only a simple route. The tree needs 5 passive points, and the character has 4."]);
  });

  it("gives the shortest distance, and says if a lock of the game can make it longer", () => {
    expect(distances(check([5, 7, 24, 22, 8]))).toEqual([[3, false, "passive"], [4, false, "passive"], [1, false, "ascendancy"], [2, true, "ascendancy"], null]);
    // A shorter path through a locked node, and a free node.
    const shorter = dataOf({ 6: { free: true } }, [node(10, { lock: { nodes: [6] } })], [[1, 10], [10, 5]]);
    expect(distances(check([5, 7], {}, shorter))).toEqual([[2, true, "passive"], [3, false, "passive"]]);
    expect(distances(check([7], {}, dataOf({ 6: { free: true } })))).toEqual([[3, false, "passive"]]);
  });

  it("is possible without a lock, and counts a double lock one time", () => {
    expect(check([])).toEqual({ answer: "possible", reasons: [], places: [] });
    expect(check([5, 5], { passive: 3 })).toMatchObject({ answer: "possible", places: [{ id: 5 }] });
  });
});

describe("the place and the path of a lock", () => {
  it("refuses a lock without a path, also behind the start of another class", () => {
    expect(short(check([5, 8]))).toEqual(["not possible", "Node 8 has no path from the start."]);
    expect(short(check([9]))).toEqual(["not possible", "Node 9 has no path from the start."]);
  });

  it("does not refuse it if a node of the ascendancy changes the rule", () => {
    for (const more of [{ freesOthers: true }, { points: "more" }] as const) {
      expect(short(check([8], {}, dataOf({ 24: more })))).toEqual(["not known yet", "Node 8 has no path from the start."]);
      expect(short(check([7], { passive: 3 }, dataOf({ 24: more }))), JSON.stringify(more)).toEqual(["not known yet", "Node 7 needs at least 4 passive points, and the character has 3."]);
    }
    // A second start (Path Seeker).
    expect(check([8], {}, dataOf({}, [], [[24, 8]])).answer).toBe("not known yet");
    expect(short(check([24], { ascendancy: 0 }, dataOf({ 24: { points: "more" } })))[0]).toBe("not possible");
  });

  it("finds the lock without a place after a change of the class or the ascendancy, with its name", () => {
    // Class Two has a different node at place 5. The lock does not change to that node.
    const two = check([5, 7], {}, dataOf(), ["Two", null]);
    expect(short(two)).toEqual(["not possible", "Node 5 is not on the tree of Two."]);
    expect(two.places.map(({ id, name, node: at }) => [id, name, at?.id ?? null])).toEqual([[5, "Node 5", null], [7, "Node 7", 7]]);
    expect(check([500], {}, dataOf(), ["Two", null])).toMatchObject({ answer: "possible", places: [{ id: 500, name: "Other Five", node: { id: 5 } }] });
    expect(short(check([500, 24]))).toEqual(["not possible", "Other Five is not on the tree of One / First."]);
    expect(short(check([24], {}, dataOf(), ["One", null]))).toEqual(["not possible", "Node 24 is not on the tree of One."]);
    expect(short(check([77]))[1]).toBe("An unknown passive is not on the tree of One / First.");
  });
});

describe("the locks of the game", () => {
  it("takes the node with the option first", () => {
    expect(short(check([22], { ascendancy: 2 }))).toEqual(["possible"]);
    // 25 is next to the start, but it needs 24 first.
    const later = dataOf({}, [node(25, { ...IN_A1, ...NOTABLE, lock: { nodes: [24] } })], [[20, 25]]);
    expect(short(check([25], { ascendancy: 2 }, later))).toEqual(["possible"]);
    expect(short(check([25], { ascendancy: 1 }, later))[0]).toBe("not known yet");
  });

  it("refuses two locks that need different options of one node", () => {
    const both = check([22, 23]);
    expect(short(both)).toEqual(["not possible", "Node 22 and Node 23 need different options of Node 21, and it can have only one."]);
    expect(both.reasons[0]!.locks).toEqual([22, 23]);
    expect(check([22, 21]).answer).toBe("possible");
  });

  it("does not know it if a node names more than one node or option", () => {
    expect(short(check([22, 23], {}, dataOf({ 23: { lock: { nodes: [902, 24] } } })))[0]).toBe("not known yet");
    // The node needs itself.
    expect(short(check([7], {}, dataOf({ 6: { lock: { nodes: [7] } } })))).toEqual(["not known yet", "The tool found no simple route to Node 7."]);
  });

  it("does not know it if a locked node changes the kind of the points", () => {
    expect(check([5, 24], {}, dataOf({ 24: { points: "weaponSet" } }))).toMatchObject({ answer: "not known yet", reasons: [{ text: expect.stringContaining("weapon set points") }] });
  });
});

it("permits a lock for a notable and a keystone only", () => {
  expect(["start", "ascendancyStart", "small", "attribute", "notable", "keystone", "jewel", "mastery"].filter((kind) => canLock({ kind: kind as TreeDataNode["kind"] }))).toEqual(["notable", "keystone"]);
});

describe("the locks without a class", () => {
  const all = (locks: number[], points = { passive: 100, ascendancy: 8 }, data = dataOf()) => data.classes.map(({ name }) => { const { answer, ascendancies } = classLocks(data, name, locks, points); return [name, answer, ...ascendancies]; });

  it("answers for each class, and names an ascendancy only if the class needs it", () => {
    expect(all([7])).toEqual([["One", "possible"], ["Two", "possible"]]);
    // Class Two has a different node at place 5.
    expect(all([5])).toEqual([["One", "possible"], ["Two", "not possible"]]);
    expect(all([500])).toEqual([["One", "not possible"], ["Two", "possible"]]);
    expect(all([5, 24])).toEqual([["One", "possible", "First"], ["Two", "not possible"]]);
    expect(all([5, 500])).toEqual([["One", "not possible"], ["Two", "not possible"]]);
  });

  it("says not known yet if one answer of the class is open", () => {
    expect(all([7, 5], { passive: 4, ascendancy: 8 })).toEqual([["One", "not known yet"], ["Two", "not possible"]]);
    // Only the ascendancy can give more points.
    expect(all([7], { passive: 3, ascendancy: 8 }, dataOf({ 24: { points: "more" } }))).toEqual([["One", "not known yet", "First"], ["Two", "not possible"]]);
  });

  it("has no lock for a place where the classes have different nodes", () => {
    const { nodes } = sharedTree(dataOf());
    expect(nodes.get(5)).toMatchObject({ contentId: 5, stats: [], kind: "notable", name: "Node 5 or Other Five", classNodes: [{ contentId: 5, classes: ["One"] }, { contentId: 500, classes: ["Two"] }] });
    expect([5, 7].map((id) => canLock(nodes.get(id)!))).toEqual([false, true]);
    expect([...nodes.values()].some(({ ascendancyId }) => ascendancyId !== undefined)).toBe(false);
  });
});
