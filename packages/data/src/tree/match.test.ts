// The match rule with small made-up skills, nodes and texts, and answers that a person worked out. The table of states is the real one.
import { describe, expect, it } from "vitest";
import { parseEffects } from "./effects.js";
import type { EffectsData, EffectSkill } from "./load-effects.js";
import { lockChangesAnswers, matchTree, statesWithName, type LineAnswer, type TreeBuild, type TreeMatch } from "./match.js";

type Part = EffectSkill["parts"][number];
const attack = (...types: string[]): Part => ({ id: "attack", types: ["Attack", "Hit", ...types], sets: [{ stats: {}, multiplier: true }] });
const spell = (type: "Fire", ...types: string[]): Part => ({ id: "spell", types: ["Spell", "Hit", type, ...types], sets: [{ stats: { [`spell_minimum_base_${type.toLowerCase()}_damage`]: 1 } }] });
const skill = (name: string, parts: Part[], more: Partial<EffectSkill> = {}): EffectSkill => ({ id: name, name, attributes: [], parts, notWith: [], offHand: [], quality: null, ...more });
const SKILLS = [
  skill("Slash", [attack("Melee")]),
  skill("Bolt", [spell("Fire", "Projectile")], { quality: ["+1 Bolt"] }),
  skill("Rot", [{ id: "rot", types: ["Spell", "Area", "Duration", "DamageOverTime", "Chaos"], sets: [] }]),
  skill("Pet", [{ id: "pet", types: ["CreatesMinion", "Duration"], minionTypes: ["Attack"], sets: [] }]),
  skill("Two Parts", [{ ...attack("Melee"), id: "blow" }, { id: "wave", types: ["Area", "Duration"], sets: [] }]),
  skill("Shot", [attack("Projectile")]),
  skill("Two Durations", [{ id: "curse", types: ["AppliesCurse", "Duration"], sets: [] }, { id: "field", types: ["Area", "Duration"], sets: [] }]),
  skill("Bleeder", [{ ...attack("Melee"), sets: [{ stats: { "base_chance_to_inflict_bleeding_%": 100 }, multiplier: true }] }]),
];
/** The text of a line is also its reading. "? reason" is a reviewed "not known". */
const data = (...texts: string[]): EffectsData => ({
  version: "4.2b.1",
  sources: {},
  texts: Object.fromEntries(texts.map((text) => [text, text.startsWith("? ") ? { source: "reviewed", effects: [], unknown: text.slice(2) } : { source: "reviewed", effects: parseEffects(text, "50%") }])),
  skills: Object.fromEntries(SKILLS.map((one) => [one.id, one])),
  supports: {},
  uniques: { "Coward's Legacy": "Belt", "Redbeak": "One Hand Sword", "Viper's Pledge": "Gloves" },
  points: { passive: 123, ascendancy: 8 },
});
const node = (id: number, ...stats: string[]) => ({ id, name: `Node ${id}`, stats });
const build = (mainSkill: string | null, more: Partial<TreeBuild> = {}): TreeBuild => ({ set: { main: "One Hand Sword", offHand: null }, mainSkill, otherSkills: [], mainDefence: null, secondDefence: null, preferences: [], ...more });
const matchOf = (one: TreeBuild, nodes: ReturnType<typeof node>[], locks: number[] = []): TreeMatch => matchTree(data(...nodes.flatMap(({ stats }) => stats)), nodes, one, new Set(locks));
const answer = (text: string, one: TreeBuild): LineAnswer => matchOf(one, [node(1, text)]).line(text);

describe("the needs of a skill", () => {
  it("separates an attack, a spell, damage over time and a Minion", () => {
    const damage = (text: string) => SKILLS.slice(0, 4).map(({ id }) => answer(text, build(id)).answer);
    expect(damage("damage [damage]")).toEqual(["works", "works", "works", "does not work"]);
    expect(damage("damage [damage] [Attack]")).toEqual(["works", "does not work", "does not work", "does not work"]);
    expect(damage("damage [damage] [Spell]")).toEqual(["does not work", "works", "works", "does not work"]);
    expect(damage("crit [can crit]")).toEqual(["works", "works", "does not work", "does not work"]);
    expect(damage("damage [deals:Fire]")).toEqual(["does not work", "works", "does not work", "does not work"]);
    expect(damage("duration [Duration]")).toEqual(["does not work", "does not work", "works", "works"]);
  });

  it("gives the reason with the name of the skill and the missing fact", () => {
    expect(answer("damage [damage] [Attack]", build("Bolt"))).toMatchObject({ answer: "does not work", reason: "Bolt is not an Attack.", subjects: [] });
    expect(answer("damage [damage] [Spell]", build("Bolt"))).toMatchObject({ answer: "works", reason: "Bolt deals damage. Bolt is a Spell.", subjects: ["main skill"] });
  });

  it("gives no extra damage to damage over time, and a hit must have the damage that a gain line reads", () => {
    const mixed = { ...SKILLS[1]!, parts: [{ ...SKILLS[1]!.parts[0]!, id: "hit" }, { id: "cloud", types: ["DamageOverTime", "Physical"], sets: [] }] };
    const [all, physical] = ["extra-damage [damage] gain(All:Cold)", "extra-damage [deals:Physical] gain(Physical:Cold)"] as const;
    const of = (text: string, one: EffectSkill) => matchTree({ ...data(text), skills: { Bolt: one } }, [node(1, text)], build("Bolt")).line(text);
    const why = "Bolt deals this damage only over time, and damage over time cannot benefit from damage Gain.";
    expect([of(all, SKILLS[1]!).answer, of(all, mixed).answer]).toEqual(["works", "works"]);
    expect(of(physical, mixed)).toMatchObject({ answer: "does not work", reason: why });
    expect(of(physical, SKILLS[1]!).reason).toBe("Bolt deals no Physical damage.");
    expect(of(all, { ...mixed, parts: mixed.parts.slice(1) })).toMatchObject({ answer: "does not work", reason: why, subjects: [] });
    // The other damage lines stay, and a second skill that hits is sufficient.
    expect(answer("damage [damage]", build("Rot")).answer).toBe("works");
    expect(answer(all, build("Rot", { otherSkills: ["Bolt"] }))).toMatchObject({ answer: "works", subjects: ["additional skill"] });
  });

  it("X4: a line with more than one effect that fails gives the reason of the effect that needs the least more", () => {
    const why = (text: string, main: string, more: Partial<TreeBuild> = {}) => { const { answer: level, reason } = answer(text, build(main, more)); expect(level, text).toBe("does not work"); return reason; };
    // Only the second effect has one need that fails.
    expect(why("bleeding [Hit] [deals:Cold] [causes:Bleeding]; bleeding [Hit] [deals:Fire] [causes:Freeze]", "Bolt")).toBe("Bolt does not cause Freeze by itself.");
    // The needs are met, and the state fails.
    expect(why("damage [damage] [Attack]; damage [damage] {UsingShield}", "Bolt", { set: { main: "One Hand Sword", offHand: "Focus" } })).toMatch(/^This needs a Shield\./);
    // Effects that differ in one need are one reason. A tie of different effects keeps the first one.
    expect(why("shock [Hit] [deals:Physical]; shock [Hit] [deals:Cold]; shock [Hit] [deals:Chaos]", "Bolt")).toBe("Bolt deals no Physical, Cold or Chaos damage.");
    expect(why("damage [Hit] [Attack]; area [Hit] [Projectile] [Area]", "Bolt")).toBe("Bolt is not an Attack.");
    // Two needs fail in each effect, and the first of them is the same.
    expect(why("shock [Hit] [deals:Physical]; shock [Hit] [deals:Cold]", "Rot")).toBe("Rot does not hit.");
  });

  it("X4: the reason names what the skill already has, only if the reading of the line has it and no locked node takes it away", () => {
    const line = "shock [Hit] [deals:Physical] already(Fire>shock-chance); shock [Hit] [deals:Cold]";
    const already = "Bolt deals only Fire damage, and this already contributes to the chance to Shock. The line helps if Bolt also deals Physical or Cold damage.";
    const plain = "Bolt deals no Physical or Cold damage.";
    expect(answer(line, build("Bolt"))).toMatchObject({ answer: "does not work", reason: already });
    expect(answer(line.replace("already(Fire", "already(Chaos"), build("Bolt")).reason).toBe(plain);
    expect(answer(line.replace(" already(Fire>shock-chance)", ""), build("Bolt")).reason).toBe(plain);
    for (const loss of ["no", "unsure"]) expect(matchOf(build("Bolt"), [node(1, line), node(2, `other ${loss}(shock-chance)`)], [2]).line(line).reason, loss).toBe(plain);
  });

  it("needs all facts in the same part of a skill", () => {
    expect(answer("area [Area]", build("Two Parts")).answer).toBe("works");
    expect(answer("damage [Attack] [Area]", build("Two Parts")).answer).toBe("does not work");
  });

  it("reads A or B, and a fact that the skill must not have", () => {
    expect(answer("damage [Projectile|Melee]", build("Slash")).answer).toBe("works");
    expect(answer("damage [Projectile|Area]", build("Slash")).answer).toBe("does not work");
    expect(answer("damage [Attack] [!Melee]", build("Slash")).answer).toBe("does not work");
    expect(answer("damage [Attack] [!Area]", build("Slash")).answer).toBe("works");
  });
});

it("reads a reviewed fact before the types: true, and not settled by the text", () => {
  const cloud = (reviewed: Record<string, boolean>) => ({ ...data("damage [detonated]"), skills: { Rot: { ...SKILLS[2]!, parts: [{ ...SKILLS[2]!.parts[0]!, reviewed }] } } });
  const of = (reviewed: Record<string, boolean>) => matchTree(cloud(reviewed), [], build("Rot")).line("damage [detonated]").answer;
  expect([of({ detonated: true }), of({ detonated: false }), of({})]).toEqual(["works", "not known", "does not work"]);
});

it("W2: a unique item whose need is not known gives \"not known\", and it does not take a state away", () => {
  const of = (text: string, reviewed: Record<string, boolean>) => matchTree({ ...data(text), skills: { Nova: { ...SKILLS[2]!, id: "Nova", name: "Nova", parts: [{ id: "nova", types: ["Area"], sets: [], reviewed }] } } }, [node(1, text)], build("Nova")).line(text);
  const line = "damage [damage] {enemy:Bleeding}";
  // Viper's Pledge needs a hit with Physical damage.
  expect(of(line, { Hit: true, damage: true, "deals:Fire": true }).answer).toBe("does not work");
  expect(of(line, { Hit: true, damage: true, "deals:Physical": false })).toMatchObject({ answer: "not known", reason: expect.stringContaining("It is not known if the unique item Viper's Pledge can give it to this build.") });
  expect(of(line, { Hit: true, damage: true, "deals:Physical": true })).toMatchObject({ answer: "possible", groups: [{ ways: [{ name: "Viper's Pledge" }] }] });
  // The build does not have the item now, so the enemy is not always Bleeding.
  expect(of("damage [damage] {!enemy:Bleeding}", { Hit: true, damage: true, "deals:Physical": false }).answer).toBe("works sometimes");
});

describe("the subjects", () => {
  it("names the main skill, an additional skill, or both", () => {
    const one = build("Slash", { otherSkills: ["Bolt"] });
    expect(answer("damage [Spell]", one).subjects).toEqual(["additional skill"]);
    expect(answer("damage [damage]", one).subjects).toEqual(["main skill", "additional skill"]);
  });

  it("names the main and the second defence, and a defence that nobody selected is general", () => {
    const one = build("Slash", { mainDefence: "Armour", secondDefence: "Evasion" });
    expect(["armour", "evasion", "energy-shield"].map((text) => answer(text, one)).map(({ answer: id, subjects }) => [id, ...subjects])).toEqual([["works", "main defence"], ["works", "second defence"], ["works", "general"]]);
  });

  it("names a preference for a topic and for a state", () => {
    expect(answer("area [Area]", build("Rot", { preferences: ["AoE"] })).subjects).toEqual(["main skill", "preference"]);
    expect(answer("life {LowLife}", build("Slash", { preferences: ["low life"] })).subjects).toEqual(["general", "preference"]);
    expect(answer("area [Area]", build("Slash", { preferences: ["AoE"] })).subjects).toEqual([]);
    expect(statesWithName("Low Life")).toEqual(["LowLife"]);
    // The other names of a state. A state that only comes from other states of the list is not one more entry.
    expect(statesWithName("ambushing")).toEqual(["Ambushing"]);
    expect(statesWithName("Elemental Ground Surfaces")).toEqual(["OnChilledGround", "OnShockedGround", "OnIgnitedGround"]);
    expect(statesWithName("Chaos Resistance")).toEqual([]);
  });

  it("gives no answer for a skill line without a main skill, and an answer for a defence", () => {
    expect(answer("damage [damage]", build(null))).toMatchObject({ answer: null, reason: "Select a main skill to get this answer." });
    expect(answer("armour", build(null)).answer).toBe("works");
  });
});

describe("the states", () => {
  it("says works sometimes for a condition of normal play, with the condition and its enemies", () => {
    expect(answer("damage [damage] {KilledRecently}", build("Slash"))).toMatchObject({ answer: "works sometimes", reason: "Slash deals damage. It counts if you've Killed Recently.", helps: "many enemies" });
  });

  it("says possible for a state from a unique item, and shows only an item that fits in the hands", () => {
    const names = (main: string) => answer("damage [damage] {LowLife}", build("Slash", { set: { main, offHand: null } })).groups.flatMap(({ ways }) => ways.map(({ name }) => name));
    expect(answer("damage [damage] {LowLife}", build("Slash")).answer).toBe("possible");
    expect(names("One Hand Sword")).toEqual(["Coward's Legacy", "Redbeak"]);
    expect(names("Wand")).toEqual(["Coward's Legacy"]);
    expect(answer("damage [damage] {LowLife}", build("Slash")).groups[0]!.ways[0]!.text).toContain("This is a random drop");
  });

  it("does not show a way when the skill does not have the facts", () => {
    expect(answer("damage [Spell] {LowLife}", build("Slash"))).toMatchObject({ answer: "does not work", reason: "Slash is not a Spell.", groups: [] });
  });

  it("gets the state from a skill of the build, and an additional skill can give it to the main skill", () => {
    const text = "damage [Attack] {enemy:Bleeding}";
    expect(answer(text, build("Bleeder"))).toMatchObject({ answer: "works sometimes", reason: "Bleeder is an Attack. It counts against Bleeding enemies. Bleeder can cause Bleeding." });
    expect(answer(text, build("Slash", { otherSkills: ["Bleeder"] })).answer).toBe("works sometimes");
    expect(answer(text, build("Slash"))).toMatchObject({ answer: "possible", groups: [{ need: "a Bleeding enemy", ways: [{ name: "Viper's Pledge" }] }] });
  });

  it("says that no way is known, and does not say possible", () => {
    const text = "damage [damage] {ConsumedBleeding}";
    expect(answer(text, build("Slash"))).toMatchObject({ answer: "does not work", groups: [] });
    expect(answer(text, build("Slash")).reason).toContain("the project knows no support, item or node that gives it to this build");
  });

  it("gets a state from the tree: possible from a free node, and works sometimes from a locked node", () => {
    const nodes = [node(1, "damage [damage] {Onslaught}"), node(2, "onslaught {Kill} >Onslaught")];
    const line = (locks: number[]) => matchOf(build("Slash"), nodes, locks).line(nodes[0]!.stats[0]!);
    expect(line([])).toMatchObject({ answer: "possible", groups: [{ need: "Onslaught", ways: [{ kind: "tree", node: 2, name: "Node 2" }] }] });
    expect(line([2])).toMatchObject({ answer: "works sometimes" });
    expect(line([2]).reason).toContain("The locked node Node 2 gives it.");
  });

  it("does not use a node that cannot give the state to this build", () => {
    const nodes = [node(1, "damage [damage] {Onslaught}"), node(2, "onslaught [Spell] {Kill} >Onslaught")];
    expect(matchOf(build("Slash"), nodes, [2]).line(nodes[0]!.stats[0]!).answer).toBe("does not work");
    expect(matchOf(build("Bolt"), nodes, [2]).line(nodes[0]!.stats[0]!).answer).toBe("works sometimes");
  });

  it("ends when two states need each other, and an outside way opens both", () => {
    const loop = [node(1, "other {Onslaught} >ArchonBuff"), node(2, "onslaught {ArchonBuff} >Onslaught"), node(3, "damage [damage] {Onslaught}")];
    const line = (nodes: typeof loop) => matchOf(build("Slash"), nodes, [1, 2]).line("damage [damage] {Onslaught}").answer;
    expect(line(loop)).toBe("does not work");
    expect(line([...loop, node(4, "archon {Kill} >ArchonBuff")])).toBe("possible");
  });

  it("gives the same answers in each order of the questions", () => {
    const nodes = [node(1, "other {Onslaught} >ArchonBuff"), node(2, "onslaught {ArchonBuff} >Onslaught"), node(3, "archon {Kill} >ArchonBuff"), node(4, "damage [damage] {Onslaught}"), node(5, "damage [damage] {ArchonBuff}")];
    const texts = nodes.flatMap(({ stats }) => stats);
    const ask = (order: string[]) => { const match = matchOf(build("Slash"), nodes, [1, 2]); const found = new Map(order.map((text) => [text, match.line(text)])); return texts.map((text) => found.get(text)); };
    expect(ask([...texts].reverse())).toEqual(ask(texts));
  });

  it("reads a state that must not be true", () => {
    expect(answer("damage [damage] {!FullLife}", build("Slash"))).toMatchObject({ answer: "works sometimes", reason: "Slash deals damage. It counts while not on Full Life." });
  });
});

describe("a value that is not known", () => {
  it("stays not known with its reason, and never becomes no", () => {
    expect(answer("? Nobody knows it.", build("Slash"))).toMatchObject({ answer: "not known", reason: "Nobody knows it.", subjects: [] });
    expect(answer("damage [damage] {UsingQuiver}", build("Slash"))).toMatchObject({ answer: "not known", reason: "It is not known if the player can equip this together with the weapon One Hand Sword." });
    expect(matchOf(build("Slash"), [node(1, "armour")]).line("a text that is not in the data").answer).toBe("not known");
    expect(answer("additional-quality", build("Slash"))).toMatchObject({ answer: "not known" });
    expect(answer("additional-quality", build("Bolt")).reason).toContain("+1 Bolt");
  });

  it("is not stronger than a fact that is certainly missing", () => {
    expect(answer("damage [Spell] {UsingQuiver}", build("Slash"))).toMatchObject({ answer: "does not work", reason: "Slash is not a Spell." });
  });
});

describe("a node and a harmful line", () => {
  it("shows the best answer of its lines, and a harmful line does not count", () => {
    const one = matchOf(build("Slash"), [node(1, "damage [Spell]", "damage [damage] {KilledRecently}", "life harm")]).node(node(1, "damage [Spell]", "damage [damage] {KilledRecently}", "life harm"));
    expect(one.answer).toBe("works sometimes");
    expect(one.lines.map(({ answer: id, warning }) => [id, warning])).toEqual([["does not work", undefined], ["works sometimes", undefined], ["works", "This line makes the build worse."]]);
  });

  it("warns about a harmful part only if it touches the build", () => {
    expect(answer("armour; damage [Spell] harm", build("Bolt")).warning).toBe("A part of this line makes the build worse.");
    expect(answer("armour; damage [Spell] harm", build("Slash")).warning).toBeUndefined();
  });

  it("shows the options of a node with their own answers", () => {
    const one = { ...node(1), options: [{ id: 11, name: "A", stats: ["damage [Spell]"] }, { id: 12, name: "B", stats: ["damage [Attack]"] }] };
    const found = matchTree(data("damage [Spell]", "damage [Attack]"), [one], build("Slash")).node(one);
    expect([found.answer, ...found.options.map(({ answer: id }) => id)]).toEqual(["works", "does not work", "works"]);
  });
});

describe("a locked change of the damage types", () => {
  const convert = "conversion [damage] convert(All:Fire); conversion [damage] only(Fire) harm";
  it("changes the damage of the skill through the mechanics library", () => {
    const nodes = [node(1, convert), node(2, "damage [deals:Fire]"), node(3, "damage [deals:Physical]"), node(4, "ignite [causes:Ignite]")];
    const answers = (locks: number[]) => { const match = matchOf(build("Slash"), nodes, locks); return nodes.slice(1).map(({ stats }) => match.line(stats[0]!).answer); };
    expect(answers([])).toEqual(["does not work", "works", "does not work"]);
    expect(answers([1])).toEqual(["works", "does not work", "works"]);
  });

  it("keeps the condition of the change", () => {
    const nodes = [node(1, "extra-damage [Attack] {KilledRecently} gain(Physical:Fire)"), node(2, "damage [deals:Fire]")];
    expect(matchOf(build("Slash"), nodes, [1]).line("damage [deals:Fire]").answer).toBe("works sometimes");
    expect(matchOf(build("Rot"), nodes, [1]).line("damage [deals:Fire]").answer).toBe("does not work");
  });
});

describe("the weapon set", () => {
  const lines = ["damage [damage] {DualWielding}", "damage [damage] {UsingShield}", "damage [damage] {UsingSword}", "damage [damage]", "damage [Spell]", "damage [damage] {KilledRecently}", "armour", "damage [damage] {LowLife}"];
  const answers = (main: string | null, offHand: string | null) => { const match = matchOf(build("Slash", { set: { main, offHand } }), [node(1, ...lines)]); return lines.map((text) => match.line(text).answer); };
  it("changes only the lines with a weapon condition", () => {
    const [two, shield] = [answers("One Hand Sword", "One Hand Sword"), answers("One Hand Mace", "Shield")];
    expect(two.slice(0, 3)).toEqual(["works", "does not work", "works"]);
    expect(shield.slice(0, 3)).toEqual(["does not work", "works", "does not work"]);
    expect(two.slice(3)).toEqual(["works", "does not work", "works sometimes", "works", "possible"]);
    expect(shield.slice(3)).toEqual(two.slice(3));
  });

  it("says possible for a weapon that the player did not select yet", () => {
    expect(answers(null, null).slice(0, 3)).toEqual(["possible", "possible", "possible"]);
  });

  it("needs two empty hands", () => {
    const empty = (main: string | null, offHand: string | null = null) => answer("damage [damage] {HandsEmpty}", build("Slash", { set: { main, offHand } }));
    expect([empty("Unarmed").answer, empty(null).answer, empty("One Hand Sword").answer, empty(null, "Shield").answer]).toEqual(["works", "possible", "does not work", "does not work"]);
    expect(empty("One Hand Sword").reason).toContain("the build has a weapon or an off-hand item");
  });
});

describe("a skill outside the build is a way (decision 21)", () => {
  const BLEED = "damage [Attack] {enemy:Bleeding}";
  const others = [...SKILLS, skill("Other Bleeder", SKILLS.at(-1)!.parts as Part[], { notWith: ["One Hand Sword"] }), skill("Late Bleeder", SKILLS.at(-1)!.parts as Part[]), skill("Sealed", [attack("HasSeals")])];
  const matchWith = (one: TreeBuild, nodes: ReturnType<typeof node>[], locks: number[] = []) => matchTree({ ...data(...nodes.flatMap(({ stats }) => stats)), skills: Object.fromEntries(others.map((other) => [other.id, other])) }, nodes, one, new Set(locks));
  const ways = (one: TreeBuild, nodes = [node(1, BLEED)]) => matchWith(one, nodes).line(nodes[0]!.stats[0]!).groups.flatMap((group) => group.ways);

  it("comes after the tree and before a unique item, and a skill that can use the weapon set comes first", () => {
    const nodes = [node(1, BLEED), node(2, "bleeding [Attack] >enemy:Bleeding")];
    const found = ways(build("Slash", { candidates: ["Other Bleeder", "Late Bleeder", "Bolt", "Bleeder"] }), nodes);
    expect(found.map(({ kind, name, otherWeapons }) => [kind, name, otherWeapons ?? false])).toEqual([["tree", "Node 2", false], ["skill", "Late Bleeder", false], ["skill", "Bleeder", false], ["skill", "Other Bleeder", true], ["unique", "Viper's Pledge", false]]);
    expect(found[1]).toMatchObject({ skill: "Late Bleeder", text: "Add the skill Late Bleeder. It can cause Bleeding" });
    expect(found[3]!.text).toContain("It cannot use this weapon set");
  });

  it("puts a way that needs one more state after the ways that need nothing more, and before a unique item", () => {
    const nodes = [node(1, BLEED), node(2, "bleeding {LowLife} >enemy:Bleeding"), node(3, "bleeding [Attack] >enemy:Bleeding")];
    const found = ways(build("Slash", { candidates: ["Other Bleeder", "Bleeder"] }), nodes);
    expect(found.map(({ kind, name, also }) => [kind, name, also])).toEqual([["tree", "Node 3", undefined], ["skill", "Bleeder", undefined], ["skill", "Other Bleeder", undefined], ["tree", "Node 2", ["Low Life"]], ["unique", "Viper's Pledge", undefined]]);
  });

  it("does not show the raw end of a skill name in the text, and does not change the name", () => {
    const pet = skill("Companion: {0}", SKILLS.at(-1)!.parts as Part[]);
    const { groups } = matchTree({ ...data(BLEED), skills: { "Slash": SKILLS[0]!, "Companion: {0}": pet } }, [node(1, BLEED)], build("Slash", { candidates: [pet.id] })).line(BLEED);
    expect(groups[0]!.ways[0]).toMatchObject({ name: "Companion: {0}", text: "Add the skill Companion. It can cause Bleeding" });
  });

  it("keeps the order of the caller, and names the preference that the caller gives", () => {
    const names = (candidates: string[]) => ways(build("Slash", { candidates })).flatMap(({ kind, name }) => (kind === "skill" ? [name] : []));
    expect([names(["Late Bleeder", "Bleeder"]), names(["Bleeder", "Late Bleeder"]), names(["Bleeder"]), names([])]).toEqual([["Late Bleeder", "Bleeder"], ["Bleeder", "Late Bleeder"], ["Bleeder"], []]);
    expect(ways(build("Slash", { candidates: ["Bleeder", "Late Bleeder"], skillPreferences: { Bleeder: "Bleeding" } })).map(({ preference }) => preference)).toEqual(["Bleeding", undefined, undefined]);
  });

  it("is a way for a state only, and never for a fact of the skill or for a state of the skill itself", () => {
    const one = build("Slash", { candidates: others.map(({ id }) => id) });
    expect(matchWith(one, [node(1, "damage [Spell]")]).line("damage [Spell]")).toMatchObject({ answer: "does not work", groups: [] });
    expect(matchWith(one, [node(1, "damage [damage] {Seals}")]).line("damage [damage] {Seals}")).toMatchObject({ answer: "does not work", groups: [] });
  });

  it("is not a way when the build has the state already", () => {
    expect(matchWith(build("Bleeder", { candidates: ["Late Bleeder"] }), [node(1, BLEED)]).line(BLEED)).toMatchObject({ answer: "works sometimes", groups: [] });
  });
});

describe("the ways of two needs (decision 23)", () => {
  it("are in one group for each need", () => {
    const text = "damage [damage] {LowLife} {enemy:Bleeding}";
    const { answer: id, groups } = answer(text, build("Slash"));
    expect([id, ...groups.map(({ need, ways }) => [need, ways.map(({ name }) => name)])]).toEqual(["possible", ["Low Life", ["Coward's Legacy", "Redbeak"]], ["a Bleeding enemy", ["Viper's Pledge"]]]);
  });

  it("name the part of the line that needs them", () => {
    const { answer: id, groups } = answer("damage [damage]; life {LowLife}", build("Slash"));
    expect([id, groups.map(({ need, onlyFor }) => [need, onlyFor])]).toEqual(["works", [["Low Life", ["Life"]]]]);
  });

  it("stay with the way when one way of a state needs a second state", () => {
    const nodes = [node(1, "damage [damage] {Onslaught}"), node(2, "onslaught {LowLife} >Onslaught")];
    expect(matchOf(build("Slash"), nodes).line(nodes[0]!.stats[0]!).groups).toMatchObject([{ need: "Onslaught", ways: [{ kind: "tree", name: "Node 2", also: ["Low Life"] }] }]);
  });
});

describe("a locked node that takes something away (decision 22)", () => {
  const never = "accuracy; crit [can crit] harm no[can crit] no{CriticalStrike|CritRecently}";
  const nodes = [node(1, never), node(2, "crit [can crit]"), node(3, "damage [damage] {CritRecently}"), node(4, "damage [damage] {!CritRecently}"), node(5, "damage [damage]")];
  const lines = (locks: number[], one = build("Slash")) => { const match = matchOf(one, nodes, locks); return nodes.map(({ stats }) => match.line(stats[0]!)); };
  it("changes the other lines, and the reason names the node", () => {
    expect(lines([]).map(({ answer: id }) => id)).toEqual(["works", "works", "works sometimes", "works sometimes", "works"]);
    const [own, crit, recent, not, damage] = lines([1]);
    expect([own, crit, recent, not, damage].map((one) => one!.answer)).toEqual(["works", "does not work", "does not work", "works", "works"]);
    expect(crit!.reason).toBe("Slash can be a Critical Hit, but the locked node Node 1 takes this away.");
    expect(recent!.reason).toBe("This needs a recent Critical Hit, but the locked node Node 1 takes this away.");
    expect(own!.warning).toBeDefined();
  });

  it("does not blame the node for a fact that the skill never had", () => {
    expect(lines([1], build("Rot"))[1]!.reason).toBe("Rot does not hit, so it cannot be a Critical Hit.");
  });

  it("says not known where the game text does not say it", () => {
    const some = [node(1, "life unsure{LowLife}"), node(2, "damage [damage] {LowLife}")];
    expect(matchOf(build("Slash"), some, [1]).line(some[1]!.stats[0]!)).toMatchObject({ answer: "not known", reason: "This needs Low Life. The locked node Node 1 changes this. It is not known if this line still helps the build.", groups: [] });
  });

  it("also takes away a chance from a different source", () => {
    const some = [node(1, "damage no[causes:Poison]"), node(2, "poison [causes:Poison]"), node(3, "poison [Attack] >enemy:Poisoned")];
    const line = (locks: number[]) => matchOf(build("Slash"), some, locks).line("poison [causes:Poison]");
    expect(line([])).toMatchObject({ answer: "possible", groups: [{ need: "a chance to cause Poison" }] });
    expect(line([1])).toMatchObject({ answer: "does not work", reason: "Slash can get a chance to cause Poison, but the locked node Node 1 takes this away.", groups: [] });
  });

  it("can take a full topic away, also from an effect that has it as a second topic, and the other effects of the line stay", () => {
    const some = [node(1, "life; charms harm no(charms|mana)"), node(2, "charms"), node(3, "flasks @mana"), node(4, "flasks; flasks @mana"), node(5, "mana harm"), node(6, "flasks")];
    const answers = (locks: number[]) => { const match = matchOf(build("Slash"), some, locks); return some.map(({ stats }) => match.line(stats[0]!)); };
    expect(answers([]).map(({ answer: id }) => id)).toEqual(Array(6).fill("works"));
    const now = answers([1]);
    expect(now.map(({ answer: id }) => id)).toEqual(["works", "does not work", "does not work", "works", "does not work", "works"]);
    expect(now[0]).toEqual(answers([])[0]);
    expect(now[2]!.reason).toBe("It is about Mana, but the locked node Node 1 takes this away.");
    // Less Mana does not harm a build with no Mana.
    expect([answers([])[4]!.warning, now[4]!.warning]).toEqual(["This line makes the build worse.", undefined]);
  });

  it("says not known for a topic or a fact that the game text does not settle, but a skill without the fact still gives no", () => {
    const some = [node(1, "damage unsure(poison) unsure[causes:Bleeding]"), node(2, "poison [Attack]"), node(3, "rage [causes:Bleeding]"), node(4, "damage [causes:Bleeding|Melee]")];
    const answers = (skillId: string) => { const match = matchOf(build(skillId), some, [1]); return some.slice(1).map(({ stats }) => match.line(stats[0]!)); };
    expect(answers("Bleeder").map(({ answer: id }) => id)).toEqual(["not known", "not known", "works"]);
    expect(answers("Bleeder").slice(0, 2).map(({ reason }) => reason)).toEqual(["It is about Poison. The locked node Node 1 changes this. It is not known if this line still helps the build.", "Bleeder can cause Bleeding. The locked node Node 1 changes this. It is not known if this line still helps the build."]);
    expect(answers("Bolt").map(({ answer: id }) => id)).toEqual(["does not work", "does not work", "does not work"]);
    expect(answers("Bolt")[0]!.reason).toBe("Bolt is not an Attack.");
  });

  it("stops a node that gives a state when its topic is gone", () => {
    const some = [node(1, "life no(charges)"), node(2, "charges >FrenzyCharge"), node(3, "damage [damage] {FrenzyCharge}")];
    const ways = (locks: number[]) => matchOf(build("Slash"), some, locks).line(some[2]!.stats[0]!).groups.flatMap((group) => group.ways.map(({ name }) => name));
    expect([ways([]), ways([1])]).toEqual([expect.arrayContaining(["Node 2"]), expect.not.arrayContaining(["Node 2"])]);
  });

  it("refuses a subject that does not exist", () => {
    for (const text of ["life no(luck)", "life unsure(luck)", "life also(luck)", "life @luck"]) expect(() => parseEffects(text)).toThrow('"luck" is not a topic or a mark');
  });

  const answersOf = (some: ReturnType<typeof node>[], locks: number[], one = build("Slash")) => { const match = matchOf(one, some, locks); return some.map(({ stats }) => match.line(stats[0]!).answer); };
  const now = (one: TreeBuild, line: string, ...locked: string[]) => matchOf(one, [...locked.map((text, place) => node(place + 1, text)), node(99, line)], locked.map((_text, place) => place + 1)).line(line);
  const AVATAR = "conversion [damage] convert(All:Fire); conversion [damage] only(Fire) harm no(other-damage-gain)";

  it("lets a line that gains extra damage read the damage after the conversion and before the loss", () => {
    const gain = "extra-damage [deals:Physical] gain(Physical:Fire)";
    expect(now(build("Slash"), gain, AVATAR).answer).toBe("works");
    // The converted part counts too, and the line for a normal bonus reads the damage after the loss.
    expect(now(build("Slash"), "extra-damage [deals:Fire|deals:Cold] gain(Cold:Fire)", AVATAR).answer).toBe("works");
    expect(now(build("Slash"), "damage [deals:Physical]", AVATAR).answer).toBe("does not work");
    expect(now(build("Bolt"), gain, AVATAR).answer).toBe("does not work");
    expect(now(build("Slash"), "extra-damage @other-damage-gain [damage] gain(All:Cold)", AVATAR).answer).toBe("does not work");
    // Two locked conversions of 50% leave no Physical damage.
    expect(now(build("Slash"), gain, AVATAR, "conversion [deals:Physical] convert(Physical:Fire)").answer).toBe("does not work");
  });

  it("does not let extra damage of a locked node give more extra damage", () => {
    const cold = "extra-damage [damage] gain(All:Cold)";
    expect(now(build("Slash"), "damage [deals:Cold]", cold).answer).toBe("works");
    expect(now(build("Slash"), "extra-damage [deals:Cold] gain(Cold:Fire)", cold).answer).toBe("does not work");
  });

  it("can change the subject of a line, so a different locked node can take the new subject away", () => {
    const [threshold, will, noMana] = ["threshold @energy-shield-threshold", "threshold @mana instead(energy-shield-threshold>mana)", "life no(mana)"];
    expect(now(build("Slash"), threshold, will).answer).toBe("works");
    expect(now(build("Slash"), threshold, noMana).answer).toBe("works");
    expect(now(build("Slash"), threshold, will, noMana)).toMatchObject({ answer: "does not work", reason: "It is about a Stun or Ailment Threshold from your maximum Energy Shield. The locked node Node 1 makes it about Mana, but the locked node Node 2 takes this away." });
    // The old subject does not count any more.
    expect(now(build("Slash"), threshold, "life no(energy-shield-threshold)").answer).toBe("does not work");
    expect(now(build("Slash"), threshold, will, "life no(energy-shield-threshold)").answer).toBe("works");
    // A second locked node makes the new subject "not known".
    expect(now(build("Slash"), threshold, will, "life unsure(mana)")).toMatchObject({ answer: "not known", reason: "It is about a Stun or Ailment Threshold from your maximum Energy Shield. The locked node Node 1 makes it about Mana. The locked node Node 2 changes this. It is not known if this line still helps the build." });
    expect(() => parseEffects("threshold instead(mana)")).toThrow();
    expect(() => parseEffects("threshold instead(mana>water)")).toThrow();
  });

  it("gives the reason and the role of the new subject", () => {
    const reflexes = "armour instead(evasion>armour)";
    const about = "It is about Evasion. The locked node Node 1 makes it about Armour.";
    const tank = build("Slash", { mainDefence: "Armour", secondDefence: "Evasion", preferences: ["Evasion"] });
    expect(now(tank, "evasion")).toMatchObject({ reason: "You selected Evasion as a defence.", subjects: ["second defence", "preference"] });
    expect(now(tank, "evasion", reflexes)).toMatchObject({ answer: "works", reason: `${about} You selected Armour as a defence.`, subjects: ["main defence"] });
    // Mana is not a defence.
    expect(now(build("Slash", { mainDefence: "Evasion" }), "evasion", "life instead(evasion>mana)")).toMatchObject({ reason: "It is about Evasion. The locked node Node 1 makes it about Mana.", subjects: ["general"] });
  });

  it("moves the base value of a full conversion, and a percentage of the first value does nothing", () => {
    const [reflexes, noArmour] = ["armour; evasion harm full(evasion>armour)", "life no(armour)"];
    const tank = build("Slash", { mainDefence: "Armour" });
    const nothing = "The locked node Node 1 changes all Evasion to Armour. A percentage of Evasion then does nothing.";
    expect(now(tank, "evasion percent", reflexes)).toEqual({ text: "evasion percent", answer: "does not work", reason: nothing, subjects: [], groups: [] });
    expect(now(tank, "evasion percent harm", reflexes).warning).toBeUndefined();
    expect(now(tank, "evasion percent {KilledRecently}", reflexes)).toMatchObject({ answer: "does not work", reason: nothing });
    expect(now(tank, "evasion base", reflexes)).toMatchObject({ answer: "works", reason: "It is about Evasion. The locked node Node 1 makes it about Armour. You selected Armour as a defence.", subjects: ["main defence"] });
    // A line that does not change the amount, a percentage of the new value and a combined line stay.
    for (const text of ["evasion", "armour percent", "armour percent; evasion percent"]) expect([text, now(tank, text, reflexes).answer]).toEqual([text, "works"]);
    // A second node that takes the new value away also takes the base value away. The reason of a percentage does not change.
    expect(now(tank, "evasion base", reflexes, noArmour)).toMatchObject({ answer: "does not work", reason: "It is about Evasion. The locked node Node 1 makes it about Armour, but the locked node Node 2 takes this away." });
    expect(now(tank, "evasion percent", reflexes, noArmour).reason).toBe(nothing);
    // Without the lock, the two amounts give the same answer.
    expect([now(tank, "evasion percent").answer, now(tank, "evasion base").answer]).toEqual(["works", "works"]);
    expect(lockChangesAnswers(data("evasion harm full(evasion>armour)"), node(1, "evasion harm full(evasion>armour)"))).toBe(true);
    for (const wrong of ["evasion full(armour)", "evasion full(evasion>water)", "evasion part"]) expect(() => parseEffects(wrong)).toThrow();
  });

  it("can add a condition to the lines about a subject and to the parts of a skill with a fact", () => {
    const limit = "totems harm limit[Melee]{FiredAttackProjectile}(totems)";
    const shot = build("Slash", { otherSkills: ["Shot"] });
    expect([now(shot, "totems", limit), now(build("Slash"), "totems", limit)].map(({ answer: id }) => id)).toEqual(["works sometimes", "not known"]);
    expect([now(shot, "damage [Melee]", limit), now(build("Slash"), "damage [Melee]", limit)].map(({ answer: id }) => id)).toEqual(["works sometimes", "not known"]);
    // The best part or skill without the fact stays, and a missing fact still gives no.
    expect(now(shot, "damage [damage]", limit).answer).toBe("works");
    expect(now(build("Slash"), "damage [damage]", limit)).toMatchObject({ answer: "not known", reason: "Slash is a Melee skill. The locked node Node 1 changes this. It is not known if this line still helps the build." });
    expect(now(build("Slash"), "damage [Spell]", limit).answer).toBe("does not work");
    expect(now(build("Slash"), "armour", limit).answer).toBe("works");
    // The line of the locked node itself does not change.
    expect(now(build("Slash"), limit, limit).answer).toBe("works");
  });

  it("knows if a skill has only one duration", () => {
    expect(["Rot", "Two Parts", "Two Durations", "Slash"].map((id) => answer("duration [one duration]", build(id)).answer)).toEqual(["works", "works", "does not work", "does not work"]);
  });

  it("takes only the marked part of a topic away", () => {
    const some = [node(1, "life harm no(life-recovery) unsure(life-flasks)"), node(2, "life"), node(3, "life @life-recovery"), node(4, "life @life-leech"), node(5, "flasks @life-flasks")];
    expect(answersOf(some, [1])).toEqual(["works", "works", "does not work", "works", "not known"]);
    expect(matchOf(build("Slash"), some, [1]).line("life @life-recovery").reason).toBe("It is about Life recovery that is not Leech, but the locked node Node 1 takes this away.");
  });

  it("says not known for a removal when a different locked node gives the subject a second use", () => {
    const some = [node(1, "life harm no(mana)"), node(2, "rage also(mana-regeneration)"), node(3, "mana @mana-regeneration"), node(4, "mana"), node(5, "life harm no(mana-regeneration) also(mana-regeneration)")];
    expect([answersOf(some, [1]), answersOf(some, [1, 2])].map((all) => all.slice(2, 4))).toEqual([["does not work", "does not work"], ["not known", "does not work"]]);
    expect(matchOf(build("Slash"), some, [1, 2]).line("mana @mana-regeneration").reason).toBe("It is about Mana. The locked node Node 1 and the locked node Node 2 change this. It is not known if this line still helps the build.");
    // The second use of the same node does not stop its own removal.
    expect(answersOf(some, [5])[2]).toBe("does not work");
  });

  it("applies a removal only to the skills that have the needs of its effect", () => {
    const some = [node(1, "life [Attack] harm unsure(crit)"), node(2, "crit [can crit]")];
    expect([answersOf(some, [1])[1], answersOf(some, [1], build("Bolt"))[1], answersOf(some, [1], build("Slash", { otherSkills: ["Bolt"] }))[1]]).toEqual(["not known", "works", "works"]);
  });

  it("can make a full skill not known, but a missing fact still gives no", () => {
    const some = [node(1, "reservation [Projectile] harm unsure[each fact]"), node(2, "damage [damage]"), node(3, "damage [Attack]"), node(4, "life")];
    expect(answersOf(some, [1], build("Bolt")).slice(1)).toEqual(["not known", "does not work", "works"]);
    expect(answersOf(some, [1]).slice(1)).toEqual(["works", "works", "works"]);
    expect(matchOf(build("Bolt"), some, [1]).line("damage [damage]").reason).toBe("It is about Bolt. The locked node Node 1 changes this. It is not known if this line still helps the build.");
  });

  it("takes a damage type away only from the damage that needs it", () => {
    const some = [node(1, "damage-over-time [DamageOverTime] [!Fire] harm unsure[DamageOverTime]"), node(2, "damage [damage]"), node(3, "damage [DamageOverTime]")];
    expect([answersOf(some, [1], build("Rot")).slice(1), answersOf(some, [1], build("Bolt")).slice(1)]).toEqual([["not known", "not known"], ["works", "does not work"]]);
  });

  it("knows if the Shock of a skill comes only from Lightning damage", () => {
    const some = [node(1, "shock [Hit] [default:Shock] harm unsure(shock-chance)"), node(2, "shock [causes:Shock] @shock-chance"), node(3, "shock [causes:Shock]")];
    const chance = (stats: Record<string, number>) => { const one = { ...SKILLS[1]!, parts: [{ id: "spell", types: ["Spell", "Hit", "Lightning"], sets: [{ stats: { spell_minimum_base_lightning_damage: 1, ...stats } }] }] }; const match = matchTree({ ...data(...some.flatMap(({ stats: texts }) => texts)), skills: { Bolt: one } }, some, build("Bolt"), new Set([1])); return some.slice(1).map(({ stats: [text] }) => match.line(text!).answer); };
    expect(chance({})).toEqual(["not known", "works"]);
    // This skill also has Chaos damage that can cause Shock.
    expect(chance({ spell_minimum_base_chaos_damage: 1, chaos_damage_can_shock: 1 })).toEqual(["works", "works"]);
  });

  it("takes the unique items of one class away", () => {
    const some = [node(1, "equipment harm no[unique:Belt]"), node(2, "damage [damage] {LowLife}")];
    const names = (locks: number[]) => matchOf(build("Slash"), some, locks).line(some[1]!.stats[0]!).groups.flatMap(({ ways }) => ways.map(({ name }) => name));
    expect([names([]), names([1])]).toEqual([["Coward's Legacy", "Redbeak"], ["Redbeak"]]);
    const wand = matchOf(build("Slash", { set: { main: "Wand", offHand: null } }), some, [1]).line(some[1]!.stats[0]!);
    expect([wand.answer, wand.reason]).toEqual(["does not work", "This needs Low Life. The unique item Coward's Legacy can give it, but the locked node Node 1 takes this away."]);
  });

  it("gives at most works sometimes for the state of an enemy", () => {
    const some = [node(1, "bleeding [Attack] >enemy:Bleeding"), node(2, "damage [damage] {enemy:Bleeding}"), node(3, "onslaught >Onslaught"), node(4, "damage [damage] {Onslaught}")];
    expect(answersOf(some, [1, 3])).toEqual(["works", "works sometimes", "works", "works"]);
  });

  it("reads if the skill can use a weapon", () => {
    const some = [node(1, "damage [can use:Warstaff] {HandsEmpty}")];
    const one = (notWith: string[], main: string | null) => { const slash = { ...SKILLS[0]!, notWith }; return matchTree({ ...data(some[0]!.stats[0]!), skills: { Slash: slash } }, some, build("Slash", { set: { main, offHand: null } })).line(some[0]!.stats[0]!).answer; };
    expect([one([], null), one([], "Unarmed"), one(["Warstaff"], null), one(["Warstaff"], "Unarmed")]).toEqual(["possible", "works", "does not work", "does not work"]);
  });
});

describe("the review of part 1", () => {
  it("ends when a chance for an ailment needs the state that it gives", () => {
    const nodes = [node(1, "poison [causes:Poison] >enemy:Poisoned"), node(2, "poison [causes:Poison]")];
    for (const locks of [[], [1], [1, 2]]) expect(nodes.map(({ stats }) => matchOf(build("Slash"), nodes, locks).line(stats[0]!).answer)).toEqual(["does not work", "does not work"]);
  });

  it("asks for a main skill when only a skill can give the state, and keeps a way outside the skills", () => {
    expect(answer("evasion {HitRecently}", build(null))).toMatchObject({ answer: null, reason: "This needs a recent Hit. Select a main skill to get this answer.", groups: [] });
    expect(answer("life {LowLife}", build(null))).toMatchObject({ answer: "possible" });
  });

  it("keeps not known for a free node that perhaps gives the state", () => {
    const nodes = [node(1, "damage [damage] {Onslaught}"), node(2, "onslaught {UsingQuiver} >Onslaught")];
    expect(matchOf(build("Slash"), nodes).line(nodes[0]!.stats[0]!)).toMatchObject({ answer: "not known" });
    expect(matchOf(build("Slash"), nodes).line(nodes[0]!.stats[0]!).reason).toContain("It is not known if the node Node 2 can give it to this build.");
  });

  it("names the selected off-hand item when two weapons are not possible", () => {
    const { answer: id, reason } = answer("damage [damage] {DualWielding}", build("Slash", { set: { main: null, offHand: "Shield" } }));
    expect([id, reason]).toEqual(["does not work", "This needs two weapons. The off-hand is Shield, and the main hand is open."]);
  });

  // The weapon table does not say if a Quiver fits the other weapons, so the answer is "not known".
  it("does not say possible for a Quiver with a skill that cannot use a Bow", () => {
    const quiver = (notWith: string[]) => { const nodes = [node(1, "equipment {UsingQuiver}")]; const one = skill("Shot", [attack("Projectile")], { notWith }); return matchTree({ ...data("equipment {UsingQuiver}"), skills: { Shot: one } }, nodes, build("Shot", { set: { main: null, offHand: null } })).line("equipment {UsingQuiver}").answer; };
    expect([quiver([]), quiver(["Bow"])]).toEqual(["possible", "not known"]);
  });
});

it("refuses a skill that is not in the data", () => {
  expect(() => matchOf(build("No Skill"), [])).toThrow('no skill with the ID "No Skill"');
});
