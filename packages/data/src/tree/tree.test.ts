// The passive tree with the pinned data. All these tests are in one file, because the data loads one time for each file.
import { beforeAll, describe, expect, it } from "vitest";
import { buildObjects } from "../objects/build.js";
import { loadSnapshotSet, readSnapshotJson, readSnapshotSetFile } from "../set.js";
import { checkLocks } from "./locks.js";
import { loadTree, readTreeArt, type LoadedTree } from "./load.js";
import { PAIRS_WITHOUT_PLACE, readTree, type OfferedCharacters, type TreeArt } from "./read.js";
import { checkAllocation, reachableFrom } from "./rules.js";
import { TREE_DATA_VERSION, treeDataSchema, type TreeData, type TreeNodeKind } from "./schema.js";
import { passiveTree, sharedTree, type PassiveTree } from "./tree.js";

interface RawNode { name: string; stats: string[]; x: number; y: number; group: number; orbit: number; out: string[]; ascendancyId?: string; isMastery?: boolean; unlockConstraint?: { nodes: number[]; ascendancy?: string } }
interface RawTree { nodes: Record<string, RawNode>; groups: Record<string, { x: number; y: number }>; skillOverrides: Record<string, { name: string; stats: string[] }>; classes: { name: string; overridePairs: Record<string, number>; ascendancies: { id: string; overridePairs: Record<string, number> }[] }[] }

let set: ReturnType<typeof loadSnapshotSet>;
let offered: OfferedCharacters;
let loaded: LoadedTree;
let data: TreeData;
let raw: RawTree;
beforeAll(() => {
  set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
  offered = buildObjects(set);
  loaded = loadTree(set, offered as ReturnType<typeof buildObjects>);
  ({ data } = loaded);
  raw = readSnapshotJson(set, "ggg-skilltree", "data.json") as RawTree;
}, 120_000);

const count = (tree: PassiveTree, kind: TreeNodeKind): number => [...tree.nodes.values()].filter((node) => node.kind === kind).length;
const points = { passivePoints: 200, ascendancyPoints: 8 };

describe("the page file", () => {
  it("has the version, the commit and a valid format", () => {
    expect(data.schemaVersion).toBe(TREE_DATA_VERSION);
    expect(data.commit).toBe(readSnapshotSetFile().sources["ggg-skilltree"]!.commit);
    expect(treeDataSchema.parse(JSON.parse(JSON.stringify(data)))).toEqual(data);
  });

  it("offers the classes and the ascendancies of the character form", () => {
    expect(data.classes.map(({ name }) => name)).toEqual(offered.classes.map(({ name }) => name));
    expect(data.ascendancies.map(({ id }) => id)).toEqual(offered.ascendancies.map(({ id }) => id));
    // Marauder and Templar have no picture in the snapshot.
    expect(data.classes.filter(({ picture }) => picture === undefined).map(({ name }) => name).sort()).toEqual(["Marauder", "Templar"]);
    for (const { picture } of data.ascendancies) expect(picture).toBeDefined();
  });

  it("has the counts of the brief, without the Blight nodes and the quest rewards", () => {
    const tree = passiveTree(data, "Witch", null);
    const all = data.nodes.filter(({ ascendancyId }) => ascendancyId === undefined);
    expect(Object.values(raw.nodes).filter(({ x, ascendancyId }) => x !== undefined && ascendancyId === undefined)).toHaveLength(4952);
    expect(all).toHaveLength(4952 - 23 - 19);
    expect(all.filter(({ kind }) => kind === "mastery")).toHaveLength(437);
    // 21 of the mastery pictures need the Oracle.
    expect([count(tree, "mastery"), count(tree, "attribute"), count(tree, "start")]).toEqual([416, 305, 6]);
    expect(data.nodes.filter(({ lock }) => lock?.ascendancyId === "Druid1")).toHaveLength(197);
    expect(data.nodes.some(({ name }) => name === "Gembloom Skull")).toBe(false);
  });

  it("has no mark in a name or a text", () => {
    const all = [...data.nodes, ...data.classes.flatMap(({ replacements }) => replacements), ...data.ascendancies.flatMap(({ replacements }) => replacements), ...data.nodes.flatMap(({ options = [] }) => options)];
    for (const { name, stats } of all) for (const text of [name, ...stats]) expect(text).not.toMatch(/[[\]{}<>|]/);
    expect(data.nodes.find(({ id }) => id === 8272)!.stats).toEqual(["100 Passive Skill Points become Weapon Set Skill Points"]);
  });

  it("names only art files of the snapshot", () => {
    expect(loaded.artFiles).toHaveLength(15);
    const named = [data.art.background, data.art.circle.file, data.art.frames.file, data.art.icons.file, data.art.masteryIcons.file, ...[...data.classes, ...data.ascendancies].flatMap(({ picture }) => (picture ? [picture.file] : []))];
    expect(new Set(named)).toEqual(new Set(loaded.artFiles));
    for (const file of loaded.artFiles) expect(readTreeArt(set, file).subarray(8, 12).toString("latin1"), file).toBe("WEBP");
  });
});

describe("the tree of a character", () => {
  it("uses the replacements of the class", () => {
    const pairs = Object.entries(raw.classes.find(({ name }) => name === "Witch")!.overridePairs);
    expect(pairs).toHaveLength(23);
    const [witch, sorceress] = ["Witch", "Sorceress"].map((name) => passiveTree(data, name, null)) as [PassiveTree, PassiveTree];
    expect(witch.nodes.get(1755)).toMatchObject({ contentId: 31707, name: "Spell and Minion Damage", stats: ["8% increased Spell Damage", "Minions deal 8% increased Damage"] });
    expect(sorceress.nodes.get(1755)).toMatchObject({ contentId: 1755, name: "Spell Damage", stats: ["8% increased Spell Damage"] });
    for (const [place, id] of pairs) expect(witch.nodes.get(Number(place))!.contentId).toBe(id);
    expect([...witch.nodes.values()].filter(({ id, contentId }) => id !== contentId)).toHaveLength(23);
  });

  it("shows Abyssal Lich with the nodes of Lich and its own replacements", () => {
    const [lich, abyssal] = ["Witch3", "Witch3b"].map((id) => passiveTree(data, "Witch", id)) as [PassiveTree, PassiveTree];
    const own = (tree: PassiveTree) => [...tree.nodes.values()].filter(({ ascendancyId }) => ascendancyId !== undefined);
    expect(own(abyssal).map(({ id }) => id)).toEqual(own(lich).map(({ id }) => id));
    expect(own(lich)).toHaveLength(19);
    expect(own(lich).every(({ id, contentId }) => id === contentId)).toBe(true);
    const replaced = own(abyssal).filter(({ id, contentId }) => id !== contentId);
    expect(replaced).toHaveLength(13);
    for (const { id, contentId, name } of replaced) {
      expect(raw.classes.flatMap(({ ascendancies }) => ascendancies).find((one) => one.id === "Witch3b")!.overridePairs[id]).toBe(contentId);
      expect(name).toBe(raw.skillOverrides[contentId]!.name.replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, "$1"));
    }
    expect(abyssal.ascendancyStart).toBe(lich.ascendancyStart);
  });

  it("puts each ascendancy in the middle circle and shows no other ascendancy", () => {
    for (const { id, className, nodesOf } of data.ascendancies) {
      const tree = passiveTree(data, className, id);
      const own = [...tree.nodes.values()].filter(({ ascendancyId }) => ascendancyId !== undefined);
      expect(own.length, id).toBeGreaterThan(10);
      expect(own.every(({ ascendancyId }) => ascendancyId === nodesOf)).toBe(true);
      expect(Math.max(...own.map(({ x, y }) => Math.hypot(x, y))), id).toBeLessThan(1488);
      // The Oracle also has more nodes in the main tree, outside the other nodes.
      if (id !== "Druid1") expect(tree.bounds).toEqual(passiveTree(data, className, null).bounds);
    }
  });

  it("shows the Oracle nodes only for the Oracle, and locks them", () => {
    const oracle = passiveTree(data, "Druid", "Druid1");
    const locked = [...oracle.nodes.values()].filter(({ lock }) => lock?.ascendancyId === "Druid1");
    expect(locked).toHaveLength(197);
    for (const [className, id] of [["Druid", null], ["Druid", "Druid2"], ["Witch", null]] as const) {
      const tree = passiveTree(data, className, id);
      expect(locked.some((node) => tree.nodes.has(node.id))).toBe(false);
      for (const { from, to } of tree.lines) expect(tree.nodes.has(from.id) && tree.nodes.has(to.id)).toBe(true);
    }
  });
});

describe("the tree without a class", () => {
  it("has the main tree, and each node of each class at the 156 places that differ", () => {
    const shared = sharedTree(data);
    const trees = data.classes.map(({ name }) => passiveTree(data, name, null));
    let different = 0;
    expect([...shared.nodes.keys()]).toEqual([...trees[0]!.nodes.keys()]);
    for (const node of shared.nodes.values()) {
      const own = trees.map((tree) => ({ className: tree.className, node: tree.nodes.get(node.id)! }));
      const ids = new Set(own.map((one) => one.node.contentId));
      if (ids.size === 1) {
        // The same node as each class has.
        expect(node.classNodes).toBeUndefined();
        for (const one of own) expect(one.node).toEqual(node);
        continue;
      }
      different += 1;
      expect(node.stats).toEqual([]);
      expect(node.classNodes!.map(({ contentId }) => contentId).sort()).toEqual([...ids].sort());
      for (const { className, node: { contentId, name, stats, kind } } of own) expect(node.classNodes!.filter(({ classes }) => classes.includes(className))).toMatchObject([{ contentId, name, stats, kind }]);
      expect(node.name.split(" or ")).toEqual([...new Set(node.classNodes!.map(({ name }) => name))]);
    }
    expect(different).toBe(156);
    expect(shared.lines).toHaveLength(trees[0]!.lines.length);
    expect(shared.bounds).toEqual(trees[0]!.bounds);
    expect(shared).not.toHaveProperty("start");
  });
});

describe("the lines", () => {
  it("has the number of arcs and straight lines of the source", () => {
    const official = (key: string, id: string) => {
      const [a, b] = [raw.nodes[key]!, raw.nodes[id]!] as (RawNode & { connections?: { to: string; orbitX?: number }[] })[];
      const line = a!.connections?.find(({ to }) => to === id) ?? b!.connections?.find(({ to }) => to === key);
      return line?.orbitX !== undefined ? "point" : line === undefined && a!.group === b!.group && a!.orbit === b!.orbit && a!.orbit !== 0 ? "group" : "straight";
    };
    const shapes = { point: 0, group: 0, straight: 0 };
    let pictures = 0;
    for (const [key, { out, isMastery }] of Object.entries(raw.nodes)) if (key !== "root") for (const id of out) {
      shapes[official(key, id)] += 1;
      if (isMastery || raw.nodes[id]!.isMastery) pictures += 1;
    }
    expect(shapes).toEqual({ point: 1999, group: 1142, straight: 3491 });
    expect(pictures).toBe(742);
    for (const { from, to, centre } of data.links) expect(centre === undefined, `${from}-${to}`).toBe(official(String(from), String(to)) === "straight");
  });

  it("starts and ends each arc at its nodes, on the short side", () => {
    for (const { id, className } of data.ascendancies) for (const { from, to, arc } of passiveTree(data, className, id).lines) {
      expect(from.ascendancyId).toBe(to.ascendancyId);
      if (arc === undefined) continue;
      expect(arc.end - arc.start).toBeGreaterThan(0);
      expect(arc.end - arc.start).toBeLessThanOrEqual(Math.PI);
      const ends = [arc.start, arc.end].map((angle) => [arc.x + arc.radius * Math.cos(angle), arc.y + arc.radius * Math.sin(angle)] as const);
      const gap = (order: readonly { x: number; y: number }[]) => Math.max(...order.map(({ x, y }, index) => Math.hypot(x - ends[index]![0], y - ends[index]![1])));
      expect(Math.min(gap([from, to]), gap([to, from]))).toBeLessThan(0.2);
    }
  });

  it("draws no line to a node with a hidden connection, but keeps the connection", () => {
    const tree = passiveTree(data, "Warrior", "Warrior3");
    expect(tree.neighbours.get(9988)!.length).toBeGreaterThan(5);
    const hidden = Object.entries(raw.nodes).filter(([, node]) => (node as { hideConnection?: boolean }).hideConnection).map(([key]) => Number(key));
    expect(hidden).toHaveLength(19);
    for (const { id, className } of data.ascendancies) expect(passiveTree(data, className, id).lines.some(({ from, to }) => hidden.includes(from.id) || hidden.includes(to.id))).toBe(false);
  });
});

describe("the rules with the pinned tree", () => {
  it("reaches the same 4,276 nodes from each of the 6 start places", () => {
    const starts = new Map(data.classes.map(({ name, start }) => [start, name]));
    expect(starts.size).toBe(6);
    const kindBefore = new Map(data.nodes.map(({ id, kind }) => [id, kind]));
    const results = [...starts].map(([start, name]) => {
      const tree = passiveTree(data, name, null);
      const normal = new Set([...tree.nodes.values()].filter(({ kind, lock }) => kind !== "start" && kind !== "mastery" && lock === undefined).map(({ id }) => id));
      const reached = reachableFrom(tree.neighbours, start, normal);
      reached.delete(start);
      // The brief counts the kinds before the replacements. A replacement can change a notable to a small node.
      const kinds = [...reached].map((id) => kindBefore.get(id)!);
      // All of them together are one valid allocation.
      expect(checkAllocation(tree, { nodes: reached, passivePoints: 4276, ascendancyPoints: 0 })).toEqual({ answer: "yes", reasons: [] });
      expect(checkAllocation(tree, { nodes: reached, passivePoints: 4275, ascendancyPoints: 0 }).answer).toBe("no");
      const distances = new Map([[start, 0]]);
      for (const [id, distance] of distances) for (const next of tree.neighbours.get(id)!) if (normal.has(next) && !distances.has(next)) distances.set(next, distance + 1);
      return { ids: [...reached].sort((a, b) => a - b), kinds: ["notable", "keystone", "jewel"].map((kind) => kinds.filter((one) => one === kind).length), farthest: Math.max(...distances.values()) };
    });
    for (const { ids, kinds, farthest } of results) {
      expect(ids).toHaveLength(4276);
      expect(ids).toEqual(results[0]!.ids);
      expect(kinds).toEqual([1001, 38, 60]);
      expect(farthest).toBeGreaterThanOrEqual(39);
      expect(farthest).toBeLessThanOrEqual(42);
    }
  });

  /** The shortest path from the start of its part to a node, without the start and with the node. */
  const pathTo = (tree: PassiveTree, target: number): number[] => {
    const start = tree.nodes.get(target)!.ascendancyId === undefined ? tree.start : tree.ascendancyStart!;
    const before = new Map([[start, start]]);
    for (const id of before.keys()) for (const next of tree.neighbours.get(id)!) if (!before.has(next) && tree.nodes.get(next)!.kind !== "start") before.set(next, id);
    const path: number[] = [];
    for (let id = target; id !== start; id = before.get(id)!) path.push(id);
    return path;
  };

  it("opens the Oracle nodes only with The Unseen Path", () => {
    const tree = passiveTree(data, "Druid", "Druid1");
    const locked = [...tree.nodes.values()].find(({ id, lock }) => lock?.nodes.includes(5571) && tree.neighbours.get(id)!.some((next) => tree.nodes.get(next)!.lock === undefined))!;
    const path = pathTo(tree, locked.id);
    expect(checkAllocation(tree, { ...points, nodes: path }).reasons.map(({ text }) => text)).toContain(`${locked.name} is locked.`);
    expect(checkAllocation(tree, { ...points, nodes: [...path, ...pathTo(tree, 5571)] })).toEqual({ answer: "yes", reasons: [] });
  });

  it("opens the Warband nodes with the option of Lessons in War", () => {
    const tree = passiveTree(data, "Duelist", "Duelist1");
    expect(tree.nodes.get(635)!.options!.map(({ id, name }) => [id, name] as const).sort(([a], [b]) => a - b)).toEqual([[19007, "Redblade"], [19993, "Mutewind"], [20051, "Brinerot"]]);
    for (const option of [19007, 20051, 19993]) {
      const locked = [...tree.nodes.values()].filter(({ lock }) => lock?.nodes.includes(option));
      expect(locked).toHaveLength(4);
      const nodes = pathTo(tree, locked[0]!.id);
      expect(nodes).toContain(635);
      const answer = (selected?: number) => checkAllocation(tree, { ...points, nodes, options: new Map(selected === undefined ? [] : [[635, selected]]) }).answer;
      expect(answer(option)).toBe("yes");
      expect(answer(option === 19007 ? 20051 : 19007)).toBe("no");
      expect(answer()).toBe("not known");
    }
  });

  it("does not know the result when a locked node is the only path to its lock", () => {
    // Viridi's Boon (27512) needs 28272 and 1594, and in this set 1594 connects only through 27512.
    const nodes = [28272, 3597, 62438, 18055, 54984, 11825, 27500, 35901, 63888, 28050, 21280, 61312, 48401, 15507, 1140, 13828, 27512, 1594];
    const ranger = passiveTree(data, "Ranger", null);
    const { answer, reasons } = checkAllocation(ranger, { nodes, passivePoints: 18, ascendancyPoints: 0 });
    expect(answer).toBe("not known");
    expect(reasons.map((reason) => reason.nodes)).toEqual([[27512]]);
    // With another path to 1594, an order exists.
    const second = [...pathTo(ranger, 28272), ...pathTo(ranger, 1594)];
    expect(second).not.toContain(27512);
    expect(checkAllocation(ranger, { ...points, nodes: [...second, 27512] })).toEqual({ answer: "yes", reasons: [] });
  });

  it("does not know the result for the second start place, more points and Entwined Realities", () => {
    const ranger = passiveTree(data, "Ranger", "Ranger3");
    const seeker = pathTo(ranger, 12795);
    expect(ranger.otherEntries.get(44871)).toEqual([12795]);
    expect(checkAllocation(ranger, { ...points, nodes: [...seeker, 44871] }).answer).toBe("not known");
    expect(checkAllocation(ranger, { ...points, nodes: [44871] }).answer).toBe("no");
    // Path Seeker opens the start place 54447. Without it, that place stays a "no".
    expect(checkAllocation(ranger, { ...points, nodes: [12795, 16433, 12183, 54447, 44871] }).answer).toBe("not known");
    expect(checkAllocation(ranger, { ...points, nodes: [16433, 12183, 54447, 44871] }).answer).toBe("no");
    expect(ranger.lines.some(({ from, to }) => from.ascendancyId !== to.ascendancyId)).toBe(false);
    expect(data.nodes.filter((node) => node.points === "more").map(({ id }) => id).sort((a, b) => a - b)).toEqual([11335, 12183, 12795, 34463, 36676, 47190, 57253]);
    expect(data.nodes.filter((node) => node.points === "weaponSet").map(({ id }) => id)).toEqual([8272, 50042]);
    expect(data.nodes.filter((node) => node.freesOthers).map(({ id }) => id)).toEqual([32905]);
  });
});

describe("an invalid reference", () => {
  const art = (): TreeArt => {
    const any = { file: "a", frames: new Proxy({}, { get: () => [0, 0, 1, 1] }) };
    return { frame: any, icons: any, masteryIcons: any, circle: any, background: "b", classes: {}, unitsPerPixel: 2 };
  };
  const read = (change: (tree: RawTree) => void, own = art()): TreeData => {
    const copy = structuredClone(raw);
    change(copy);
    return readTree(copy, "commit", offered, own);
  };

  it("accepts the tree with no change, and has only the two known pairs without a place", () => {
    expect(read(() => undefined).nodes).toHaveLength(data.nodes.length);
    const without = raw.classes.flatMap((one) => [{ id: one.name, overridePairs: one.overridePairs }, ...one.ascendancies])
      .flatMap(({ id, overridePairs = {} }) => Object.entries(overridePairs).filter(([place]) => raw.nodes[place] === undefined).map(([place, to]) => `${id} ${place} ${to}`));
    expect(new Set(without)).toEqual(PAIRS_WITHOUT_PLACE);
  });

  it("stops the build with a clear message", () => {
    const witch = (tree: RawTree) => tree.classes.find(({ name }) => name === "Witch")!;
    expect(() => read((tree) => { tree.nodes["1755"]!.out.push("99999"); })).toThrow("The passive tree data is not valid: the node 1755 names the node 99999, but the tree does not have it.");
    expect(() => read((tree) => { tree.nodes["1755"]!.out.push("44683"); })).toThrow("the node 1755 has a connection to 44683, but 44683 has no connection from 1755.");
    expect(() => read((tree) => { witch(tree).overridePairs["99999"] = 31707; })).toThrow("Witch names the node 99999, but the tree does not have it.");
    expect(() => read((tree) => { witch(tree).overridePairs["1755"] = 99999; })).toThrow("Witch names the replacement 99999, but skillOverrides does not have it.");
    expect(() => read((tree) => { tree.nodes["1755"]!.unlockConstraint = { nodes: [99999] }; })).toThrow("the lock of the node 1755 names the node 99999, but the tree and the options do not have it.");
    expect(() => read((tree) => { delete tree.skillOverrides["20051"]; })).toThrow("the node 635 names the replacement 20051");
    expect(() => read((tree) => { (tree.nodes["1755"] as RawNode & { connections: { orbitX: number }[] }).connections[0]!.orbitX += 50; })).toThrow("the line from 1755 to 18845 is not an arc around its centre.");
    expect(() => read(() => undefined, { ...art(), icons: { file: "icons.webp", frames: {} } })).toThrow('but icons.webp does not have it.');
  });
});

describe("the check of the locks with the pinned tree", () => {
  const character = { passive: 123, ascendancy: 8 };
  const idsOf = (tree: PassiveTree, names: readonly string[]): number[] => names.map((name) => [...tree.nodes.values()].find((node) => node.name === name)!.contentId);

  it("finds a common route for five notables and a keystone, and a place farther than the points", () => {
    const tree = passiveTree(data, "Sorceress", "Sorceress1");
    const main = [...tree.nodes.values()].filter(({ kind, ascendancyId, lock }) => (kind === "notable" || kind === "keystone") && ascendancyId === undefined && lock === undefined);
    const all = checkLocks(data, tree, main.map(({ contentId }) => contentId), character);
    expect(all.places.every(({ distance }) => distance !== null && distance.points > 0)).toBe(true);
    // The shortest path to Viridi's Will goes through nodes that have a lock of the game.
    expect(all.places.filter(({ distance }) => distance!.atLeast).map(({ name }) => name)).toEqual(["Viridi's Will"]);
    const near = all.places.filter(({ distance }) => !distance!.atLeast).sort((a, b) => a.distance!.points - b.distance!.points || a.id - b.id);
    expect(checkLocks(data, tree, near.slice(0, 6).map(({ id }) => id), character)).toMatchObject({ answer: "possible", reasons: [] });
    const far = near.at(-1)!;
    expect(checkLocks(data, tree, [far.id], { ...character, passive: far.distance!.points }).answer).toBe("possible");
    expect(checkLocks(data, tree, [far.id], { ...character, passive: far.distance!.points - 1 }).answer).toBe("not possible");
  });

  it("refuses two nodes that need different options of Lessons in War", () => {
    const tree = passiveTree(data, "Duelist", "Duelist1");
    const [first, second] = idsOf(tree, ["Avalanche", "Deadly Current"]) as [number, number];
    expect(checkLocks(data, tree, [first], character).answer).toBe("possible");
    expect(checkLocks(data, tree, [first, second], character)).toMatchObject({ answer: "not possible", reasons: [{ locks: [first, second] }] });
  });

  it("keeps a lock after a change of the class, and says that the new tree does not have it", () => {
    const huntress = passiveTree(data, "Huntress", null);
    const ranger = passiveTree(data, "Ranger", null);
    // The Huntress has a different node at the place of Eagle Eye.
    const [own] = idsOf(huntress, ["Reflex Action"]) as [number];
    expect(checkLocks(data, huntress, [own], character).places[0]!.node).toMatchObject({ name: "Reflex Action" });
    expect(checkLocks(data, ranger, [own], character)).toMatchObject({ answer: "not possible", reasons: [{ text: "Reflex Action is not on the tree of Ranger.", locks: [own] }], places: [{ id: own, name: "Reflex Action", node: null, distance: null }] });
  });
});
