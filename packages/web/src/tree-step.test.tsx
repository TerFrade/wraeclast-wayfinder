// Step 3, "Tree": the build that the tree gets, the answers in parts, the texts of the step and a failed load. The tests use the page files of the pinned data.
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readEffects } from "../../data/src/tree/effects-file.js";
import { matchTree, type NodeAnswer, type TreeMatch } from "../../data/src/tree/match.js";
import { treeDataSchema } from "../../data/src/tree/schema.js";
import { passiveTree, sharedTree, type PassiveTree } from "../../data/src/tree/tree.js";
import { knownNames, nameKey, treeWords } from "../../data/src/tree/words.js";
import { App } from "./app.js";
import { initialChoices, MUST, toBuildIntent, type BuildChoices } from "./form.js";
import { loadLocalPreviewData } from "./local-preview-data.js";
import { chooseClass, initialState, switchTreeWords, toggleTreeGroup, TREE_GROUPS, type PlannerState, type TreeGroup } from "./planner-actions.js";
import { previewSkillList } from "./skill-list.js";
import { actingLocks, answerWork, groupNodes, hiddenWords, idsOf, knownBuild, lockedNodes, needsOfLock, nodesOfRules, placesOfLocks, shownAndHidden, wantedStates, wordCounts, wordsOn } from "./tree-answers.js";
import { HiddenNotice, ShowWords, SuggestedOffHand, WantedStates, WAY_STEP, WayGroups, YourLocks } from "./tree-build-parts.js";
import { mechanicSearch } from "./suggestions.js";
import { playerNodes, searchNodes } from "./tree-nodes.js";
import { NodeInfo } from "./tree-parts.js";
import { loadTree, TreeContent, TreeStep } from "./tree-tab.js";
import { loadTreeFiles, TreeView } from "./tree-view.js";
import { usePlanner, type PlannerTree } from "./use-planner.js";

const read = (name: string): unknown => JSON.parse(readFileSync(new URL(`../public/build/${name}`, import.meta.url), "utf8"));
const treeFile = read("tree-data.json");
const effectsFile = read("tree-effects.json");
const files = { tree: treeDataSchema.parse(treeFile), effects: readEffects(effectsFile) };
const data = loadLocalPreviewData();
const text = (markup: string): string => markup.replace(/<[^>]+>/g, " ").replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&").replace(/\s+/g, " ").trim();

const like = (mechanic: string, weight: BuildChoices["preferences"][number]["weight"] = "high") => ({ mechanic, weight });
const spark: Partial<BuildChoices> = { mainSkill: "Spark", characterClass: "Sorceress", ascendancy: "Stormweaver" };
const sword: Partial<BuildChoices> = { mainSkill: "Perforate", characterClass: "Duelist", weapon: "One Hand Swords" };
const stateWith = (choices: Partial<BuildChoices>): PlannerState => ({ ...initialState, view: "tree", choices: { ...initialChoices, ...choices } });

/** What the step gets from the choices. */
function treeOf(choices: Partial<BuildChoices>): PlannerTree {
  let tree: PlannerTree | undefined;
  function Probe() {
    tree = usePlanner({ status: "ready", data }, stateWith(choices)).tree;
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return tree!;
}
const own = ({ className, ascendancy }: PlannerTree): PassiveTree => passiveTree(files.tree, className, files.tree.ascendancies.find(({ name }) => name === ascendancy)?.id ?? null);
const matchOf = (planner: PlannerTree, locks: ReadonlySet<number> = new Set()): { tree: PassiveTree; match: TreeMatch } => {
  const tree = own(planner);
  return { tree, match: matchTree(files.effects, tree.nodes.values(), knownBuild(files.effects, planner.build)!, locks) };
};
const nodeOf = (tree: PassiveTree, name: string) => [...tree.nodes.values()].find((node) => node.name === name && node.stats.length > 0)!;
const lockOf = (name: string): { id: number; name: string } => ({ id: [...files.tree.nodes].find((node) => node.name === name && (node.kind === "notable" || node.kind === "keystone"))!.id, name });
/** The step after the load, before the answers of all nodes are ready. */
const step = (choices: Partial<BuildChoices>, change: Partial<PlannerTree> = {}) => renderToStaticMarkup(<TreeContent state={{ status: "ready", TreeView, files }} tree={{ ...treeOf(choices), ...change }} />);

describe("the build for the tree", () => {
  it("has the choices of the player", () => {
    const { build } = treeOf({ ...sword, mainDefence: "Armour", secondDefence: "Block", preferences: [like("Low Life")], additionalSkills: [{ name: "Seismic Cry", mode: "required" }, { name: "Ice Strike", mode: "interested" }] });
    expect(build).toMatchObject({ set: { main: "One Hand Sword", offHand: null }, mainDefence: "Armour", secondDefence: "Block", preferences: ["Low Life"] });
    expect([build.mainSkill, build.otherSkills.length]).toEqual([expect.stringContaining("Perforate"), 1]);
    // A skill that the player only likes is not in the build. It is the first way.
    expect(build.candidates![0]).toMatch(/IceStrike/);
    expect(build.otherSkills.join()).not.toMatch(/IceStrike/);
    expect(new Set(build.candidates).size).toBe(build.candidates!.length);
  });

  it("knows each skill of the menus", () => {
    for (const choices of [spark, sword]) {
      const { build } = treeOf(choices);
      expect(knownBuild(files.effects, build)).toEqual(build);
    }
  });

  it("puts a skill that fits a preference first, and leaves out a skill with a Never use mechanic", () => {
    const totems = (choices: Partial<BuildChoices>) => {
      const { tree, match } = matchOf(treeOf(choices));
      const answer = match.node(nodeOf(tree, "Tawhoa's Cultivation"));
      // Its lines have the same need.
      return { answer: answer.answer, ways: answer.lines.find(({ groups }) => groups.length > 0)?.groups[0]!.ways ?? [] };
    };
    const plain = totems({ mainSkill: "Ice Strike", characterClass: "Monk" });
    expect(plain.answer).toBe("possible");
    const skills = plain.ways.filter(({ kind }) => kind === "skill");
    expect(skills.length).toBeGreaterThan(WAY_STEP);
    const area = totems({ mainSkill: "Ice Strike", characterClass: "Monk", preferences: [like("AoE")] }).ways.filter(({ kind, otherWeapons }) => kind === "skill" && !otherWeapons);
    const fits = area.map(({ preference }) => preference === "AoE");
    expect(fits).toContain(true);
    // Each skill that fits is before each one that does not.
    expect(fits).toEqual([...fits].sort((a, b) => Number(b) - Number(a)));
    expect(totems({ mainSkill: "Ice Strike", characterClass: "Monk", neverUse: ["Totem"] }).ways.filter(({ kind }) => kind === "skill")).toEqual([]);
  });
});

describe("the order of the ways", () => {
  it("has the unique items last, also after the ways that need one more state", () => {
    const { match } = matchOf(treeOf({ mainSkill: "Ice Strike", characterClass: "Monk" }));
    const { ways } = match.state("HaveRecoup");
    const steps = ways.map(({ kind, also }) => (kind === "unique" ? "unique" : also === undefined ? kind : "needs more"));
    // Each step is one time in the list, so each kind is together.
    expect(steps.filter((step, index) => step !== steps[index - 1])).toEqual(["tree", "support", "skill", "needs more", "unique"]);
    expect(ways.at(-1)!.text).toContain("This is a random drop");
  });
});

describe("the answers of the page", () => {
  const planner = treeOf(spark);
  const { tree, match } = matchOf(planner);
  const nodes = playerNodes(tree);
  const { words } = treeWords(files.effects, knownNames(files.effects), planner.build, []);
  const everyWord = new Set(words.map(({ id }) => id));

  it("calculates the answers in short parts", () => {
    let time = 0;
    const seen: number[] = [];
    const slow = { node: (node: Parameters<TreeMatch["node"]>[0]) => { time += 5; seen.push(node.id); return match.node(node); } };
    const some = nodes.slice(0, 7);
    const work = answerWork(slow, some, words, () => time);
    expect(work(12)).toBeUndefined();
    expect(seen).toHaveLength(3);
    expect(work(0)).toBeUndefined();
    expect(seen).toHaveLength(4);
    expect(work(12)).toEqual(answerWork(match, some, words)(Infinity));
    expect(seen).toEqual(some.map(({ id }) => id));
    expect(answerWork(slow, [], words, () => time)(1)).toEqual(new Map());
  });

  it("has each node in the group of its answer", () => {
    // Spark, "Helps each build" and no other choice: these two words have each line that works.
    const groups = groupNodes(nodes, answerWork(match, nodes, words)(Infinity)!, everyWord);
    for (const [answer, found] of Object.entries(groups)) {
      expect(found.length, answer).toBeGreaterThan(10);
      for (const node of found) expect(match.node(node).answer).toBe(answer);
    }
    // A node that only makes the build worse helps no word, so it has no mark.
    const other = nodes.filter((node) => match.node(node).answer === "works" && !groups.works.includes(node));
    expect(other.map(({ name }) => name).sort()).toEqual(["Presence Area", "Reduced Projectile Speed", "Reduced Projectile Speed"]);
    for (const node of other) expect(match.node(node).lines.map(({ warning }) => warning)).toEqual(["This line makes the build worse."]);
  });

  it("calculates again only for a lock that changes an answer", () => {
    const [avatar, plain] = [nodeOf(tree, "Avatar of Fire"), nodes.find((node) => node.kind === "notable" && actingLocks(files.effects, [node]) === "")!];
    expect(actingLocks(files.effects, [])).toBe("");
    expect(actingLocks(files.effects, [avatar])).toBe(`${avatar.id}`);
    expect(actingLocks(files.effects, [plain, avatar])).toBe(actingLocks(files.effects, [avatar]));
    expect(idsOf("")).toEqual([]);
    expect(idsOf("3,12")).toEqual([3, 12]);
    // The locks that the page leaves out give the same answers.
    const quiet = nodes.filter((node) => (node.kind === "notable" || node.kind === "keystone") && actingLocks(files.effects, [node]) === "").slice(0, 40);
    expect(quiet).toHaveLength(40);
    const locked = matchOf(treeOf(spark), new Set(quiet.map(({ id }) => id))).match;
    for (const node of nodes) expect(locked.node(node).answer, node.name).toBe(match.node(node).answer);
  });

  it("does not use a build with a skill that the file does not have", () => {
    const { build } = treeOf(spark);
    expect(knownBuild(files.effects, { ...build, mainSkill: "toString" })).toBeNull();
    expect(knownBuild(files.effects, { ...build, otherSkills: ["unknown"] })).toBeNull();
    expect(knownBuild(files.effects, { ...build, candidates: ["unknown", build.mainSkill!] })!.candidates).toEqual([build.mainSkill]);
  });

  it("has the ways for a state in the preferences", () => {
    expect(wantedStates(match, ["AoE", "Lightning"])).toEqual([]);
    const [low, ...others] = wantedStates(match, ["AoE", "low life"]);
    expect(others).toEqual([]);
    expect(low).toMatchObject({ name: "low life", answer: "possible" });
    expect(low!.ways.map(({ text: way }) => way).join()).toContain("Coward's Legacy");
  });

  it("names the needs of a lock one time for the same lines", () => {
    const line = (name: string, need?: string) => ({ text: name, answer: "possible" as const, reason: "", subjects: [], groups: need === undefined ? [] : [{ need, ways: [{ kind: "choice" as const, text: "A way" }] }] });
    const node: NodeAnswer = { id: 1, name: "Node", answer: "possible", lines: [line("a", "Low Life"), line("b"), line("c", "Low Life"), line("a", "Low Life")], options: [{ id: 2, name: "Option", answer: "possible", lines: [line("d", "a Totem")] }] };
    expect(needsOfLock(node).map(({ texts, groups }) => [texts, groups.map(({ need }) => need)])).toEqual([[["a", "c"], ["Low Life"]], [["d"], ["a Totem"]]]);
  });
});

describe("the step", () => {
  it("says that it shows no strength and no route", () => {
    const markup = renderToStaticMarkup(<TreeStep tree={treeOf({ mainSkill: "Spark" })} />);
    expect(text(markup)).toBe("Your passive tree This step shows which nodes work for your build, and why. It shows no strength of a node and no route yet. The passive tree loads.");
    expect(markup).toMatch(/<h2 id="view-heading" tabindex="-1"/i);
  });

  it("is a view of the page with the full width, the steps and the build", () => {
    const markup = renderToStaticMarkup(<App start={{ ...stateWith({ ...spark, mainDefence: "Energy Shield", locks: [lockOf("Avatar of Fire")] }), snapshot: { status: "ready", data } }} />);
    expect(markup).toMatch(/<span aria-current="step"[^>]*>3\. Tree<\/span>/);
    expect(markup).toMatch(/<button[^>]*>2\. Skills<\/button>/);
    expect(markup.match(/<button[^>]*>Back to skills<\/button>/g)).toHaveLength(2);
    expect(markup).toContain("grid grid-cols-1 gap-6");
    expect(text(markup)).toContain("The passive tree loads.");
    expect(text(markup)).toContain("Defence Main: Energy Shield Your locks Avatar of Fire");
    const ids = [...markup.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]!);
    expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
  });

  it("has the class and the ascendancy of the player, and the three switches", () => {
    const markup = step(spark, { hiddenGroups: ["possible"] });
    expect(markup).toContain('aria-label="Passive tree of Sorceress, Stormweaver"');
    expect(step({ ...spark, ascendancy: "" })).toContain('aria-label="Passive tree of Sorceress"');
    const switches = [...markup.matchAll(/<button type="button" aria-pressed="(\w+)"[^>]*>(.*?)<\/button>/gs)].map(([, state, name]) => [text(name!), state]);
    expect(switches).toEqual([["Works …", "true"], ["Works with a condition …", "true"], ["Possible …", "false"]]);
    expect(markup).toMatch(/<div class="flex h-\[80dvh\][^"]*"><div role="group" aria-label="Search and marks of the tree"/);
    for (const name of ["Zoom in", "Zoom out"]) expect(markup).toContain(`aria-label="${name}"`);
    expect(markup).toMatch(/<canvas role="application" tabindex="0"[^>]*touch-auto/);
    expect(text(markup)).toContain("Tap the tree to move it");
    expect(text(markup)).toContain("Your locks The engine must take each locked node.");
    expect(text(markup)).toContain("You have no locks yet.");
  });

  it("says that a build without a main skill has only general and defence answers", () => {
    expect(text(step({ characterClass: "Witch" }))).toContain("You have no main skill yet. Only the general lines and the defence lines have an answer.");
    expect(text(step(spark))).not.toContain("You have no main skill yet");
  });

  it("suggests a second One Hand Sword, or a Shield for Block, and nothing for a selected off-hand", () => {
    expect(text(step(sword))).toMatch(/Suggested by the engine Off-hand: a second One Hand Sword\. .+ Put it into “Your choices”/);
    expect(text(step({ ...sword, secondDefence: "Block" }))).toContain("Off-hand: a Shield.");
    const selected = { ...sword, offHand: "Shields" };
    expect(text(step(selected))).not.toContain("Suggested by the engine");
    expect(text(step(spark))).not.toContain("Suggested by the engine");
    const flurry = (choices: Partial<BuildChoices>) => {
      const { tree, match } = matchOf(treeOf(choices));
      return match.node(nodeOf(tree, "Blade Flurry")).answer;
    };
    expect(flurry(sword)).toBe("works");
    expect(flurry(selected)).toBe("does not work");
  });

  it("gives the item of the suggestion to the button, and the choices then have this off-hand", () => {
    const { match } = matchOf(treeOf(sword));
    const onUse = vi.fn();
    const markup = renderToStaticMarkup(<SuggestedOffHand match={match} onUse={onUse} />);
    expect(markup).toContain("Put it into “Your choices”");
    const { offHand } = match.suggestion!;
    const { name } = data.objects.weaponTypes.find(({ id }) => id === offHand)!;
    expect(treeOf({ ...sword, offHand: name! }).build.set).toEqual({ main: "One Hand Sword", offHand });
  });

  it("shows the ways for Low Life at the top when the player likes it", () => {
    const shown = text(step({ ...spark, preferences: [like("Low Life")] }));
    expect(shown.indexOf("From your preferences Low Life Possible")).toBeGreaterThan(-1);
    expect(shown.indexOf("Ways to get it:")).toBeLessThan(shown.indexOf("Search the tree"));
    expect(text(step(spark))).not.toContain("From your preferences");
    // A "Must" is also in "Preferences".
    expect(treeOf({ ...spark, preferences: [like("Lightning", MUST)] }).build.preferences).toEqual(["Lightning"]);
  });

  it("lists each lock with its answer, its need, its distance and a button to remove it", () => {
    const shown = step({ ...sword, locks: [lockOf("Killer Instinct"), lockOf("Avatar of Fire")] });
    const list = text(shown.slice(shown.indexOf(">Your locks<")));
    expect(list).toMatch(/Killer Instinct Works with a condition (?:At least )?\d+ passive points from the start/);
    expect(list).toMatch(/This lock needs Low Life/);
    expect(shown).toContain('aria-label="Remove the lock of Killer Instinct"');
    expect(shown).toContain('aria-label="Remove the lock of Avatar of Fire"');
    expect(list).toMatch(/All locks together: (Possible They fit in the points at level 100: 123 passive points and 8 ascendancy points|Not known yet)/);
  });

  it("keeps a lock that the tree of the class does not have, with a warning in the list and on the tree", () => {
    const special = files.tree.ascendancies.find(({ name }) => name === "Lich")!;
    const node = [...passiveTree(files.tree, "Witch", special.id).nodes.values()].find((one) => one.ascendancyId === special.id && one.kind === "notable")!;
    const shown = text(step({ ...spark, locks: [{ id: node.contentId, name: node.name }] }));
    expect(shown).toContain("One character cannot have all of your locks. See “Your locks” below the tree.");
    expect(shown).toContain(`Warning: ${node.name} is not on the tree of Sorceress / Stormweaver.`);
    expect(shown).toContain("All locks together: Not possible");
    expect(text(step({ ...spark, locks: [lockOf("Avatar of Fire")] }))).not.toContain("One character cannot");
  });

  it("shows no raw data name", () => {
    for (const choices of [{ ...spark, locks: [lockOf("Killer Instinct")], preferences: [like("Low Life")] }, { ...sword, secondDefence: "Block" as const }])
      expect(text(step(choices))).not.toMatch(/Metadata|undefined|null|\w+_\w+|\[object|works sometimes/i);
  });
});

describe("the information of a node", () => {
  const show = (choices: Partial<BuildChoices>, name: string, change: Partial<Parameters<typeof NodeInfo>[0]> = {}) => {
    const { tree, match } = matchOf(treeOf(choices));
    return renderToStaticMarkup(<NodeInfo tree={tree} node={nodeOf(tree, name)} match={match} locks={new Set()} isOpen onLock={() => undefined} onShow={() => undefined} {...change} />);
  };

  it("has the answer and the reason of each line, and the ways", () => {
    const shown = show(sword, "Killer Instinct");
    expect(text(shown)).toMatch(/while on Low Life Possible .*It needs Low Life.* Ways:/);
    expect(text(shown)).toContain("Coward's Legacy");
    expect(text(show(sword, "Return to Nature"))).toMatch(/if you've Killed Recently Works with a condition /);
  });

  it("has a closed part with more ways only when it is open, and only for a line with a condition (decision 31)", () => {
    const { tree, match } = matchOf(treeOf({ mainSkill: "Whirling Slash", characterClass: "Huntress", additionalSkills: [{ name: "Bloodstalker", mode: "required" }] }));
    const node = [...tree.nodes.values()].find(({ stats }) => stats.some((stat) => /^\d+% increased Damage with Ambushing Skills$/.test(stat)))!;
    const line = vi.fn(match.moreWays.line);
    const info = (isOpen: boolean, one = node) => renderToStaticMarkup(<NodeInfo tree={tree} node={one} match={{ ...match, moreWays: { ...match.moreWays, line } }} locks={new Set()} isOpen={isOpen} onLock={() => undefined} onShow={() => undefined} />);
    expect(text(info(false))).toContain("It counts only for the attack that takes you out of Stealth. Bloodstalker gives Stealth.");
    expect(info(false)).not.toContain("More ways");
    expect(line).not.toHaveBeenCalled();
    expect(info(true)).toMatch(/<details><summary[^>]*>More ways<\/summary>/);
    expect(text(info(true))).toContain("More ways The build already has a way. It does not have these ways yet. Ways to get an attack from Stealth:");
    const works = [...tree.nodes.values()].find((one) => one.classNodes === undefined && one.stats.length > 0 && one.stats.every((stat) => match.line(stat).answer === "works"))!;
    expect(info(true, works)).not.toContain("More ways");
  });

  it("has a button for a lock only on a notable and a keystone, and only when the player can use it", () => {
    expect(show(spark, "Avatar of Fire")).toMatch(/<button[^>]*>Lock this node<\/button>/);
    const locked = show(spark, "Avatar of Fire", { locks: new Set([lockOf("Avatar of Fire").id]) });
    expect(locked).toMatch(/<button[^>]*>Remove the lock<\/button>/);
    // The label tells the state, so the button is not also a switch.
    for (const shown of [locked, show(spark, "Avatar of Fire")]) expect(shown).not.toContain("aria-pressed");
    expect(text(locked)).toMatch(/^Avatar of Fire Keystone Your lock/);
    expect(show(spark, "Avatar of Fire", { isOpen: false })).not.toMatch(/<button[^>]*>Lock this node/);
    const small = [...own(treeOf(spark)).nodes.values()].find(({ kind, stats }) => kind === "small" && stats.length > 0)!;
    expect(show(spark, "Avatar of Fire", { node: small })).not.toMatch(/<button[^>]*>(?:Lock this node|Remove the lock)/);
    expect(text(show(spark, "Avatar of Fire", { node: small }))).toContain("You can lock only a notable or a keystone.");
  });

  it("shows five ways and a button for the others, and says that two needs are both necessary", () => {
    const ways = Array.from({ length: 7 }, (_, index) => ({ kind: "skill" as const, text: `Way ${index}`, ...(index === 0 ? { preference: "AoE", also: ["a Totem"] } : {}) }));
    const markup = renderToStaticMarkup(<WayGroups groups={[{ need: "Low Life", ways }, { need: "a Totem", ways: [{ kind: "tree", text: "Oasis", node: 5 }], onlyFor: ["Attacks"] }]} onShow={() => undefined} />);
    expect(text(markup)).toContain("Both of these are necessary: It needs Low Life . Ways:".replace(" . ", ". "));
    expect(text(markup)).toContain("Way 0. It also needs a Totem. It fits your preference AoE. Needs another skill");
    expect(text(markup)).not.toContain("Way 5");
    expect(markup).toMatch(/<button[^>]*aria-expanded="false"[^>]*>and 2 more<\/button>/);
    expect(text(markup)).toContain("(only for Attacks). Ways:");
    expect(markup).toMatch(/<button type="button"[^>]*>Oasis<\/button>/);
  });

  it("shows a skill of the build that needs one more thing first, and without the mark for another skill (AA1)", () => {
    const { match } = matchOf(treeOf({ mainSkill: "Flame Breath", characterClass: "Druid" }));
    const { groups } = match.line("Empowered Attacks deal 8% increased Damage");
    const markup = renderToStaticMarkup(<WayGroups groups={groups} onShow={() => undefined} />);
    expect(text(markup.slice(0, markup.indexOf("</li>")))).toMatch(/Ways: Flame Breath of the build: "Consumes a Power Charge if possible to Empower the Skill"\. It also needs Power Charges\.$/);
    expect(text(markup)).toContain("Needs another skill");
  });
});

describe("the tree without a class (decision 24)", () => {
  const open: Partial<BuildChoices> = { mainSkill: "Spark", locks: [lockOf("Avatar of Fire")] };
  const tree = sharedTree(files.tree);
  const matchWith = (planner: PlannerTree, locks: readonly number[] = []) => {
    const own = lockedNodes(placesOfLocks(tree), locks);
    return matchTree(files.effects, nodesOfRules(tree, own), knownBuild(files.effects, planner.build)!, new Set(own.map(({ id }) => id)));
  };
  const place = [...tree.nodes.values()].find(({ classNodes }) => classNodes?.some(({ name }) => name === "Reflex Action"))!;
  const reflex = place.classNodes!.find(({ name }) => name === "Reflex Action")!;

  it("shows the shared tree with a notice, a button for the class and the search", () => {
    const markup = step(open);
    expect(markup).toContain('aria-label="Passive tree without a class"');
    expect(text(markup)).toContain("No class is selected. This is the tree that all classes share, without an ascendancy. 156 places have a different node for at least one class, and their information says so.");
    expect(markup).toMatch(/<button[^>]*>Choose a class<\/button>/);
    expect(markup).toContain("Search nodes by name or game text");
    expect(text(markup)).toContain("The page checks the locks for each class. The engine does not select a class yet.");
    // With a class, the notice is not there.
    expect(text(step({ ...open, characterClass: "Witch" }))).not.toContain("No class is selected");
  });

  it("gives each shared node the answer that it has with each class", () => {
    const planner = treeOf(open);
    const match = matchWith(planner);
    for (const { name } of files.tree.classes) {
      const own = passiveTree(files.tree, name, null);
      const ofClass = matchTree(files.effects, own.nodes.values(), knownBuild(files.effects, planner.build)!);
      for (const node of tree.nodes.values()) if (node.classNodes === undefined) expect(match.node(node).answer).toBe(ofClass.node(own.nodes.get(node.id)!).answer);
    }
  });

  it("marks a place that depends on the class only if each class has the same answer", () => {
    const planner = treeOf(open);
    const match = matchWith(planner);
    const { words } = treeWords(files.effects, knownNames(files.effects), planner.build, []);
    const places = playerNodes(tree).filter(({ classNodes }) => classNodes !== undefined);
    const answers = answerWork(match, places, words)(Infinity)!;
    let [marked, open_] = [0, 0];
    for (const one of places) for (const { id, answer: answerIn } of words) {
      const of = one.classNodes!.map(({ stats }) => TREE_GROUPS.find((group) => stats.some((stat) => answerIn(match.line(stat)) === group)));
      const same = of.every((answer) => answer === of[0]);
      expect(answers.get(one.id)!.get(id)).toBe(same ? of[0] : undefined);
      if (same && of[0] !== undefined) marked += 1;
      if (!same) open_ += 1;
    }
    expect(marked).toBeGreaterThan(0);
    expect(open_).toBeGreaterThan(0);
  });

  it("keeps the locks and the intent when the player selects a class later, and does not select one", () => {
    const locks = [lockOf("Avatar of Fire"), { id: reflex.contentId, name: reflex.name }];
    const state = stateWith({ ...open, locks });
    const list = () => previewSkillList(toBuildIntent(state.choices), data);
    const before = JSON.stringify([toBuildIntent(state.choices), list()]);
    step(state.choices);
    expect(JSON.stringify([toBuildIntent(state.choices), list()])).toBe(before);
    expect(state.choices.characterClass).toBe("");
    // The locks do not change the skill list.
    const without = previewSkillList(toBuildIntent({ ...state.choices, locks: [] }), data);
    const now = list();
    expect(now.ok && without.ok && JSON.stringify(now.ranking) === JSON.stringify(without.ranking)).toBe(true);
    expect(chooseClass(state, "Huntress", data).choices).toMatchObject({ characterClass: "Huntress", locks });
    // The lock of one class finds its place, and its text acts on the rules.
    expect(placesOfLocks(tree).get(reflex.contentId)).toBe(place);
    expect(lockedNodes(placesOfLocks(tree), [reflex.contentId, 1])).toMatchObject([{ id: place.id, contentId: reflex.contentId, name: "Reflex Action", stats: reflex.stats }]);
  });

  it("says which classes can have all locks together", () => {
    const row = { id: reflex.contentId, name: reflex.name };
    const show = (done: Parameters<typeof YourLocks>[0]["check"]) => text(renderToStaticMarkup(<YourLocks locks={[row]} check={done} points={files.effects.points} classesOf={() => reflex.classes} answerOf={() => undefined} onShow={() => undefined} onRemove={() => undefined} />));
    const one = (className: string, answer: "possible" | "not possible" | "not known yet", ...ascendancies: string[]) => ({ className, answer, ascendancies });
    const shown = show({ all: 4, done: [one("Witch", "possible", "Lich", "Abyssal Lich"), one("Monk", "possible"), one("Druid", "not known yet"), one("Ranger", "not possible")] });
    expect(shown).toContain("2 of 4 classes can have all of these locks together. They fit in the points at level 100: 123 passive points and 8 ascendancy points. Possible Witch (only with Lich or Abyssal Lich), Monk Not known yet Druid Not possible Ranger");
    expect(shown).toContain("Only these classes have this node: Huntress");
    const part = show({ all: 4, done: [one("Ranger", "not possible")] });
    expect(part).toContain("The page checks the locks for each class. Not possible Ranger");
    expect(part).not.toContain("found no class");
    expect(show({ all: 1, done: [one("Ranger", "not possible")] })).toContain("The page found no class that can have all of these locks together.");
  });
});

describe("the menu “Show” (decision 25)", () => {
  const choices: Partial<BuildChoices> = { mainSkill: "Arc", characterClass: "Sorceress", ascendancy: "Stormweaver", mainDefence: "Energy Shield", preferences: [like("Critical Hits"), like("Lightning")], additionalSkills: [{ name: "Orb of Storms", mode: "required" }] };
  const planner = treeOf(choices);
  const { tree, match } = matchOf(planner);
  const nodes = playerNodes(tree);
  const { build, tagsOf } = planner;
  const { words, without } = treeWords(files.effects, knownNames(files.effects), build, [build.mainSkill!, ...build.otherSkills].flatMap(tagsOf));
  const answers = answerWork(match, nodes, words)(Infinity)!;
  const idOf = (name: string) => words.find((word) => word.name === name)!.id;
  const marked = (on: ReadonlySet<string>, hidden: readonly (typeof TREE_GROUPS)[number][] = []) => {
    const groups = groupNodes(nodes, answers, on);
    return new Set(TREE_GROUPS.filter((group) => !hidden.includes(group)).flatMap((group) => groups[group]).map(({ id }) => id));
  };

  it("has the skills, the defence, the preferences, the tags of both skills and the general word", () => {
    expect(words.map(({ name, kind, start }) => [name, kind, start])).toEqual([
      ["Arc", "main skill", true], ["Orb of Storms", "additional skill", false], ["Energy Shield", "defence", true], ["Critical Hits", "preference", true], ["Lightning", "preference", true],
      ...["Chaining", "Projectile", "Repeatable", "Spell", "AoE", "Duration", "Orb", "Remnant"].map((name) => [name, "tag", false]),
      ["Helps each build", "general", false],
    ]);
    expect(without).toEqual({ preference: [], tag: ["Sustained"] });
  });

  /** The names of "Preferences" that have no word, with the reviewed reason. The names in a group have "; " between them. */
  const WITHOUT_WORD: Readonly<Record<string, string>> = {
    "The engine has no subject, state or fact for it, or no line of the tree uses it": "Nova; Wind; Conditional; Payoff; Staged; Sustained; Merging; Perfect Timing; Remote Skills; Rearming Hazards; Eviscerate Additional Strikes; Unarmed Attacks; Unarmed Damage; Weapon Sets; Equipped; Faster than your weapon; Slower than your weapon; Dash; Teleport; Leap; Ruptured Bleeding; Blood Loss; Shatter; Overkill; Electrified Impale; Spectral Impale; Broken Stance; Wind Blades; Primed for Freeze; Primed for Electrocution; Thorny Ground; Elemental Surges; Sacrifice; Sacrificial Flame; Affinity; Earthen Formation; Forged in Flame; Ice Crystal Shattering; Jade; Ordnance; Maximum Ordnance; Phased Form; Unbound Fury; Valour; Whirlwinds; Pack; Temporary Minion; Reviving Minions; Minion Death and Killing Minions; Link; Knight Standard; Buff/Debuff Magnitude; Non-Stacking Effects; Consecrated Ground; Effect of Consecrated Ground you create; Primed for Stun; Primed for Immobilisation; Sundered Armour; Riven Armour; Engulfed In Darkness; Withering Ground; Oil Ground; Covered in Oil; Covered In Ash; Drenched; Faerie Fire; Chance to inflict 1 Faerie Fire; Debuffs; Effect Consumption; Dismember; Toughness; Monster Power; Monster Soul Eater; Rarity; Split; Returning; Tailwind; Executioner; Sulphite Intoxication; Lucky; Surpassing Chance; Efficiency; Recently; Light Radius; Grows with Life; Grows with Mana; Grows with Strength; Grows with Dexterity; Grows with your shield; Stat Totals; Adding to Stat Totals; Gaining Stats from other Stats; Equippable Armours; Bucklers; Targes; Overflow; Life Loss; Physical Damage taken; Player Heavy Stun",
    "The engine has only a wider subject": "Killing Blow; Hit Damage; Damage Contributing to Ailments; Spreading Ailments; Aggravated Bleeding; Compounding Ignite; Electrocute Buildup; Electrocution buildup; Flammability Magnitude; Ignite Magnitude; Ignite duration; Impale Magnitude; Magnitude of Bleeding inflicted; Magnitude of Bleeding you inflict; Magnitude of Chill inflicted; Magnitude of Poison inflicted; Magnitude of Shock inflicted; Magnitude of Shock you inflict; Chance to inflict Bleeding; Chance to Aggravate Bleeding; Chance to Poison; Chance to create an additional Remnant; Bear; Werewolf; Wyvern; Molten Fissures; Command; Totem Duration; Totem Life; Trap Limit; Warcry Duration; Activating Marks; Effect of your Mark Skills; Knockback Distance; Crushed; Critical Weakness; Magnitude of Critical Weakness inflicted; Chance to Blind Enemies; Chance to Hinder Enemies; Chance to Hinder Enemies you spread Poison to; Chance to Crush; Parried Debuff Magnitude; Freeze Threshold; Reload speed; Explosion Area of Effect; Chaining range; all Attributes; Energy Shield Recharge Rate; speed of Recoup Effects; Maximum Resistances; Fire Resistance; Cold Resistance; Lightning Resistance; Chaos Resistance; all Elemental Resistances; all Maximum Elemental Resistances; Chaos Damage taken; Player Stun Threshold",
    "The engine has only a smaller or a different state": "Corrupted Blood; Light Stun; Corpses; Boosted by Blood Ground; Weaknesses; Inflicting Weakness; Revealing Weaknesses; Item Armour; Unarmed; Crossbow Reloading",
    "It is more than one subject or fact together, and this needs a new rule": "Damage Types; Elemental Damage Types; Attack Damage; Spell Damage; Elemental Damage; Armour and Evasion Rating; Armour, Evasion and Energy Shield",
  };
  it("has a word for each name of “Preferences”, or a reviewed reason", () => {
    const names = mechanicSearch(data).search.map(({ name }) => name);
    const known = knownNames(files.effects);
    expect(names.filter((name) => !known.has(nameKey(name))).sort()).toEqual(Object.values(WITHOUT_WORD).flatMap((all) => all.split("; ")).sort());
  });

  it("names a selected preference that has no word", () => {
    const show = (...names: string[]) => {
      const { words: own, without: rest } = treeWords(files.effects, knownNames(files.effects), { ...build, preferences: names }, []);
      return text(renderToStaticMarkup(<ShowWords words={own} missing={rest.preference} on={wordsOn(own, {})} counts={undefined} hidden={[]} onSwitch={() => undefined} />));
    };
    expect(show("Lightning", "Chaos Resistance")).toContain("Not in this menu yet: Chaos Resistance. The tree can still have nodes for it. Use the search.");
    expect(show("Chaos Resistance", "Attack Damage")).toContain("Not in this menu yet: Chaos Resistance, Attack Damage. The tree can still have nodes for them. Use the search.");
    expect(show("Lightning", "Dual Wielding")).not.toContain("Not in this menu yet");
  });

  it("keeps the nodes of the main skill when an additional skill has a better answer", () => {
    const start: Partial<BuildChoices> = { mainSkill: "Lightning Arrow", characterClass: "Ranger", weapon: "Bows" };
    const of = (more: Partial<BuildChoices>) => {
      const now = treeOf({ ...start, ...more });
      const found = matchOf(now);
      const all = treeWords(files.effects, knownNames(files.effects), now.build, []).words;
      const places = playerNodes(found.tree);
      const given = answerWork(found.match, places, all)(Infinity)!;
      const id = (kind: string) => all.find((word) => word.kind === kind)!.id;
      const groupsOf = (...kinds: string[]) => groupNodes(places, given, new Set(kinds.map(id)));
      return { found, groupsOf, main: shownAndHidden(wordCounts(all, given).get(id("main skill"))!, []).shown };
    };
    const alone = of({});
    const both = of({ additionalSkills: [{ name: "Gas Arrow", mode: "required" }] });
    const poison = "10% increased Magnitude of Poison you inflict";
    expect([alone.found.match.line(poison).answer, both.found.match.line(poison).answer]).toEqual(["possible", "works"]);
    expect(both.main).toBeGreaterThanOrEqual(alone.main);
    const node = playerNodes(both.found.tree).find(({ stats }) => stats.length === 1 && stats[0] === poison)!;
    expect(both.groupsOf("main skill").possible).toContain(node);
    expect(both.groupsOf("main skill").works).not.toContain(node);
    expect(both.groupsOf("main skill", "additional skill").works).toContain(node);
    expect(both.groupsOf("main skill", "additional skill").possible).not.toContain(node);
  });

  it("gives each word the number of nodes that it marks with the switches", () => {
    for (const hidden of [[], ["possible"], ["works", "works sometimes"]] as const) {
      const counts = wordCounts(words, answers);
      for (const { id } of words) {
        const numbers = shownAndHidden(counts.get(id)!, hidden);
        expect(numbers.shown).toBe(marked(new Set([id]), hidden).size);
        expect(numbers.shown + numbers.hidden).toBe(marked(new Set([id])).size);
      }
    }
    for (const name of ["Arc", "Energy Shield", "Critical Hits", "Lightning", "Helps each build"]) expect(marked(new Set([idOf(name)])).size, name).toBeGreaterThan(20);
  });

  it("does not mark a node at the start that only helps each build, and the search still finds it", () => {
    const start = wordsOn(words, {});
    const only = [...marked(new Set([idOf("Helps each build")]))].filter((id) => words.every((word) => word.id === "general" || !answers.get(id)!.has(word.id)));
    expect(only.length).toBeGreaterThan(100);
    const shown = marked(start);
    for (const id of only) expect(shown.has(id)).toBe(false);
    const node = tree.nodes.get(only[0]!)!;
    expect(searchNodes(tree, node.name)!.map((one) => one.node)).toContain(node);
  });

  it("shows the nodes of each selected word, and none without a word", () => {
    const [first, second] = [idOf("Energy Shield"), idOf("Lightning")];
    const both = marked(new Set([first, second]));
    expect(both).toEqual(new Set([...marked(new Set([first])), ...marked(new Set([second]))]));
    expect(marked(new Set()).size).toBe(0);
    const cleared = switchTreeWords(initialState, Object.fromEntries(words.map(({ id }) => [id, false]))).treeWords!;
    expect(wordsOn(words, cleared).size).toBe(0);
    expect(wordsOn(words, switchTreeWords({ ...initialState, treeWords: cleared }, { [first]: true }).treeWords!)).toEqual(new Set([first]));
    expect(switchTreeWords({ ...initialState, treeWords: cleared }, null)).toEqual({ treeWords: {} });
  });

  it("is beside the search, and says what the tree shows without a word", () => {
    const markup = step(choices);
    expect(markup).toMatch(/<button[^>]*aria-haspopup="dialog"[^>]*>Show<span[^>]*>4 of 14<\/span>/);
    expect(text(markup)).not.toContain("No word in “Show” is selected.");
    expect(text(step(choices, { words: Object.fromEntries(words.map(({ id }) => [id, false])) }))).toContain("No word in “Show” is selected. The tree shows all nodes without a mark for your build.");
  });

  it("has a check box, a name and a number for each word", () => {
    const onSwitch = vi.fn();
    const markup = renderToStaticMarkup(<ShowWords words={words} missing={without.preference} on={wordsOn(words, {})} counts={wordCounts(words, answers)} hidden={[]} onSwitch={onSwitch} />);
    expect(markup.match(/<input type="checkbox"/g)).toHaveLength(words.length);
    expect(markup.match(/checked=""/g)).toHaveLength(4);
    expect(text(markup)).toMatch(/Main skill Arc [\d,]+ Additional skills Orb of Storms [\d,]+ Defences Energy Shield \d+ Preferences Critical Hits \d+ Lightning \d+ Tags of your skills .+ Other Helps each build [\d,]+ Clear all Back to the start$/);
  });
});

describe("the word Ambushing (decisions 30 and 31)", () => {
  const choices: Partial<BuildChoices> = { mainSkill: "Whirling Slash", characterClass: "Huntress", preferences: [like("Ambushing")], additionalSkills: [{ name: "Bloodstalker", mode: "required" }] };
  const planner = treeOf(choices);
  const { tree, match } = matchOf(planner);
  const nodes = playerNodes(tree);
  const { words } = treeWords(files.effects, knownNames(files.effects), planner.build, []);
  const answers = answerWork(match, nodes, words)(Infinity)!;
  const counts = wordCounts(words, answers);
  const { id } = words.find(({ name }) => name === "Ambushing")!;
  const on = new Set([id]);
  const onlyWorks: readonly TreeGroup[] = ["works sometimes", "possible"];
  const marks = (hidden: readonly TreeGroup[]) => { const groups = groupNodes(nodes, answers, on); return TREE_GROUPS.filter((group) => !hidden.includes(group)).reduce((all, group) => all + groups[group].length, 0); };

  it("shows both numbers and a notice, and the button turns on the switches that hide the nodes", () => {
    const all = marks([]);
    expect(all).toBeGreaterThan(5);
    expect([marks(onlyWorks), shownAndHidden(counts.get(id)!, onlyWorks)]).toEqual([0, { shown: 0, hidden: all }]);
    const menu = (hidden: readonly TreeGroup[]) => text(renderToStaticMarkup(<ShowWords words={words} missing={[]} on={on} counts={counts} hidden={hidden} onSwitch={() => undefined} />));
    expect(menu(onlyWorks)).toContain(`Ambushing 0 (${all} hidden)`);
    expect(menu([])).toMatch(new RegExp(`Ambushing ${all} (?!\\()`));
    const found = hiddenWords(words, on, counts, onlyWorks)!;
    const markup = renderToStaticMarkup(<HiddenNotice found={found} onShow={() => undefined} />);
    expect(text(markup)).toBe(`No node has a mark for your build. The switches hide each node of Ambushing (${all}). Show them`);
    expect(markup).toMatch(/<button[^>]*>Show them<\/button>/);
    // The button uses the same action as the switches.
    let state: PlannerState = { ...stateWith(choices), hiddenGroups: onlyWorks };
    for (const group of found.groups) state = { ...state, ...toggleTreeGroup(state, group) };
    expect(marks(state.hiddenGroups)).toBe(all);
    expect([state.choices, state.treeWords]).toEqual([stateWith(choices).choices, initialState.treeWords]);
    // The page has the place for the notice before the answers are ready.
    expect(text(step(choices, { hiddenGroups: onlyWorks }))).not.toContain("The switches hide");
  });

  it("has a notice for one of more words, only for a selected word, and only turns on the switches that hide its nodes", () => {
    const word = (name: string, ...numbers: [number, number, number]) => ({ word: { ...words[0]!, id: name, name }, counts: { works: numbers[0], "works sometimes": numbers[1], possible: numbers[2] } });
    const some = [word("A", 4, 1, 0), word("B", 0, 3, 0), word("C", 0, 0, 0)];
    const of = (selected: string[], hidden: readonly TreeGroup[]) => hiddenWords(some.map((one) => one.word), new Set(selected), new Map(some.map((one) => [one.word.id, one.counts])), hidden);
    expect(of(["A", "B", "C"], onlyWorks)).toEqual({ words: [{ name: "B", nodes: 3 }], isAll: false, groups: ["works sometimes"] });
    expect(of(["B", "C"], onlyWorks)).toMatchObject({ isAll: true });
    expect(of(["A", "C"], onlyWorks)).toBeUndefined();
    expect(of(["B"], ["works", "possible"])).toBeUndefined();
    expect(of(["A", "B"], TREE_GROUPS)).toEqual({ words: [{ name: "A", nodes: 5 }, { name: "B", nodes: 3 }], isAll: true, groups: ["works", "works sometimes"] });
  });

  it("has more ways for a state that the build has, without a skill with a Never use mechanic", () => {
    const states = (more: Partial<BuildChoices> = {}) => { const now = treeOf({ ...choices, ...more }); return wantedStates(matchOf(now).match, now.build.preferences); };
    const [state, ...others] = states();
    expect(others).toEqual([]);
    expect(state).toMatchObject({ id: "Ambushing", name: "Ambushing", answer: "works sometimes", ways: [] });
    const skills = (all: ReturnType<typeof states>) => all[0]!.more.filter(({ kind }) => kind === "skill").map(({ name }) => name);
    expect(skills([state!])).toContain("Eclipse");
    const markup = renderToStaticMarkup(<WantedStates states={[state!]} onShow={() => undefined} />);
    expect(markup).toMatch(/<details><summary[^>]*>More ways<\/summary>/);
    expect(text(markup)).toContain("Ambushing Works with a condition Bloodstalker gives Stealth. More ways");
    const eclipse = Object.values(files.effects.skills).find(({ name }) => name === "Eclipse")!;
    const [mechanic] = planner.tagsOf(eclipse.id).filter((tag) => !planner.tagsOf(planner.build.mainSkill!).includes(tag) && !planner.tagsOf(planner.build.otherSkills[0]!).includes(tag));
    expect(skills(states({ neverUse: [mechanic!] }))).not.toContain("Eclipse");
    // A state that the build does not have has the ways to get it, and no second list.
    const [missing] = states({ additionalSkills: [] });
    expect(missing).toMatchObject({ answer: "possible", more: [] });
    expect(missing!.ways.length).toBeGreaterThan(0);
    // One preference for more than one state: each has its own name.
    expect(states({ preferences: [like("Elemental Ground Surfaces")] }).map(({ name }) => name)).toEqual(["Chilled Ground", "Shocked Ground", "Ignited Ground"].map((name) => `Elemental Ground Surfaces: ${name}`));
  });
});

describe("a load that fails", () => {
  afterEach(() => void vi.unstubAllGlobals());
  const answer = (bodies: Record<string, unknown>) =>
    vi.stubGlobal("fetch", async (url: string) => {
      const body = bodies[url.split("/").at(-1)!];
      return { ok: body !== undefined, status: body === undefined ? 404 : 200, json: async () => body };
    });
  const good = { "tree-data.json": treeFile, "tree-effects.json": effectsFile };

  it("reads the two files", async () => {
    answer(good);
    expect(await loadTree()).toMatchObject({ status: "ready", files: { tree: { commit: files.tree.commit }, effects: { points: { passive: 123, ascendancy: 8 } } } });
  });

  it("shows a message for a missing file, an old file and missing code", async () => {
    answer({ "tree-data.json": treeFile });
    await expect(loadTreeFiles()).rejects.toThrow("Passive tree request failed (404)");
    const results = [await loadTree()];
    answer({ "tree-effects.json": effectsFile });
    results.push(await loadTree());
    answer({ ...good, "tree-data.json": { ...(treeFile as object), schemaVersion: "0.9" } });
    results.push(await loadTree());
    answer({ ...good, "tree-effects.json": { ...(effectsFile as object), version: "4.2a" } });
    results.push(await loadTree(), await loadTree(() => Promise.reject(new Error("no code"))));
    expect(results).toHaveLength(5);
    for (const state of results) {
      expect(state).toEqual({ status: "failed" });
      const markup = renderToStaticMarkup(<TreeContent state={state} tree={treeOf(spark)} />);
      expect(markup).toContain('role="alert"');
      expect(text(markup)).toBe("The passive tree did not load. Load the page again. The other steps still work.");
    }
  });

  it("shows the same message when the files are from different data than the page", () => {
    const planner = treeOf(spark);
    expect(text(step(spark, { build: { ...planner.build, mainSkill: "unknown" } }))).toContain("The passive tree did not load.");
    expect(text(step(spark, { className: "Nobody" }))).toContain("The passive tree did not load.");
  });
});
