// The rules of the passive tree with small made-up trees and known answers.
import { describe, expect, it } from "vitest";
import { checkAllocation, reachableFrom, type Allocation, type AllocationCheck } from "./rules.js";
import type { TreeData, TreeDataNode } from "./schema.js";
import { passiveTree, type PassiveTree } from "./tree.js";

const frame: [number, number, number, number] = [0, 0, 1, 1];
const node = (id: number, more: Partial<TreeDataNode> = {}): TreeDataNode => ({ id, name: `Node ${id}`, stats: [], kind: "small", x: id * 10, y: 0, ...more });
const data = (nodes: TreeDataNode[], links: [number, number][], replacements: TreeData["classes"][number]["replacements"] = []): TreeData => ({
  schemaVersion: "1.0",
  commit: "test",
  nodes,
  links: links.map(([from, to]) => ({ from, to })),
  classes: [{ name: "One", start: 1, replacements }, { name: "Two", start: 2, replacements: [] }],
  ascendancies: [
    { id: "A1", name: "First", className: "One", nodesOf: "A1", replacements: [] },
    { id: "A2", name: "Second", className: "One", nodesOf: "A2", replacements: [] },
  ],
  art: { unitsPerPixel: 2, background: "", circle: { file: "", frame }, frames: { file: "", frames: {} }, icons: { file: "", frames: [] }, masteryIcons: { file: "", frames: [] } },
});
const check = (tree: PassiveTree, nodes: number[], more: Partial<Allocation> = {}): AllocationCheck => checkAllocation(tree, { nodes, passivePoints: 100, ascendancyPoints: 8, ...more });
const texts = ({ reasons }: AllocationCheck): string[] => reasons.map(({ text }) => text);

/** 1 and 2 are starts. 1-3-4-5, 2-6, 5-2, 4 has the mastery 7. In A1: 20 (start)-21-22 and 21-23. In A2: 30 (start)-31. */
const A = { ascendancyId: "A1" };
const nodes = [
  node(1, { kind: "start" }), node(2, { kind: "start" }), node(3), node(4), node(5), node(6), node(7, { kind: "mastery" }),
  node(20, { ...A, kind: "ascendancyStart" }), node(21, A), node(22, A), node(23, A),
  node(30, { ascendancyId: "A2", kind: "ascendancyStart" }), node(31, { ascendancyId: "A2" }),
];
const links: [number, number][] = [[1, 3], [3, 4], [4, 5], [5, 2], [2, 6], [20, 21], [21, 22], [21, 23], [30, 31]];
const changed = (changes: Record<number, Partial<TreeDataNode>>, moreLinks: [number, number][] = []): PassiveTree =>
  passiveTree(data(nodes.map((one) => ({ ...one, ...changes[one.id] })), [...links, ...moreLinks]), "One", "A1");
const tree = changed({});

describe("the nodes and the connections", () => {
  it("accepts connected nodes in each part, with and without the start", () => {
    for (const allocation of [[], [3], [3, 4, 5], [5, 4, 3, 1], [21, 23], [20, 3, 21], [3, 3]]) expect(check(tree, allocation), String(allocation)).toEqual({ answer: "yes", reasons: [] });
  });

  it("refuses a separate node, and names its group", () => {
    expect(check(tree, [3, 5])).toEqual({ answer: "no", reasons: [{ answer: "no", text: "Node 5 has no connection to the start through allocated nodes.", nodes: [5] }] });
    expect(texts(check(tree, [4, 5, 22]))).toEqual(["A group of 2 nodes with Node 4 has no connection to the start through allocated nodes.", "Node 22 has no connection to the start through allocated nodes."]);
  });

  it("refuses a node of another ascendancy, an unknown node, a mastery picture and the start of another class", () => {
    expect(texts(check(tree, [31]))).toEqual(["The tree of this class and ascendancy does not have the node 31."]);
    expect(check(tree, [99]).answer).toBe("no");
    expect(texts(check(tree, [3, 4, 7]))).toEqual(["Node 7 is only a picture."]);
    // 6 connects to the start of class One only through the start of class Two.
    expect(texts(check(tree, [3, 4, 5, 2, 6]))).toEqual(["The node 2 is the start place of another class.", "Node 6 has no connection to the start through allocated nodes."]);
    expect(check(passiveTree(data(nodes, links), "Two", null), [6]).answer).toBe("yes");
    expect(check(passiveTree(data(nodes, links), "One", null), [21]).answer).toBe("no");
  });

  it("throws for an unknown class, an ascendancy of another class and a wrong number of points", () => {
    expect(() => passiveTree(data(nodes, links), "Three", null)).toThrow('has no class with the name "Three"');
    expect(() => passiveTree(data(nodes, links), "Two", "A1")).toThrow('The class Two has no ascendancy with the ID "A1"');
    for (const points of [-1, 1.5, NaN]) expect(() => check(tree, [], { passivePoints: points })).toThrow("is not a whole number from 0");
  });
});

describe("the points", () => {
  it("accepts the exact limit and refuses one point more, separately for each part", () => {
    expect(check(tree, [3, 4, 5, 21, 22], { passivePoints: 3, ascendancyPoints: 2 }).answer).toBe("yes");
    expect(texts(check(tree, [3, 4, 5, 21, 22], { passivePoints: 2, ascendancyPoints: 2 }))).toEqual(["The tree needs 3 passive points, and the character has 2."]);
    expect(texts(check(tree, [3, 4, 5, 21, 22], { passivePoints: 3, ascendancyPoints: 1 }))).toEqual(["The ascendancy needs 2 points, and the character has 1."]);
  });

  it("does not count the starts and a free node", () => {
    expect(check(changed({ 22: { free: true } }), [1, 20, 21, 22], { passivePoints: 0, ascendancyPoints: 1 }).answer).toBe("yes");
  });

  it("does not know the result when a node changes the number of points", () => {
    const more = changed({ 21: { points: "more" } });
    expect(check(more, [3, 4, 21], { passivePoints: 1 }).answer).toBe("not known");
    expect(check(more, [3, 21], { passivePoints: 1 }).answer).toBe("yes");
    // The node must be allocated.
    expect(check(more, [3, 4], { passivePoints: 1 }).answer).toBe("no");
    expect(check(changed({ 21: { points: "weaponSet" } }), [3, 21]).answer).toBe("not known");
    expect(check(changed({ 21: { points: "weaponSet" } }), [21]).answer).toBe("yes");
  });

  it("does not know if an option costs a point, or if two are possible", () => {
    const choice = changed({ 22: { optionOf: 21 }, 23: { optionOf: 21 } });
    expect(check(choice, [21, 22], { ascendancyPoints: 2 }).answer).toBe("yes");
    expect(check(choice, [21, 22], { ascendancyPoints: 1 }).answer).toBe("not known");
    expect(check(choice, [21, 22], { ascendancyPoints: 0 }).answer).toBe("no");
    expect(texts(check(choice, [21, 22, 23]))).toEqual(["Node 21 has more than one allocated option. The data does not show if this is possible."]);
    expect(check(changed({ 22: { free: true }, 23: { free: true } }), [21, 22, 23]).answer).toBe("not known");
  });
});

describe("the locks", () => {
  it("needs the node of a lock", () => {
    const locked = changed({ 3: { lock: { nodes: [21] } } });
    expect(check(locked, [3, 21]).answer).toBe("yes");
    expect(check(locked, [3])).toEqual({ answer: "no", reasons: [{ answer: "no", text: "Node 3 is locked.", nodes: [3] }] });
  });

  it("does not know the result for a part of a list", () => {
    const locked = changed({ 3: { lock: { nodes: [21, 22, 23] } } });
    expect(check(locked, [3, 21, 22, 23]).answer).toBe("yes");
    expect(check(locked, [3, 21]).answer).toBe("not known");
    expect(check(locked, [3, 21, 23]).answer).toBe("not known");
    expect(check(locked, [3]).answer).toBe("no");
  });

  it("finds the option of a lock through its node", () => {
    const options = [50, 51].map((id) => ({ id, name: `Option ${id}`, stats: [] }));
    const locked = changed({ 21: { options }, 22: { lock: { nodes: [50] } } });
    expect(check(locked, [21, 22], { options: new Map([[21, 50]]) }).answer).toBe("yes");
    expect(check(locked, [21, 22], { options: new Map([[21, 51]]) }).answer).toBe("no");
    expect(check(locked, [21, 22]).answer).toBe("not known");
    expect(check(locked, [21], { options: new Map([[21, 99]]) }).answer).toBe("no");
    expect(check(locked, [], { options: new Map([[21, 50]]) }).answer).toBe("no");
    // An option is not a node of the tree.
    expect(check(locked, [21, 50]).answer).toBe("no");
  });

  it("hides a node that needs another ascendancy", () => {
    const own = data(nodes.map((one) => (one.id === 4 ? { ...one, lock: { nodes: [21], ascendancyId: "A1" } } : one)), links);
    expect(check(passiveTree(own, "One", "A1"), [3, 4, 21]).answer).toBe("yes");
    expect(check(passiveTree(own, "One", "A1"), [3, 4]).answer).toBe("no");
    for (const id of [null, "A2"]) {
      const other = passiveTree(own, "One", id);
      expect(other.nodes.has(4)).toBe(false);
      expect(other.lines.some(({ from, to }) => from.id === 4 || to.id === 4)).toBe(false);
      expect(other.neighbours.get(3)).toEqual([1]);
    }
  });
});

describe("the order of the nodes", () => {
  const opened = (lock: number[], moreLinks: [number, number][] = []) => changed({ 4: { lock: { nodes: lock } } }, moreLinks);

  it("does not know the result when a locked node is the only path to its own lock", () => {
    // 1-3-4-5, and 4 needs 5.
    expect(check(opened([5]), [3, 4, 5])).toEqual({ answer: "not known", reasons: [expect.objectContaining({ answer: "not known", nodes: [4] })] });
    expect(texts(check(opened([5]), [3, 4, 5]))[0]).toMatch(/^The character must take Node 4 before the nodes that open its lock\./);
    expect(check(opened([3, 5]), [3, 4, 5]).answer).toBe("not known");
    // With another path to 5, an order exists.
    expect(check(opened([5], [[1, 5]]), [3, 4, 5]).answer).toBe("yes");
    expect(check(opened([3]), [3, 4, 5]).answer).toBe("yes");
    // A missing point is still a "no".
    expect(check(opened([5]), [3, 4, 5], { passivePoints: 2 }).answer).toBe("no");
    expect(check(opened([5]), [3, 4]).answer).toBe("no");
  });

  it("does not know the result when two locked nodes need each other", () => {
    const both = changed({ 3: { lock: { nodes: [21] } }, 21: { lock: { nodes: [3] } } });
    expect(check(both, [3, 21]).reasons.map(({ answer, nodes: ids }) => [answer, ids])).toEqual([["not known", [3]], ["not known", [21]]]);
    // A chain of locks in the other part has an order.
    expect(check(changed({ 3: { lock: { nodes: [22] } }, 22: { lock: { nodes: [21] } } }), [3, 4, 21, 22]).answer).toBe("yes");
  });

  it("waits for the node of an option", () => {
    const options = [{ id: 50, name: "Option", stats: [] }];
    const selected = { options: new Map([[22, 50]]) };
    expect(check(changed({ 22: { options }, 21: { lock: { nodes: [50] } } }), [21, 22], selected).answer).toBe("not known");
    expect(check(changed({ 22: { options }, 23: { lock: { nodes: [50] } } }), [21, 22, 23], selected).answer).toBe("yes");
  });
});

describe("the parts that the rules do not support", () => {
  it("does not know the result for a second start place", () => {
    const second = changed({}, [[22, 6]]);
    expect(second.neighbours.get(6)).toEqual([2]);
    expect(check(second, [21, 22, 6]).answer).toBe("not known");
    // The entry must be allocated.
    expect(check(second, [21, 6]).answer).toBe("no");
    // The entry opens also the start place of the other class.
    expect(check(second, [21, 22, 6, 2]).answer).toBe("not known");
    expect(check(second, [21, 22, 2, 5]).answer).toBe("not known");
    expect(texts(check(second, [21, 6, 2]))).toContain("The node 2 is the start place of another class.");
    // The entry has no use for its own part.
    expect(check(second, [6, 22]).answer).toBe("no");
  });

  it("does not know the result for nodes that need no connection", () => {
    const entwined = changed({ 21: { freesOthers: true }, 3: { kind: "keystone" }, 6: { kind: "keystone" } });
    expect(check(entwined, [21, 3, 5]).answer).toBe("not known");
    // The text needs an allocated keystone, and it does not include a keystone.
    expect(check(entwined, [21, 5]).answer).toBe("no");
    expect(check(entwined, [21, 3, 6]).answer).toBe("no");
  });
});

it("uses the text and the kind of a replacement, and keeps the ID of the place", () => {
  const replaced = data(nodes, links, [{ place: 3, id: 90, name: "New", stats: ["New text"], kind: "notable" }]);
  expect(passiveTree(replaced, "One", null).nodes.get(3)).toMatchObject({ id: 3, contentId: 90, name: "New", stats: ["New text"], kind: "notable", x: 30 });
  expect(passiveTree(replaced, "Two", null).nodes.get(3)).toMatchObject({ id: 3, contentId: 3, name: "Node 3", kind: "small" });
});

it("gives the same answers as a brute-force check on small trees", () => {
  let seed = 7;
  const random = (limit: number): number => (seed = (seed * 48271) % 2147483647) % limit;
  const answers = { yes: 0, no: 0, "part of a lock": 0, "no order": 0 };
  for (let round = 0; round < 60; round += 1) {
    // Start 1, the start 2 of another class, and the nodes 3 to 9.
    const ids = [3, 4, 5, 6, 7, 8, 9];
    const edges = [1, 2, ...ids].flatMap((from, index, all) => all.slice(index + 1).filter(() => random(100) < 28).map((to): [number, number] => [from, to]));
    const locks = new Map([[ids[random(7)]!, [ids[random(7)]!]], [ids[random(7)]!, [ids[random(7)]!, ids[random(7)]!]]]);
    const small = passiveTree(data([node(1, { kind: "start" }), node(2, { kind: "start" }), ...ids.map((id) => node(id, locks.has(id) ? { lock: { nodes: locks.get(id)! } } : {}))], edges), "One", null);
    // The brute force tries each order: it makes all sets, one node at a time. With locks, a node needs all nodes of its lock before it.
    const key = (set: readonly number[]): string => [...set].sort().join();
    const setsOf = (withLocks: boolean): Set<string> => {
      const sets = new Set([""]);
      for (const known of sets) {
        const set = known === "" ? [] : known.split(",").map(Number);
        for (const next of ids) {
          const isNear = edges.some(([a, b]) => (a === next && (b === 1 || set.includes(b))) || (b === next && (a === 1 || set.includes(a))));
          if (!set.includes(next) && isNear && (!withLocks || (locks.get(next) ?? []).every((id) => set.includes(id)))) sets.add(key([...set, next]));
        }
      }
      return sets;
    };
    const [connected, ordered] = [setsOf(false), setsOf(true)];
    const limit = random(8);
    for (let mask = 0; mask < 2 ** ids.length; mask += 1) {
      const set = ids.filter((_, index) => mask & (1 << index));
      const missing = set.flatMap((id) => (locks.has(id) ? [locks.get(id)!.map((other) => set.includes(other))] : []));
      const expected = !connected.has(key(set)) || set.length > limit || missing.some((states) => !states.includes(true)) ? "no" : missing.some((states) => states.includes(false)) ? "part of a lock" : ordered.has(key(set)) ? "yes" : "no order";
      expect(check(small, set, { passivePoints: limit }).answer, `round ${round}, nodes ${set}`).toBe(expected === "yes" || expected === "no" ? expected : "not known");
      answers[expected] += 1;
    }
    // The search finds the union of all connected sets.
    const reached = reachableFrom(small.neighbours, 1, new Set(ids));
    expect([...reached].filter((id) => id !== 1).sort()).toEqual(ids.filter((id) => [...connected].some((set) => set.includes(String(id)))));
  }
  for (const count of Object.values(answers)) expect(count).toBeGreaterThan(50);
});
