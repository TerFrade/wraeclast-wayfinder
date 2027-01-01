// The words of the menu "Show" with small made-up skills and texts, and answers that a person worked out (decision 25).
import { describe, expect, it } from "vitest";
import { factNames, parseEffects, TOPICS } from "./effects.js";
import type { EffectsData, EffectSkill } from "./load-effects.js";
import { matchTree, type TreeBuild } from "./match.js";
import { effectNames, knownNames, treeWords } from "./words.js";

const skill = (name: string, types: string[], stats: Record<string, number> = {}): EffectSkill => ({ id: name, name, attributes: [], parts: [{ id: "part", types, sets: [{ stats, multiplier: true }] }], notWith: [], offHand: [], quality: null });
const TEXTS = [
  "damage [damage] [Attack]", "damage [damage] [Spell]", "area [Area]", "damage [damage] [!Area]", "energy-shield", "armour", "life {LowLife}", "crit [can crit]",
  "damage [damage] harm", "? The project did not read it.",
] as const;
const data: EffectsData = {
  version: "4.2b.1",
  sources: {},
  texts: Object.fromEntries(TEXTS.map((text) => [text, text.startsWith("? ") ? { source: "reviewed", effects: [], unknown: text.slice(2) } : { source: "reviewed", effects: parseEffects(text) }])),
  skills: { Slash: skill("Slash", ["Attack", "Hit", "Melee"]), Wave: skill("Wave", ["Spell", "Hit", "Area", "Fire"], { spell_minimum_base_fire_damage: 1 }) },
  supports: {},
  uniques: { "Coward's Legacy": "Belt" },
  points: { passive: 123, ascendancy: 8 },
};
const build: TreeBuild = { set: { main: "One Hand Sword", offHand: null }, mainSkill: "Slash", otherSkills: ["Wave"], mainDefence: "Energy Shield", secondDefence: null, preferences: ["Low Life"] };
const known = knownNames(data);
const wordsOf = (one: Partial<TreeBuild> = {}, tags: readonly string[] = []) => treeWords(data, known, { ...build, ...one }, tags);
/** The texts that each word shows. */
const shownBy = (one: Partial<TreeBuild> = {}, tags: readonly string[] = []): Record<string, string[]> => {
  const { line } = matchTree(data, [], { ...build, ...one });
  return Object.fromEntries(wordsOf(one, tags).words.map(({ name, answer }) => [name, TEXTS.filter((text) => answer(line(text)) !== null)]));
};

describe("the words of the menu", () => {
  it("has the choices in order, and starts with the main skill, the defences and the preferences", () => {
    const { words, without } = wordsOf({ secondDefence: "Armour" }, ["AoE", "Spell"]);
    expect(words.map(({ kind, name, start }) => [kind, name, start])).toEqual([
      ["main skill", "Slash", true], ["additional skill", "Wave", false], ["defence", "Energy Shield", true], ["defence", "Armour", true], ["preference", "Low Life", true],
      ["tag", "AoE", false], ["tag", "Spell", false], ["general", "Helps each build", false],
    ]);
    expect(without).toEqual({ preference: [], tag: [] });
    expect(new Set(words.map(({ id }) => id)).size).toBe(words.length);
  });

  it("has a name one time, and leaves out a word that the engine does not know", () => {
    const { words, without } = wordsOf({ preferences: ["energy shield", "AoE", "Sustained", "Fire Resistance"] }, ["aoe", "sustained", "Leap"]);
    expect(words.map(({ kind, name }) => `${kind}: ${name}`)).toEqual(["main skill: Slash", "additional skill: Wave", "defence: Energy Shield", "preference: AoE", "general: Helps each build"]);
    expect(without).toEqual({ preference: ["Sustained", "Fire Resistance"], tag: ["Leap"] });
  });

  it("has only the general word and the tags for a build without a choice", () => {
    const { words } = wordsOf({ mainSkill: null, otherSkills: [], mainDefence: null, preferences: [] });
    expect(words.map(({ id, start }) => [id, start])).toEqual([["general", false]]);
  });
});

describe("the nodes of a word", () => {
  it("shows the lines that help it, by the subjects of the engine and not by the text", () => {
    expect(shownBy({}, ["AoE", "Attack", "Spell", "Critical Hits"])).toEqual({
      Slash: ["damage [damage] [Attack]", "damage [damage] [!Area]", "crit [can crit]"],
      Wave: ["damage [damage] [Spell]", "area [Area]", "crit [can crit]"],
      "Energy Shield": ["energy-shield"],
      "Low Life": ["life {LowLife}"],
      // "[!Area]" is for a skill without AoE, so it is not a line for AoE.
      AoE: ["area [Area]"],
      Attack: ["damage [damage] [Attack]"],
      Spell: ["damage [damage] [Spell]"],
      "Critical Hits": ["crit [can crit]"],
      // A defence that nobody selected helps each build. A line that only harms and a line without a reading help no word.
      "Helps each build": ["armour", "life {LowLife}"],
    });
  });

  it("does not show a line that does not work for the build", () => {
    expect(shownBy({ otherSkills: [] }, ["Spell", "AoE"])).toMatchObject({ Spell: [], AoE: [] });
  });

  it("shows the same lines for a preference, a tag and the subject on the page", () => {
    const asTag = shownBy({ preferences: [] }, ["Spell"]).Spell;
    expect(shownBy({ preferences: ["spell"] }).spell).toEqual(asTag);
    const { line } = matchTree(data, [], { ...build, preferences: ["spell"] });
    expect(TEXTS.filter((text) => line(text).subjects.includes("preference"))).toEqual(asTag);
  });

  it("gives each skill its own answer for a line", () => {
    // Slash can get Poison from the second text. Venom causes it.
    const [text, source] = ["poison [causes:Poison]", "poison [Attack] >enemy:Poisoned"];
    const all: EffectsData = { ...data, texts: Object.fromEntries([text, source].map((one) => [one, { source: "reviewed", effects: parseEffects(one) }])), skills: { ...data.skills, Venom: skill("Venom", ["Attack", "Hit"], { "base_chance_to_poison_on_hit_%": 100 }) } };
    const of = (one: Partial<TreeBuild>) => {
      const now = { ...build, preferences: ["Poison"], ...one };
      const line = matchTree(all, [{ id: 1, name: "Node 1", stats: [source] }], now).line(text);
      return { line, answers: Object.fromEntries(treeWords(all, knownNames(all), now, []).words.map(({ name, answer }) => [name, answer(line)])) };
    };
    expect(of({ otherSkills: [] }).answers).toMatchObject({ Slash: "possible", Poison: "possible" });
    const both = of({ otherSkills: ["Venom", "Wave"] });
    expect(both.answers).toMatchObject({ Slash: "possible", Venom: "works", Poison: "works" });
    // The information of the node stays about the skill with the best answer.
    expect(both.line).toMatchObject({ answer: "works", subjects: ["additional skill", "preference"] });
    expect(both.line.reason).toContain("Venom");
    expect(both.line.reason).not.toContain("Slash");
    // The other way round, the main skill has the better answer.
    expect(of({ mainSkill: "Venom", otherSkills: ["Slash"] }).answers).toMatchObject({ Venom: "works", Slash: "possible" });
  });

  it("has the names of the preferences that are exactly a state, a fact or a smaller subject", () => {
    const names = (text: string): string[] => parseEffects(text).flatMap((effect) => effectNames(effect, effect.topic));
    for (const [text, name] of [
      ["damage {DualWielding}", "dual wielding"], ["block {UsingShield}", "shields"], ["damage {UsingDagger}", "daggers"], ["damage {enemy:Burning}", "burning"], ["damage {OnChilledGround}", "elemental ground surfaces"],
      ["damage [AppliesDecay]", "decay"], ["shock", "lightning ailments"], ["shock @shock-chance", "chance to shock"], ["curse @curse-duration", "curse duration"],
    ] as const) expect(names(text), text).toContain(name);
    expect(names("shock")).not.toContain("chance to shock");
    // The same preference is a subject in the information of the node.
    const text = "damage [damage] {DualWielding}";
    const { line } = matchTree({ ...data, texts: { [text]: { source: "reviewed", effects: parseEffects(text) } } }, [], { ...build, set: { main: "One Hand Sword", offHand: "One Hand Sword" }, preferences: ["Dual Wielding"] });
    expect(line(text)).toMatchObject({ answer: "works", subjects: ["main skill", "additional skill", "preference"] });
  });

  it("does not give a wide subject the name of a part of it", () => {
    const all = new Set(Object.keys(TOPICS).flatMap((topic) => effectNames({ states: [], needs: [] }, topic as keyof typeof TOPICS)));
    expect(all).toContain("resistances");
    expect(all).toContain("energy shield recharge");
    for (const name of ["fire resistance", "chaos resistance", "maximum resistances", "energy shield recharge rate", "magnitude of poison inflicted", "ignite magnitude", "attack damage", "totem life"]) expect(all).not.toContain(name);
  });

  it("knows the names of the facts", () => {
    expect([factNames("deals:Lightning"), factNames("causes:Shock"), factNames("requires:Strength"), factNames("Area"), factNames("Spell")]).toEqual([["Lightning"], ["Shock"], [], ["AoE", "Area of Effect"], ["Spell"]]);
  });
});
