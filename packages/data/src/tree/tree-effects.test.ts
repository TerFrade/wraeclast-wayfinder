// The readings of the passive tree, the table of states and the answers for real builds, with the pinned data (phase 4.2B).
import { describe, expect, it } from "vitest";
import { weaponClassTable } from "../intent/weapon-check.js";
import { CAUSED_BY } from "../mechanics/ailment-names.js";
import { ailmentFacts, DAMAGE_TYPES, skillInput, type SkillChange } from "../mechanics/ailments.js";
import { readSkillEntries } from "../mechanics/load.js";
import { loadSupports } from "../mechanics/load-supports.js";
import { passesTypes } from "../mechanics/supports.js";
import { loadToolData } from "../rank/load-tool-data.js";
import { loadSnapshotSet, readSnapshotJson, readSnapshotSetFile } from "../set.js";
import { compareNames } from "../name-order.js";
import { parseEffects, type TreeEffect } from "./effects.js";
import { readEffects } from "./effects-file.js";
import { currentUniques, readUnique } from "./load-effects.js";
import { lockChangesAnswers, matchTree, skillInputOf, type FoundWay, type LineAnswer, type TreeBuild } from "./match.js";
import { readLine, readTexts, textForm, treeTexts, type PobCache } from "./read-effects.js";
import { CHANGE_TEXTS, DETONATED_REVIEW, FACT_RULES, namesDetonator, newChangeTexts, REVIEWED_FACTS, textFacts, type DetonatedReview, type ReviewedFact, type SkillText } from "./reviewed-facts.js";
import { NO_WAYS, STATE_TYPES, STATE_WORDS, type NoWay } from "./no-ways.js";
import { LOSS_WORDS, REVIEWED_LOSSES, type LossDecision } from "./reviewed-losses.js";
import { REVIEWED_NODES } from "./reviewed-nodes.js";
import { ASCENDANCY_TEXTS, CORRECTED_TEXTS, MAIN_TEXTS, NO_CONDITION_TEXTS } from "./reviewed-texts.js";
import { CASTER_WEAPONS, MARTIAL_WEAPONS, STATES, type State } from "./states.js";
import { passiveTree } from "./tree.js";
import { effectNames } from "./words.js";
import { answersFor, loadReportData, readBuild, REPORT_BUILDS, report, skillsByName } from "./tree-effects-cli.js";

const set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
const tools = loadToolData({ allowUnverified: true });
const data = loadReportData({ allowUnverified: true });
const { tree, effects } = data;
const cache = readSnapshotJson(set, "pob-data-poe2", "pob-data/poe2/ModCache.json") as PobCache;
const texts = treeTexts(tree);
const waysOf = ({ groups }: LineAnswer): FoundWay[] => groups.flatMap(({ ways }) => ways);
const plain = (text: string): string => text.replace(/\[(?:[^\][|]*\|)?([^\][|]*)\]/g, "$1").replace(/\s+/g, " ");
interface StatTexts { stat_text?: Record<string, string>; stats?: ({ id?: string } | null)[] }
const raw = readSnapshotJson(set, "repoe-poe2", "data/skills.json") as Record<string, { active_skill?: { description?: string }; stat_sets?: { label?: unknown[] | null; static?: StatTexts; per_level?: Record<string, StatTexts> }[]; support_gem?: { allowed_types: string[] | null; excluded_types: string[] | null; added_types: string[] | null } } | undefined>;
/** The description and the texts of the stats of one granted skill, with their marks. */
const gameTexts = (id: string): string[] => [raw[id]?.active_skill?.description ?? "", ...(raw[id]?.stat_sets ?? []).flatMap((one) => [one.static, ...Object.values(one.per_level ?? {})]).flatMap((one) => Object.values(one?.stat_text ?? {}))]
  .map((text) => text.replace(/\s+/g, " ")).filter((text) => text !== "");

describe("the reader", () => {
  it("reads each text of the tree", () => {
    const read = readTexts(tree, cache);
    expect(read.size).toBe(texts.length);
    expect([...read].filter(([, { source }]) => source === "not read").map(([text]) => text)).toEqual([]);
    expect([...read].filter(([, { effects: found, unknown }]) => (found.length === 0) !== (unknown !== undefined)).map(([text]) => text)).toEqual([]);
  });

  it("has no reviewed entry for a text that the tree does not have", () => {
    const forms = new Set(texts.map(({ text }) => textForm(text)));
    const reviewed = [...MAIN_TEXTS, ...ASCENDANCY_TEXTS, ...CORRECTED_TEXTS].map(([form]) => form);
    expect([...reviewed, ...NO_CONDITION_TEXTS].filter((form) => !forms.has(form))).toEqual([]);
  });

  it("has a review of each keystone, with the exact text and the exact node", () => {
    const keystones = tree.nodes.filter(({ kind }) => kind === "keystone").map(({ id, name, stats }) => ({ id, name, text: stats.join("\n") }));
    expect(REVIEWED_NODES.map(({ id, name, text }) => ({ id, name, text })).sort((a, b) => a.id - b.id)).toEqual(keystones.sort((a, b) => a.id - b.id));
  });

  it("gives the effect of each form", () => {
    const effectsOf = (text: string) => readLine(text, cache).effects;
    const same: [string, string][] = [
      ["10% increased Spell Damage", "damage [Spell]"],
      ["10% increased Attack Damage", "damage [Attack]"],
      ["8% increased Attack Speed while Dual Wielding", "attack-speed [applies:increases to Attack Speed|Attack] {DualWielding}"],
      ["25% increased Damage if you've Killed Recently", "damage {KilledRecently}"],
      ["60% increased Attack Damage while on Low Life", "damage [Attack] {LowLife}"],
    ];
    for (const [text, expected] of same) {
      const [found, own] = [effectsOf(text)[0]!, parseEffects(expected)[0]!];
      expect([text, found.topic, found.states]).toEqual([text, own.topic, own.states]);
      for (const need of own.needs) expect(found.needs).toContainEqual(need);
    }
  });

  it("does not read a changed word, a new text, a rest of a text and a lost condition", () => {
    const [form] = MAIN_TEXTS.find(([one]) => one.startsWith("#% chance for Attacks to Maim on Hit against Bleeding"))!;
    const text = form.replaceAll("#", "10");
    expect(readLine(text, {}).source).toBe("reviewed");
    expect(readLine(text.replace("10", "25"), {}).source).toBe("reviewed");
    expect(readLine(text.replace("Maim", "Blind"), {})).toMatchObject({ source: "not read", effects: [] });
    const damage = [{ name: "Damage", type: "INC", value: 10, flags: 0, keywordFlags: 0 }];
    const read = (own: string, rest = "") => readLine(own, { [own]: [damage, rest] } as unknown as PobCache);
    expect(read("10% increased Damage").source).toBe("Path of Building");
    expect(read("10% increased Damage and a new rule", " and a new rule").unknown).toContain('the part "and a new rule"');
    expect(read("10% increased Damage while Dancing").unknown).toContain("gives no condition");
    expect(readLine("10% increased Damage", { "10% increased Damage": [[{ ...damage[0], name: "NewName" }], ""] } as unknown as PobCache).source).toBe("not read");
    const keystone = REVIEWED_NODES.find(({ name }) => name === "Avatar of Fire")!.text;
    expect(readLine(keystone, {}).source).toBe("reviewed");
    expect(readLine(keystone.replace("75%", "50%"), {}).source).toBe("not read");
  });

  it("refuses a fault in a short text", () => {
    for (const wrong of ["no-topic", "damage [Attack", "damage maybe", "conversion convert(Physical:Water)", "conversion convert(Physical:Fire)"]) expect(() => parseEffects(wrong, "no number")).toThrow();
  });
});

describe("the table of states", () => {
  const all = Object.entries(STATES).flatMap(([id, { ways }]) => ways.map((way) => ({ id, way })));
  it("has an entry for each state that a text or a way uses, and the opposite for a denied state", () => {
    const needs = Object.values(effects.texts).flatMap((reading) => reading.effects);
    const used = [...needs.flatMap(({ states, gives = [], limits = [] }) => [...states.flatMap(({ any }) => any), ...gives, ...limits.map(({ state }) => state)]), ...all.flatMap(({ way }) => (way.kind === "state" ? [way.id] : "and" in way && way.and !== undefined ? way.and.flatMap(({ any }) => any) : "states" in way ? way.states.flatMap(({ any }) => any) : []))];
    expect([...new Set(used)].filter((id) => STATES[id] === undefined)).toEqual([]);
    const denied = needs.flatMap(({ states }) => states.flatMap(({ any, not }) => (not ? any : [])));
    expect([...new Set(denied)].filter((id) => STATES[id]!.opposite === undefined)).toEqual([]);
    // No skill, support or current item in the data gives these three.
    const givenByTree = new Set(needs.flatMap(({ gives = [] }) => gives));
    expect(Object.entries(STATES).flatMap(([id, { ways }]) => (ways.length === 0 && !givenByTree.has(id) ? [id] : []))).toEqual(["enemy:Sapped", "enemy:Brittle", "enemy:Scorched"]);
  });

  it("quotes the game text of each support, unique item and skill", () => {
    const supports = loadSupports(set);
    const uniques = currentUniques(set);
    const quoted = ({ way }: (typeof all)[number]): boolean => {
      if (!("text" in way) || !("name" in way)) return true;
      // The text can also be that of a skill that the support Triggers.
      const granted = (all: readonly { displayName: string; grantedSkills: readonly { id: string }[] }[]): boolean => all.some((one) => one.displayName === way.name && one.grantedSkills.some(({ id }) => gameTexts(id).some((text) => plain(text).includes(way.text))));
      if (way.kind === "support") return supports.some((one) => one.name === way.name && one.texts.some((text) => plain(text).includes(way.text))) || granted(tools.objects.supports);
      if (way.kind === "unique") return uniques.some((one) => one.name === way.name && one.lines.some((line) => line.includes(way.text)));
      if (way.kind === "named skill") return granted(tools.objects.skills);
      return true;
    };
    expect(all.filter((one) => !quoted(one)).map(({ id, way }) => [id, way])).toEqual([]);
  });

  it("knows only unique items that a player can get, and reads the current version of an item", () => {
    const names = new Set(currentUniques(set).map(({ name }) => name));
    expect([names.has("Coward's Legacy"), names.has("The Deepest Tower")]).toEqual([true, false]);
    expect(readUnique("Old Ring\nIron Ring\nSource: No longer obtainable\n+1 to Level")).toBeNull();
    expect(readUnique("My Ring\nIron Ring\nVersion: Pre 1.0\nVersion: Current\n{version:1}+1 to Old\n{version:2}+2 to New\n+3 to Both")).toEqual({ name: "My Ring", base: "Iron Ring", lines: ["+2 to New", "+3 to Both"] });
  });

  it("has the same weapon groups as the weapon table", () => {
    const { byId } = weaponClassTable(tools.objects);
    const ids = (group: string) => [...byId].flatMap(([id, one]) => (one === group ? [id] : [])).sort();
    expect([[...MARTIAL_WEAPONS].sort(), [...CASTER_WEAPONS].sort()]).toEqual([ids("martial"), ids("caster")]);
  });
});

describe("the ways that skills give (part U)", () => {
  const build = (mainSkill: string, otherSkills: string[] = []): TreeBuild => ({ set: { main: null, offHand: null }, mainSkill, otherSkills, mainDefence: null, secondDefence: null, preferences: [] });
  const skills = Object.values(effects.skills).map((skill) => ({ ...skill, own: matchTree(effects, [], build(skill.id)), all: skill.parts.flatMap(({ id }) => gameTexts(id)).map(plain) }));
  const idOf = (name: string): string => skills.find((one) => one.name === name)!.id;
  /** Is the skill a way with its name, also of a state that this state includes? */
  const isNamed = (states: Readonly<Record<string, State>>, id: string, name: string, seen: readonly string[] = []): boolean =>
    !seen.includes(id) && states[id]!.ways.some((way) => (way.kind === "named skill" ? way.name === name : way.kind === "state" && isNamed(states, way.id, name, [...seen, id])));
  // The answer has the ways that need only the facts of a skill. A named way that "states" does not have is not one of them.
  const byFacts = new Map(skills.map(({ name, own }) => [name, new Set(Object.keys(STATE_WORDS).filter((id) => !isNamed(STATES, id, name) && ["works", "works sometimes"].includes(own.state(id).answer ?? "")))]));
  const names = Object.entries(STATE_WORDS).flatMap(([id, words]) => skills.filter(({ all, parts }) => all.some((text) => words.test(text)) || parts.some(({ types }) => STATE_TYPES[id]?.some((type) => types.includes(type)))).map(({ name }) => ({ id, name })));
  const open = (states: Readonly<Record<string, State>>, decisions: readonly NoWay[]): string[] => [...new Set(names
    .filter(({ id, name }) => !isNamed(states, id, name) && !byFacts.get(name)!.has(id) && !decisions.some((one) => one.state === id && one.skills.includes(name)))
    .map(({ id, name }) => `${id}: ${name}`))];

  it("U3: each skill that names a state is a way for it or has a decision", () => {
    expect(open(STATES, NO_WAYS)).toEqual([]);
    // The test can fail: without the way of Eclipse, and without a decision.
    const { Ambushing } = STATES;
    const without = { ...STATES, Ambushing: { ...Ambushing!, ways: Ambushing!.ways.filter((way) => way.kind !== "named skill" || way.name !== "Eclipse") } };
    expect(open(without, NO_WAYS)).toEqual(["Ambushing: Eclipse"]);
    expect(open(STATES, NO_WAYS.filter(({ state }) => state !== "enemy:NecroticPoison"))).toEqual(["enemy:NecroticPoison: Cobra Lash"]);
  });

  it("U3: has no decision for a skill that is a way, or that does not name the state", () => {
    const pairs = NO_WAYS.flatMap(({ state, skills: all }) => all.map((name) => `${state}: ${name}`));
    expect(pairs.filter((pair, place) => pairs.indexOf(pair) !== place)).toEqual([]);
    const needed = new Set(open(STATES, []));
    expect(pairs.filter((pair) => !needed.has(pair))).toEqual([]);
  });

  it("U3: has the words of each state with a named skill, a type of skill or a support as a way", () => {
    // The ailment rules, the types and reviewed-facts.ts decide these. A state of the list below has the words of a different state, or only the types and the facts name its skills.
    const decided = /^enemy:(?:Bleeding|Poisoned|Ignited|Chilled|Frozen|Shocked|Stunned|HeavyStunned)$/;
    const without = Object.entries(STATES).flatMap(([id, { ways }]) => (STATE_WORDS[id] === undefined && !decided.test(id) && ways.some(({ kind }) => kind === "named skill") ? [id] : []));
    expect(without).toEqual(["WarcriedRecently", "ShapeshiftToAnimal", "ShapeshiftToHuman", "InvocationSkill", "SpellTriggered", "CrossbowHeat", "AffectedByHeraldofAsh", "AffectedByHeraldofBlood", "AffectedByHeraldofIce", "AffectedByHeraldofPlague", "AffectedByHeraldofThunder", "InfusionConsumedRecently", "VerisiumInfusion", "MinionsDiedRecently", "HaveAlly"]);
  });

  it("gives each named skill its state, or says what else the build needs", () => {
    const wrong = Object.entries(STATES).flatMap(([id, { ways }]) => ways.flatMap((way) => {
      if (way.kind !== "named skill" || way.and !== undefined) return [];
      return skills.filter(({ name }) => name === way.name).flatMap(({ name, own }) => { const { answer, reason } = own.state(id); return answer === "works" || (answer === "works sometimes" && reason !== "") ? [] : [`${id}: ${name}: ${answer}`]; });
    }));
    expect(wrong).toEqual([]);
    // With one more need, the answer names it.
    const more = (id: string, name: string, others: string[] = []) => { const { answer, ways } = matchTree(effects, tree.nodes, build(idOf(name), others.map(idOf))).state(id); return [answer, ways.length > 0]; };
    expect(more("enemy:Dazed", "Raise Shield")).toEqual(["possible", true]);
    expect(matchTree(effects, [], { ...build(idOf("Raise Shield")), set: { main: "One Hand Mace", offHand: "TowerShield" } }).state("enemy:Dazed").answer).toBe("works sometimes");
    expect(more("ConsumedBleeding", "Blood Hunt")).toEqual(["possible", true]);
    expect(more("Empowered", "Flame Breath", ["Killing Palm"])).toEqual(["works sometimes", false]);
  });

  const all = Object.keys(effects.skills);
  /** The build of this skill, and all other skills as candidates. */
  const alone = (name: string, others: string[] = []) => matchTree(effects, tree.nodes, { ...build(idOf(name), others.map(idOf)), candidates: all });
  const [NEED, OTHER] = ["possible", " from a different skill"];

  it("AA1: a skill of the build that needs one more thing is the first way, with its name and the second need", () => {
    const expected: [string, string, string][] = [
      ["Flame Breath", "Empowered", "Power Charges"], ["Righteous Descent", "Empowered", "a Fragment of Divinity"], ["Sanguine Revelry", "HaveRage", "a Bleeding enemy"], ["Arcane Parry", "LeechingMana", "Parry"], ["Scavenged Plating", "HaveThorns", "an enemy with Fully Broken Armour"], ["Blood Hunt", "ConsumedBleeding", "a Bleeding enemy"],
      ["Pestilent Volley", "enemy:NecroticPoison", "a Poisoned enemy"], ["Raise Shield", "enemy:Dazed", "a Tower Shield"], ["Herald of Plague", "enemy:Hindered", "a Poisoned enemy"], ["Blade Plunge", "BloodGround", "Blood Stance"], ["Concussive Trap", "OnIgnitedGround", "an Ignited enemy"],
    ];
    for (const [name, id, need] of expected) {
      const { answer, ways } = alone(name).state(id);
      expect([answer, ways[0]!.name, ways[0]!.inBuild, ways[0]!.also], name).toEqual([NEED, name, true, [need]]);
      // It is one way, and the others are not skills of the build.
      expect(ways.filter(({ inBuild, name: other }) => inBuild || other === name), name).toHaveLength(1);
      // The ways of the second need come after it and say what they give.
      expect(ways.some(({ text }) => text.startsWith(`For ${need}: `)), name).toBe(true);
    }
    // The line of the review.
    const [group] = alone("Flame Breath").line("Empowered Attacks deal 8% increased Damage").groups;
    expect(group!.ways[0]!.text).toBe('Flame Breath of the build: "Consumes a Power Charge if possible to Empower the Skill"');
    // The rule is general: each named way of the table with a second need, and also a way of a type.
    const wrong = Object.entries(STATES).flatMap(([id, { ways }]) => ways.flatMap((way) => (way.kind !== "named skill" || way.and === undefined ? [] : skills.filter(({ name }) => name === way.name).flatMap(({ name }) => {
      const found = alone(name).state(id);
      return found.answer === "works sometimes" || (found.answer === NEED && found.ways[0]!.inBuild && found.ways[0]!.name === name && found.ways[0]!.also!.length > 0) ? [] : [`${id}: ${name}`];
    }))));
    expect(wrong).toEqual([]);
    expect(alone("Fireball").state("InfusionConsumedRecently").ways[0]).toMatchObject({ inBuild: true, name: "Fireball", also: ["a Fire Infusion"] });
    // With the second need, the skill gives the state, and there is no way in the answer.
    expect(alone("Fireball", ["Living Bomb"]).state("InfusionConsumedRecently")).toMatchObject({ answer: "works sometimes", ways: [] });
    expect(alone("Fireball", ["Frost Bomb"]).state("InfusionConsumedRecently").answer).toBe(NEED);
  });

  it("AA1: more ways also have the skill of the build that needs one more thing", () => {
    const more = alone("Flame Breath", ["Infernal Cry"]).moreWays.state("Empowered");
    expect(more[0]).toMatchObject({ inBuild: true, name: "Flame Breath", also: ["Power Charges"] });
    const stealth = matchTree(effects, tree.nodes, { ...build(idOf("Curtain Call"), ["Bloodstalker"].map(idOf)), candidates: all }).moreWays.state("InStealth");
    expect(stealth[0]).toMatchObject({ inBuild: true, name: "Curtain Call", also: ["a Marked enemy"] });
    // The ways of the second need are not in this list.
    expect(stealth.every(({ text }) => !text.startsWith("For "))).toBe(true);
  });

  it("AA2: Savage Fury gives an animal form", () => {
    for (const id of ["Shapeshifted", "ShapeshiftToAnimal", "ShapeshiftToHuman"]) {
      expect(alone("Savage Fury").state(id).ways[0], id).toMatchObject({ inBuild: true, name: "Savage Fury", also: ["a recent Attack"] });
      expect(alone("Savage Fury", ["Ice Strike"]).state(id).answer, id).toBe("works sometimes");
      expect(alone("Ice Strike").state(id).ways.some(({ name }) => name === "Savage Fury"), id).toBe(true);
    }
    expect([STATE_WORDS["Shapeshifted"]!.test("forcing you into animal form"), STATE_WORDS["Shapeshifted"]!.test("if you leave Bear form"), STATE_WORDS["Shapeshifted"]!.test("transforms into Necrotic Poison")]).toEqual([true, true, false]);
  });

  it("AA3, AA4 and AA6: a way names the second thing that its text needs, and works with it", () => {
    // Skill, state, the need, and a skill of the build that gives it.
    const expected: [string, string, string, string][] = [
      ["Acidic Concoction", "enemy:NecroticPoison", "a Poisoned enemy", "Poisonburst Arrow"], ["Plague Bearer", "enemy:NecroticPoison", `a Poisoned enemy${OTHER}`, "Poisonburst Arrow"], ["Candlemaker's Incinerate", "enemy:HasExposure", "a Fire Infusion", "Living Bomb"], ["Arohongui's Bloodmoon", "OnChilledGround", "a Cold Infusion", "Frost Bomb"],
      ["Curtain Call", "enemy:Blinded", "a Marked enemy", "Sniper's Mark"], ["Curtain Call", "InStealth", "a Marked enemy", "Sniper's Mark"], ["Dart Traps", "enemy:Maimed", "a triggered Hazard", "Shrapnel Trap"], ["Blood of the Arena", "LeechingLife", "a Hit with Physical damage", "Boneshatter"],
      ["Elemental Storm", "enemy:Hindered", `a Hit with Elemental damage${OTHER}`, "Arc"], ["Siphoning Strike", "PowerCharge", "a Shocked enemy", "Arc"], ["Cast on Shock", "SpellTriggered", "a Shocked enemy", "Arc"], ["Ice Nova", "OnChilledGround", "a Cold Infusion", "Frost Bomb"],
    ];
    for (const [name, id, need, giver] of expected) {
      expect(alone(name).state(id).ways[0], `${name}: ${id}`).toMatchObject({ inBuild: true, name, also: [need] });
      expect(alone(name, [giver]).state(id).answer, `${name} with ${giver}`).toBe("works sometimes");
      // As a way outside the build, it names the same need.
      expect(matchTree(effects, [], { ...build(idOf("Raise Zombie")), candidates: [idOf(name)] }).state(id).ways.filter(({ kind }) => kind === "skill").every(({ also }) => also !== undefined), name).toBe(true);
    }
    // Rain of Blades needs two things.
    expect(alone("Rain of Blades").state("enemy:Pinned").ways[0]!.also).toEqual(["Runic Ward", "a recent Projectile Attack Hit"]);
    // A need without a state is in the sentence.
    expect(alone("Shattering Spite").state("LeechingLife").reason).toContain("It needs at least 10 Bloodstone Lances on the enemy");
    expect(alone("Fireball").state("OnChilledGround").ways.find(({ name }) => name === "The Stars Answer")!.text).toMatch(/It needs at least 10,000 Mana$/);
    // Puppet Master needs a Minion.
    const puppet = (name: string) => alone(name).state("PuppetMaster").ways.filter(({ kind }) => kind === "support");
    expect(puppet("Fireball").every(({ also }) => also?.includes("a Minion"))).toBe(true);
    expect(puppet("Skeletal Reaver").every(({ also }) => also === undefined)).toBe(true);
    // Life Leech from a unique item with a second damage type: an Attack with this type and without Physical damage.
    const leech = Object.fromEntries(Object.values(STATES).flatMap(({ ways }) => ways.flatMap((way) => (way.kind === "unique" && way.text.startsWith("Leech") ? [[way.name, way.needs.flatMap(({ any }) => any).filter((fact) => fact.startsWith("deals:"))]] : []))));
    expect(leech).toMatchObject({ "Agnar": ["deals:Physical", "deals:Cold"], "Spire of Ire": ["deals:Physical", "deals:Chaos"], "Corona of the Red Sun": ["deals:Physical", "deals:Fire"], "The Thaumic Draw": ["deals:Physical", "deals:Lightning"], "Carnage Heart": ["deals:Physical"] });
  });

  it("AA5: a line about Darkness has a sentence that is true for Stealth and for Eclipse", () => {
    const lines = Object.keys(effects.texts).filter((text) => /^\+\d+ to Maximum Darkness$|^Regenerate \d+ Darkness per second$|^Skills that consume Darkness count/.test(text));
    expect(lines.length).toBeGreaterThanOrEqual(5);
    for (const giver of ["Bloodstalker", "Eclipse"]) for (const text of lines) {
      const { answer, reason } = alone("Whirling Slash", [giver]).line(text);
      expect(answer).toBe("works sometimes");
      expect(reason).toContain("an attack from Stealth spends all of it, and Eclipse drains it and ends when you have none");
      expect(reason).not.toMatch(/only for the attack|for each Attack/);
    }
  });

  /** The ways by skill that a build can have for Empowered Attacks with its one main skill. "other": a skill of the build. */
  const empowered = (main: string, others: string[] = []) => alone(main, others).line("Empowered Attacks deal 8% increased Damage");

  it("BB1: a skill that Empowers is a way only for the Attacks that its text names", () => {
    const skillWays = (main: string): string[] => waysOf(empowered(main)).filter(({ kind, text }) => kind === "skill" && !text.startsWith("For ")).map(({ name }) => name!).sort();
    const every = ["Arctic Howl", "Ferocious Roar", "Whispers of the Damned"];
    const melee = [...every, "Infernal Cry", "Intimidate", "Temper Weapon", "Viper Strike"];
    const ways = (...names: string[]): string[] => [...names].sort();
    expect(skillWays("Lightning Arrow")).toEqual(ways(...every, "Barrage", "Ice-Tipped Arrows", "Primal Bounty"));
    expect(skillWays("Rain of Arrows")).toEqual(ways(...every, "Primal Bounty"));
    expect(skillWays("Ice Strike")).toEqual(ways(...melee, "Ancestral Cry", "Echoing Strikes", "Mantra of Destruction"));
    expect(skillWays("Earthquake")).toEqual(ways(...melee, "Ancestral Cry", "Seismic Cry"));
    expect(skillWays("Galvanic Rounds")).toEqual(ways(...every, "Primal Bounty", "Emergency Reload"));
    // A Spell has no Empowered Attack, and the skills that Empower only Spells are not a way for an Attack.
    expect(empowered("Spark", ["Unleash"]).answer).toBe("does not work");
    for (const name of ["Unleash", "Align Fate", "Triskelion Cascade", "His Dark Horizon", "Mana Battery", "Mana Tempest", "Lunar Blessing", "Rain of Blades", "Slicing Winds"]) expect(empowered("Ice Strike", [name]).answer, name).toBe(NEED);
    // Each limit, with a skill that it takes and a skill that it does not take. null: a skill of this build is itself an Attack that it takes.
    const limits: [string, string, string | null, string[]][] = [
      ["Infernal Cry", "Ice Strike", "Lightning Arrow", []], ["Intimidate", "Earthquake", "Galvanic Rounds", []], ["Temper Weapon", "Earthquake", "Lightning Arrow", []], ["Ferocious Roar", "Lightning Arrow", "Resonating Shield", []], ["Whispers of the Damned", "Galvanic Rounds", "Resonating Shield", []], ["Barrage", "Lightning Arrow", "Rain of Arrows", []], ["Ice-Tipped Arrows", "Lightning Arrow", "Perfect Squall", []],
      ["Primal Bounty", "Rain of Arrows", "Earthquake", []], ["Emergency Reload", "Galvanic Rounds", "Lightning Arrow", []], ["Viper Strike", "Ice Strike", null, ["Bloodstalker"]], ["Seismic Cry", "Earthquake", "Ice Strike", []], ["Echoing Strikes", "Ice Strike", null, ["Killing Palm", "Rending Dash"]], ["Mantra of Destruction", "Ice Strike", "Lightning Arrow", []],
    ];
    for (const [name, yes, no, others] of limits) {
      expect(empowered(yes, [name, ...others]).answer, `${name}: ${yes}`).toBe("works sometimes");
      if (no !== null) expect(empowered(no, [name, ...others]).answer, `${name}: ${no}`).toBe(NEED);
    }
    // Ancestral Cry comes from the Ancestral Boost: "Strikes and Slams you use".
    for (const [main, answer] of [["Ice Strike", "works sometimes"], ["Earthquake", "works sometimes"], ["Lightning Arrow", NEED], ["Siphoning Strike", NEED]] as const) expect(empowered(main, ["Ancestral Cry", "Living Bomb"]).answer, main).toBe(answer);
    // "This skill cannot be Ancestrally Boosted", and "Slam Skill you use yourself".
    const boosted = "Ancestrally Boosted Attacks deal 8% increased Damage";
    for (const [main, answer] of [["Ice Strike", "works sometimes"], ["Siphoning Strike", NEED]] as const) expect(alone(main, ["Ancestral Cry", "Living Bomb"]).line(boosted).answer, main).toBe(answer);
    for (const [main, answer] of [["Earthquake", "works"], ["Lightning Arrow", "does not work"]] as const) expect(alone(main, ["Ancestral Cry"]).line("Every second Slam Skill you use yourself is Ancestrally Boosted").answer, main).toBe(answer);
    expect(alone("Siphoning Strike").line("The next Attack you use within 4 seconds after Heavy Stunning a Rare or Unique Enemy is Ancestrally Boosted").answer).toBe("does not work");
    // The second needs.
    const needs: [string, string, string][] = [["Viper Strike", "Ice Strike", "an attack from Stealth"], ["Echoing Strikes", "Shattering Palm", "Frenzy Charges"], ["Arctic Howl", "Boneshatter", `a Frozen enemy${OTHER}`], ["Fortifying Cry", "Fortifying Cry", `a Shield Attack${OTHER}`]];
    for (const [name, main, need] of needs) expect(waysOf(empowered(main, name === main ? [] : [name]))[0], name).toMatchObject({ inBuild: true, name, also: [need] });
    // Arctic Howl cannot cause Freeze Buildup.
    expect(empowered("Boneshatter", ["Arctic Howl", "Ice Strike"]).answer).toBe("works sometimes");
    expect(empowered("Fortifying Cry", ["Shield Charge"])).toMatchObject({ answer: "works sometimes", reason: expect.stringContaining("It counts for the Shield Wave of Fortifying Cry.") as string });
    // In the build of a different skill, only the Shield Wave is Empowered.
    expect(empowered("Shield Charge", ["Fortifying Cry"]).reason).toContain("It counts for the Shield Wave of Fortifying Cry.");
    expect([textFacts({ active_skill: { description: "Cannot be [Empowered|Empowered] by [Warcry|Warcries]" } }), textFacts({ active_skill: { description: "[Empowered|Empowering] by [Warcry|Warcries]" } })]).toEqual([{ "cannot be Empowered by Warcries": true }, {}]);
  });

  it("BB1: a skill with a type that Empowers needs a way or a decision", () => {
    const withoutWay = (name: string) => ({ ...STATES, Empowered: { ...STATES["Empowered"]!, ways: STATES["Empowered"]!.ways.filter((way) => way.kind !== "named skill" || way.name !== name) } });
    expect(open(withoutWay("Emergency Reload"), NO_WAYS)).toEqual(["Empowered: Emergency Reload"]);
    // These two have only the type, and no word.
    expect(open(STATES, NO_WAYS.filter(({ skills: all }) => !all.includes("Slicing Winds") || all.length > 2))).toEqual(["Empowered: Rain of Blades", "Empowered: Slicing Winds"]);
    expect(open(STATES, NO_WAYS.filter(({ state, skills: all }) => state !== "Empowered" || !all.includes("Lunar Blessing")))).toEqual(["Empowered: Lunar Blessing"]);
  });

  it("BB1: the skills of the table come in the order of the caller, also in more ways", () => {
    const candidates = ["Whispers of the Damned", "Barrage", "Ferocious Roar", "Infernal Cry"].map(idOf);
    const names = (ids: string[], others: string[] = []) => { const one = matchTree(effects, [], { ...build(idOf("Lightning Arrow"), others.map(idOf)), candidates: ids }); const [text] = ["Empowered Attacks deal 8% increased Damage"]; return (others.length === 0 ? one.line(text!).groups : one.moreWays.line(text!)).flatMap(({ ways }) => ways).filter(({ kind }) => kind === "skill").map(({ name }) => name); };
    expect(names(candidates)).toEqual(["Whispers of the Damned", "Barrage", "Ferocious Roar"]);
    expect(names([...candidates].reverse())).toEqual(["Ferocious Roar", "Barrage", "Whispers of the Damned"]);
    expect(names(candidates, ["Primal Bounty"])).toEqual(["Whispers of the Damned", "Barrage", "Ferocious Roar"]);
  });

  it("BB2, BB3 and BB5: Ancestral Cry needs Ignites, Walking Calamity is no way to Rage, and Boneshatter needs a different skill", () => {
    expect(alone("Ancestral Cry").state("WarcriedRecently").ways[0]).toMatchObject({ inBuild: true, name: "Ancestral Cry", also: [`an Ignited enemy${OTHER}`] });
    expect(alone("Ancestral Cry", ["Living Bomb"]).state("WarcriedRecently").answer).toBe("works sometimes");
    expect(alone("Infernal Cry").state("WarcriedRecently").answer).toBe("works sometimes");
    const rage = alone("Walking Calamity").state("HaveRage");
    expect([rage.answer, rage.ways.some(({ name }) => name === "Walking Calamity")]).toEqual([NEED, false]);
    expect(alone("Boneshatter").state("EnduranceCharge").ways[0]).toMatchObject({ inBuild: true, name: "Boneshatter", also: [`an enemy that is Primed for Stun${OTHER}`] });
    expect(alone("Boneshatter", ["Earthquake"]).state("EnduranceCharge").answer).toBe("works sometimes");
  });

  it("BB6: more ways do not have a second record with the name of a skill of the build", () => {
    const heralds = skills.filter(({ name }) => name === "Herald of Ice").map(({ id }) => id);
    expect(heralds).toHaveLength(2);
    for (const id of heralds) {
      const more = matchTree(effects, tree.nodes, { ...build(id), candidates: all }).moreWays.state("AffectedByHerald");
      expect([more.some(({ name }) => name === "Herald of Ash"), more.some(({ name }) => name === "Herald of Ice")]).toEqual([true, false]);
    }
  });

  it("AA7: a kept result does not depend on the order of the questions", () => {
    // States that need each other: a search must not keep a result that is lower only because a state was open.
    const ids = Object.keys(STATES);
    for (const [name, others] of [["Flame Breath", []], ["Whirling Slash", ["Eclipse"]], ["Fireball", ["Incinerate", "Frost Bomb"]], ["Vivid Stampede", []]] as [string, string[]][]) {
      const read = (order: string[]) => { const one = alone(name, others); const found = new Map(order.map((id) => [id, one.state(id)])); return ids.map((id) => found.get(id)); };
      const first = read(ids);
      expect(read([...ids].reverse()), name).toEqual(first);
      // Each eighth state again, as the first question.
      ids.forEach((id, place) => { if (place % 8 === 0) expect(alone(name, others).state(id), `${name}: ${id}`).toEqual(first[place]); });
    }
  });

  it("V: the sentence about Ambushing Skills fits the way that the build has (check 23)", () => {
    const [text] = Object.keys(effects.texts).filter((one) => /^\d+% increased Damage with Ambushing Skills$/.test(one));
    const reason = (...others: string[]) => { const line = matchTree(effects, tree.nodes, build(idOf("Whirling Slash"), others.map(idOf))).line(text!); expect(line.answer).toBe("works sometimes"); return line.reason; };
    expect(reason("Bloodstalker")).toMatch(/It counts only for the attack that takes you out of Stealth\. Bloodstalker gives Stealth\.$/);
    for (const both of [["Eclipse"], ["Bloodstalker", "Eclipse"]]) {
      expect(reason(...both)).toMatch(/It counts for each Attack while Eclipse lasts\. The build has the skill Eclipse\. Its Glory comes from the Darkness that you gain\.$/);
      expect(reason(...both)).not.toContain("only for the attack");
    }
  });

  it("V: more ways are the other ways of the same table, in the same order, and they change no answer (check 25)", () => {
    const all = Object.keys(effects.skills);
    const matchWith = (others: string[], candidates = all) => matchTree(effects, tree.nodes, { ...build(idOf("Whirling Slash"), others.map(idOf)), candidates });
    const names = (ways: readonly FoundWay[]) => ways.map(({ kind, name }) => `${kind} ${name}`);
    const [missing, met] = [matchWith([]), matchWith(["Bloodstalker"])];
    expect(missing.state("Ambushing").answer).toBe("possible");
    expect(missing.moreWays.state("Ambushing")).toEqual([]);
    expect(met.state("Ambushing")).toMatchObject({ answer: "works sometimes", ways: [] });
    const more = names(met.moreWays.state("Ambushing"));
    expect(more).toContain("skill Eclipse");
    expect(more).toEqual(names(missing.state("Ambushing").ways).filter((name) => name !== "skill Bloodstalker"));
    // "Never use": the caller leaves the skill out of the candidates.
    expect(names(matchWith(["Bloodstalker"], all.filter((id) => id !== idOf("Eclipse"))).moreWays.state("Ambushing"))).toEqual(more.filter((name) => name !== "skill Eclipse"));
    // A line has them only if it works with a condition, and only for the condition.
    let found = 0;
    for (const text of Object.keys(effects.texts)) {
      const [before, groups] = [JSON.stringify(met.line(text)), met.moreWays.line(text)];
      expect(JSON.stringify(met.line(text))).toBe(before);
      if (met.line(text).answer !== "works sometimes") expect(groups).toEqual([]);
      for (const { ways } of groups) { found += 1; expect(ways.length).toBeGreaterThan(0); expect(ways.every(({ name }) => name !== "Bloodstalker" && name !== "Whirling Slash")).toBe(true); }
    }
    expect(found).toBeGreaterThan(20);
    const [group, ...rest] = met.moreWays.line("8% increased Damage with Ambushing Skills");
    expect([group!.need, names(group!.ways), rest]).toEqual(["an attack from Stealth", more, []]);
  });

  it("U: Eclipse makes the lines about Ambushing Skills count, as the main skill and as an additional skill", () => {
    const lines = Object.entries(effects.texts).filter(([, { effects: all }]) => all.some(({ states }) => states.some(({ any, not }) => !not && any.includes("Ambushing")))).map(([text]) => text);
    expect(lines.length).toBeGreaterThan(3);
    const answers = (one: TreeBuild) => { const match = matchTree(effects, tree.nodes, one); return lines.map(match.line); };
    const extra = answers(build(idOf("Whirling Slash"), [idOf("Eclipse")]));
    const without = answers(build(idOf("Whirling Slash")));
    const changed = extra.filter(({ answer }, place) => answer !== without[place]!.answer);
    expect(changed.length).toBeGreaterThan(3);
    for (const { answer, reason } of changed) { expect(answer).toBe("works sometimes"); expect(reason).toContain("It counts for each Attack while Eclipse lasts. The build has the skill Eclipse."); }
    const alone = matchTree(effects, tree.nodes, build(idOf("Eclipse"))).state("Ambushing");
    expect([alone.answer, alone.reason]).toEqual(["works sometimes", "The build has the skill Eclipse. Its Glory comes from the Darkness that you gain."]);
    // The skill does not give Stealth itself.
    expect(matchTree(effects, [], build(idOf("Eclipse"))).state("InStealth").answer).not.toBe("works sometimes");
  });

  it("U: a skill whose own text Pierces needs no support, and the text decides it", () => {
    const pierces = skills.filter(({ parts }) => parts.some(({ reviewed }) => reviewed?.["pierces"] === true)).map(({ name }) => name).sort();
    expect(pierces).toEqual(["Elemental Expression", "Explosive Spear", "Falling Thunder", "Fragmentation Rounds", "Frostbolt", "Glacial Lance", "Graven Stakes", "High Velocity Rounds", "Perfect Squall", "Permafrost Bolts", "Plasma Blast", "Shield Throw", "Soaring Midnight", "Soulrend", "Staggering Palm", "Storm Lance", "Twister"]);
    const texts = (text: string) => textFacts({ active_skill: { description: text } });
    expect([texts("[Pierce|Pierces] all Targets"), texts("Bolts [Pierce] 4 Targets"), texts("Cannot [Pierce]"), texts("Spear cannot [Pierce|Pierce], [Fork|Fork]"), texts("Returning Projectiles Pierce all Targets"), texts("targets [Pierce|Pierced]")]).toEqual([{ pierces: true }, { pierces: true }, {}, {}, {}, {}]);
  });

  it("U: a skill that Empowers only itself does not help a different skill", () => {
    const state = (main: string, others: string[]) => matchTree(effects, [], build(idOf(main), others.map(idOf)));
    const line = Object.entries(effects.texts).find(([, { effects: all }]) => all.length === 1 && all[0]!.topic === "damage" && all[0]!.states.some(({ any, not }) => !not && any.includes("Empowered")))![0];
    const own = state("Flame Breath", ["Killing Palm"]).line(line);
    expect([own.answer, own.reason]).toEqual(["works sometimes", expect.stringContaining("It counts for Flame Breath when it consumes a Power Charge.")]);
    const { skills: each } = state("Whirling Slash", ["Flame Breath", "Killing Palm"]).line(line).about!;
    expect([each[idOf("Flame Breath")], each[idOf("Whirling Slash")], each[idOf("Killing Palm")]]).toEqual(["works sometimes", "possible", "possible"]);
  });
});

describe("the skills in the page data", () => {
  it("give the same damage types and ailments as the full data, also with Avatar of Fire", () => {
    const entries = readSkillEntries(set);
    const skills = tools.objects.skills.filter(({ id }) => effects.skills[id] !== undefined);
    expect(skills).toHaveLength(626);
    for (const skill of skills) {
      const own = effects.skills[skill.id]!;
      const parts = own.parts.map(({ id }) => id);
      const change: SkillChange[] = [{ from: "All", to: "Fire", percent: 75, kind: "convert", step: "other", condition: null, parts }, ...DAMAGE_TYPES.filter((type) => type !== "Fire").map((damage) => ({ kind: "remove damage" as const, damage, condition: null, parts }))];
      const full = { ...skillInput(skill, entries), parts: skillInput(skill, entries).parts.filter(({ id }) => parts.includes(id)) };
      for (const changes of [[], change]) expect(ailmentFacts(skillInputOf(own), changes), skill.id).toEqual(ailmentFacts(full, changes));
    }
  });
});

describe("the reviewed facts of the skills", () => {
  const byId = new Map(tools.objects.skills.map((one) => [one.id, one]));
  const offered = Object.keys(effects.skills).map((id) => byId.get(id)!);
  type Entry = Pick<DetonatedReview, "skillId" | "partId" | "name" | "text">;
  const keyOf = ({ skillId, partId }: Pick<Entry, "skillId" | "partId">): string => `${skillId} ${partId}`;
  /** The faults of a list: a wrong name, a wrong part, or a game text that changed. */
  const faults = (list: readonly Entry[]): string[] => list.flatMap((one) => {
    const skill = byId.get(one.skillId);
    if (skill?.displayName !== one.name) return [`wrong skill: ${one.name}`];
    if (!effects.skills[one.skillId]!.parts.some(({ id }) => id === one.partId)) return [`wrong part: ${one.name}`];
    return (one.text === "" ? gameTexts(one.partId).length === 0 : skill.grantedSkills.some(({ id }) => gameTexts(id).some((text) => text.includes(one.text)))) ? [] : [`the data does not have the text: ${one.name}`];
  });
  const noDecision = (list: readonly DetonatedReview[]): string[] => offered
    .filter((skill) => namesDetonator(skill) || effects.skills[skill.id]!.parts.some(({ types }) => types.includes("CreatesGasCloud") || types.includes("Detonator")))
    .filter(({ id }) => !list.some(({ skillId }) => skillId === id)).map(({ displayName }) => displayName);

  it("X1: each skill with a Detonator, a gas cloud or Oil in its text has one decision, and the data still has each text", () => {
    expect(faults(DETONATED_REVIEW)).toEqual([]);
    expect(noDecision(DETONATED_REVIEW)).toEqual([]);
    expect(new Set(DETONATED_REVIEW.map(keyOf)).size).toBe(DETONATED_REVIEW.length);
    const [first, ...rest] = DETONATED_REVIEW;
    expect(faults([{ ...first!, text: "A text that is not in the game" }])).toEqual([`the data does not have the text: ${first!.name}`]);
    expect(noDecision(rest)).toEqual([first!.name]);
  });

  /** The data that FACT_RULES read. "more" changes the texts of one skill. */
  const textOf = (skill: (typeof offered)[number], more = ""): SkillText => {
    const { parts } = effects.skills[skill.id]!;
    const sets = skill.grantedSkills.flatMap(({ id }) => raw[id]?.stat_sets ?? []);
    const damage = ailmentFacts(skillInputOf(effects.skills[skill.id]!));
    return {
      types: parts.flatMap(({ types }) => types),
      keywords: skill.keywords.map(({ id }) => id),
      text: [...skill.grantedSkills.flatMap(({ id }) => gameTexts(id)), more].join("\n"),
      stats: sets.flatMap((one) => [one.static, ...Object.values(one.per_level ?? {})]).flatMap((one) => (one?.stats ?? []).flatMap((stat) => stat?.id ?? [])),
      parts: parts.map(({ types }) => types),
      hasDamage: damage.parts.some(({ types, hits }) => types.includes("DamageOverTime") || (types.includes("Hit") && DAMAGE_TYPES.some((type) => hits[type].state === "yes"))),
    };
  };
  const open = (list: readonly ReviewedFact[], skills: readonly { id: string; name: string; text: SkillText }[]): string[] => FACT_RULES.flatMap(({ facts, applies }) =>
    skills.filter(({ id, text }) => applies(text) && !list.some((one) => one.skillId === id && one.facts.some((fact) => facts.includes(fact)))).map(({ name }) => `${facts[0]!}: ${name}`));
  const every = offered.map((skill) => ({ id: skill.id, name: skill.displayName, text: textOf(skill) }));

  it("X5: the data still has the text of each other fact, and each skill of FACT_RULES has a decision", () => {
    expect(faults(REVIEWED_FACTS)).toEqual([]);
    expect(open(REVIEWED_FACTS, every)).toEqual([]);
    const keys = REVIEWED_FACTS.flatMap((one) => one.facts.map((fact) => `${fact} ${keyOf(one)}`));
    expect(new Set(keys).size).toBe(keys.length);
    // A decision that no rule asks for any more is old.
    const ruled = new Set(FACT_RULES.flatMap(({ facts }) => facts));
    const old = REVIEWED_FACTS.filter(({ skillId, facts }) => facts.some((fact) => ruled.has(fact)) && !FACT_RULES.some((rule) => facts.some((fact) => rule.facts.includes(fact)) && rule.applies(every.find(({ id }) => id === skillId)!.text)));
    expect(old.map(({ name }) => name)).toEqual([]);
  });

  /** The limits, the changes and the damage that a text gives. For these facts it is important which part of the skill the text is about. */
  const LIMITS: readonly string[] = ["ProjectilesNumberModifiersNotApplied", "fixed speed", "movement speed", "unscalable damage"];
  const aboutPart = ({ facts }: ReviewedFact): boolean => facts.some((fact) => LIMITS.includes(fact) || /^(?:applies:|deals:|damage$|Hit$)/.test(fact));
  type StatSet = NonNullable<NonNullable<(typeof raw)[string]>["stat_sets"]>[number];
  const levelsOf = (one: StatSet): StatTexts[] => [one.static ?? {}, ...Object.values(one.per_level ?? {})];
  /** The faults of "of": the names of the stat sets that have the text are not those of the decision, or a limit on one part changes the answer for the main part. */
  const partFaults = (list: readonly ReviewedFact[]): string[] => list.filter(aboutPart).flatMap((one) => {
    const has = (texts: readonly string[]): boolean => texts.some((text) => text.replace(/\s+/g, " ").includes(one.text));
    const id = [one.partId, ...byId.get(one.skillId)!.grantedSkills.map((granted) => granted.id)].find((granted) => has(gameTexts(granted)))!;
    const sets = raw[id]!.stat_sets ?? [];
    const found = sets.filter((statSet) => has(levelsOf(statSet).flatMap(({ stat_text }) => Object.values(stat_text ?? {}))));
    const all = found.length === sets.length || has([raw[id]!.active_skill?.description ?? ""]);
    const wanted = all ? undefined : found.map(({ label }) => label?.[1] ?? "main").join();
    if (one.of?.join() !== wanted) return [`${one.name}, ${one.facts[0]!}: the text is about ${wanted ?? "the full skill"}`];
    const others = sets.filter((statSet) => !all && !found.includes(statSet));
    const deals = others.some((statSet) => !levelsOf(statSet).some(({ stats }) => stats?.some((stat) => stat?.id === "base_deal_no_damage")));
    return one.decision === "yes" && deals && one.facts.some((fact) => LIMITS.includes(fact)) ? [`${one.name}, ${one.facts[0]!}: the main part does not have the limit`] : [];
  });

  it("F1: each decision about a limit or a change names the part of the skill that the text is about, and a limit on a second part does not change the skill", () => {
    expect(partFaults(REVIEWED_FACTS)).toEqual([]);
    const second = REVIEWED_FACTS.filter(({ facts, of }) => facts.includes("ProjectilesNumberModifiersNotApplied") && of !== undefined);
    expect(second.map(({ name, decision, of }) => [name, decision, of!.join()])).toEqual([
      ["Cluster Grenade", "no", "Mini Grenades"], ["Fireball", "no", "Firebolts"], ["Frost Darts", "no", "Ice Chunk"], ["Ice Shot", "no", "Shards"], ["Molten Blast", "no", "Shrapnel"], ["Perfect Squall", "no", "Large Squall"],
    ]);
    // The errors that the check must find: the decision of before, a decision without the part, and a wrong part.
    const fireball = second.find(({ name }) => name === "Fireball")!;
    const { of: _of, ...withoutPart } = fireball;
    expect(partFaults([{ ...fireball, decision: "yes" }])).toEqual(["Fireball, ProjectilesNumberModifiersNotApplied: the main part does not have the limit"]);
    expect(partFaults([withoutPart, { ...fireball, of: ["Projectile"] }])).toEqual(Array(2).fill("Fireball, ProjectilesNumberModifiersNotApplied: the text is about Firebolts"));
  });

  it("X5: a changed text, a removed decision and a new skill fail the check", () => {
    const [first] = REVIEWED_FACTS.filter(({ facts }) => facts.includes("MoltenFissures"));
    expect(faults([{ ...first!, text: "A text that is not in the game" }])).toEqual([`the data does not have the text: ${first!.name}`]);
    // Ruzhan's Gambit has no text now. A text in new data asks for a new decision.
    const gambit = REVIEWED_FACTS.find(({ text }) => text === "")!;
    expect([gambit.name, faults([gambit]), faults([{ ...gambit, skillId: first!.skillId, partId: first!.partId, name: first!.name }])]).toEqual(["Ruzhan's Gambit", [], [`the data does not have the text: ${first!.name}`]]);
    for (const { facts } of FACT_RULES) expect(open(REVIEWED_FACTS.filter((one) => !one.facts.some((fact) => facts.includes(fact))), every).length, facts[0]).toBeGreaterThan(0);
    const spark = offered.find(({ displayName }) => displayName === "Arc")!;
    // Arc has the type Projectile, and Boneshatter does not have it.
    const slam = offered.find(({ displayName }) => displayName === "Boneshatter")!;
    const changed = [["creates a [Hazard]", "Hazard"], ["The final stab", "PerformsFinalStrike"], ["creates [MoltenFissure|Fissures]", "MoltenFissures"], ["1 [Fire] damage per second", "DamageOverTime"], ["[Consume|Consumes] [Shock]", "SkillConsumesShock"], ["leaves [ShockedGround|Shocked Ground]", "CreatesGroundEffect"], ["[Trigger] a bolt", "TriggersOtherSkill"], ["gains [Energy]", "GeneratesEnergy"], ["Summon a [Companion]", "CreatesCompanion"],
      // Y6: a text or a related type without the main type.
      ["[Limit] 3 Storms", "Limit"], ["Maximum 3 active Storms", "Limit"], ["Storm duration is 4 seconds", "Duration"], ["Lasts 4 seconds", "Duration"], ["[Shock|Shocks] enemies for 4 seconds", "Duration"], ["Explosion radius is 2 metres", "Area"],
      ["+1 metre to [Melee] [Strike] Range", "applies:Strike Range"], ["Number of [Projectile|Projectiles] cannot be modified", "ProjectilesNumberModifiersNotApplied"],
      ["Modifiers to [Thorns] damage apply to this Skill", "applies:Thorns damage"], ["Modifiers to Cooldown Recovery Rate also apply to the bolts", "applies:Cooldown Recovery Rate"],
      // Z1 and Z2
      ["This Spell's Cast Speed cannot be modified", "fixed speed"], ["Run speed is affected by movement speed modifiers instead of [Attack] speed modifiers", "movement speed"], ["Increases to [Attack] Speed apply to [CriticalDamageBonus|Critical Damage Bonus]", "applies:increases to Attack Speed"], ["Deals unscalable [Fire] damage", "unscalable damage"]];
    for (const [text, fact] of changed) expect(open(REVIEWED_FACTS, [{ id: spark.id, name: "Arc", text: textOf(spark, text) }]), text).toEqual([`${fact!}: Arc`]);
    for (const [type, fact] of [["ProjectileSpeed", "Projectile"], ["ProjectileNumber", "Projectile"]]) {
      const own = textOf(slam);
      expect(open(REVIEWED_FACTS, [{ id: slam.id, name: "Boneshatter", text: { ...own, types: [...own.types, type!] } }]), type).toEqual([`${fact!}: Boneshatter`]);
    }
    expect(open(REVIEWED_FACTS, [{ id: slam.id, name: "Boneshatter", text: textOf(slam, "Fires 3 [Projectile|Projectiles]") }])).toEqual(["Projectile: Boneshatter"]);
    const own = textOf(spark);
    expect(open(REVIEWED_FACTS, [{ id: spark.id, name: "Arc", text: { ...own, types: [...own.types, "AreaSpell"] } }])).toEqual(["Area: Arc"]);
    // T2: a new Trap whose damage is in a part that is no Hazard.
    expect(open(REVIEWED_FACTS, [{ id: spark.id, name: "Arc", text: { ...own, parts: [["ThrowsTrap", "Hazard"], ["Attack", "Hit"]] } }])).toEqual(["Hazard: Arc"]);
    // A Hit without a number for its damage, and a part of the skill without the limit of a different part.
    expect(open(REVIEWED_FACTS, [{ id: spark.id, name: "Arc", text: { ...own, hasDamage: false } }])).toEqual(["damage: Arc"]);
    expect(open(REVIEWED_FACTS, [{ id: spark.id, name: "Arc", text: { ...own, types: [...own.types, "ProjectilesNumberModifiersNotApplied"], parts: [...own.parts, ["ProjectilesNumberModifiersNotApplied"]] } }])).toEqual(["ProjectilesNumberModifiersNotApplied: Arc"]);
  });

  it("Y1: each text \"Modifiers to X\" has a name in CHANGE_TEXTS, and each such skill gets the answer of its text", () => {
    expect(every.flatMap(({ name, text }) => newChangeTexts(text.text).map((one) => `${name}: ${one}`))).toEqual([]);
    expect(newChangeTexts("Modifiers to Stun Threshold also apply to this Skill")).toHaveLength(1);
    const samples: Record<keyof typeof CHANGE_TEXTS, string> = {
      "Projectile Speed": "10% increased Projectile Speed", "the number of Projectiles": "Skills fire an additional Projectile", "Projectile Damage": "10% increased Projectile Damage", "Cooldown Recovery Rate": "10% increased Cooldown Recovery Rate",
      "the number of Curses": "You can apply an additional Curse", "damage with Warcries": "40% increased Damage with Warcries", "Shade damage": "12% increased damage with Shades", "Totem Life": "16% increased Totem Life", "Thorns damage": "16% increased Thorns damage",
      "Attack Speed": "3% increased Attack Speed", "increases to Attack Speed": "3% increased Attack Speed", "Cast Speed": "3% increased Cast Speed", "Spell Damage": "8% increased Spell Damage", "Skill Effect Duration": "4% increased Skill Effect Duration", "the number of Impales": "15% Surpassing chance to extract an additional Impale",
      "Light Radius": "20% increased Light Radius", "Squire Life": "Minions have 6% increased maximum Life",
    };
    expect(Object.keys(samples).sort()).toEqual(Object.keys(CHANGE_TEXTS).sort());
    const entries = REVIEWED_FACTS.flatMap((one) => { const [, change] = one.facts[0]!.split("applies:"); return change === undefined || CHANGE_TEXTS[change] === undefined ? [] : [{ ...one, change }]; });
    expect(entries.filter(({ change, text }) => !CHANGE_TEXTS[change]!.test(text)).map(({ name }) => name)).toEqual([]);
    const found = entries.map(({ skillId, change }) => matchTree(effects, [], { set: { main: null, offHand: null }, mainSkill: skillId, otherSkills: [], mainDefence: null, secondDefence: null, preferences: [] }).line(samples[change]!));
    const wrong = entries.flatMap(({ name, change, decision, text }, at) => {
      const { answer, reason } = found[at]!;
      // The line about Impales also needs an Impaled enemy. Attack Speed changes the cost of Shield Charge, and no text says if it changes the hit.
      const moves = change === "Attack Speed" && REVIEWED_FACTS.some((one) => one.name === name && one.decision === "not known" && one.facts.includes("movement speed"));
      const wanted = moves ? "not known" : text.includes("do not apply") ? "does not work" : change === "the number of Impales" ? "possible" : "works";
      return answer === wanted && (moves || decision !== "yes" || reason.includes(`${change.startsWith("increases") ? "" : "changes to "}${change} apply to`)) ? [] : [`${name}, ${change}: ${answer}. ${reason}`];
    });
    expect(wrong).toEqual([]);
    expect(entries).toHaveLength(77);
  });

  it("X5: a reviewed fact adds only what the types do not say, and the general rules about the types are correct", () => {
    const typesOf = ({ skillId, partId }: ReviewedFact): readonly string[] => effects.skills[skillId]!.parts.find(({ id }) => id === partId)!.types;
    expect(REVIEWED_FACTS.filter((one) => one.decision !== "not known" && one.facts.some((fact) => typesOf(one).includes(fact))).map(({ name }) => name)).toEqual([]);
    const parts = Object.values(effects.skills).flatMap((skill) => skill.parts);
    // The line about the Reservation of Companion Skills needs only the Companion, and a Companion is a Minion.
    expect(parts.filter(({ types }) => types.includes("CreatesCompanion") && !(types.includes("HasReservation") && types.includes("CreatesMinion"))).map(({ id }) => id)).toEqual([]);
    // Elemental Equilibrium changes Remnants. Powered by Verisium makes an Infusion without a Remnant.
    expect(parts.filter(({ types }) => types.includes("GeneratesInfusion") && !types.includes("GeneratesRemnants")).map(({ id }) => id)).toEqual(["PoweredByVerisiumPlayer"]);
  });

  it("X5: the Meta Skills that trigger a Spell are those of the data, with the same limits", () => {
    const wayNames = ["SpellTriggered", "InvocationSkill"].flatMap((id) => STATES[id]!.ways.flatMap((way) => (way.kind === "named skill" ? [way.name] : [])));
    const metas = offered.flatMap((skill) => skill.grantedSkills.flatMap(({ id }) => {
      const support = raw[id]?.support_gem;
      return support?.added_types?.includes("Triggered") && support.allowed_types?.includes("Spell") ? [{ id: skill.id, name: skill.displayName, rule: { allowedTypes: support.allowed_types, excludedTypes: support.excluded_types ?? [] } }] : [];
    }));
    expect(metas.map(({ name }) => name).sort()).toEqual([...wayNames].sort());
    const text = "Triggered Spells deal 16% increased Spell Damage";
    // The Meta Skill can trigger the Spell, or it can when the build also has what gives its Energy.
    const triggers = (mainSkill: string, meta: string): boolean => {
      const { answer, groups } = matchTree(effects, [], { set: { main: null, offHand: null }, mainSkill, otherSkills: [meta], mainDefence: null, secondDefence: null, preferences: [], candidates: Object.keys(effects.skills) }).line(text);
      return answer === "works sometimes" || (answer === "possible" && groups.some(({ ways }) => ways.some(({ inBuild }) => inBuild)));
    };
    const facts = ({ types }: { types: readonly string[] }): boolean => types.includes("Spell") && types.includes("Triggerable") && !types.includes("InbuiltTrigger");
    // A Spell with one part, that has damage: the answer with the Meta Skill is the rule of the hidden support.
    const spells = Object.values(effects.skills).filter(({ id, parts }) => parts.length === 1 && facts(parts[0]!) && triggers(id, metas.find(({ name }) => name === "Cast on Shock")!.id));
    expect(spells.length).toBeGreaterThan(40);
    const wrong = spells.flatMap((spell) => metas.filter(({ id, rule }) => triggers(spell.id, id) !== passesTypes(rule, new Set(spell.parts[0]!.types))).map(({ name }) => `${spell.name} with ${name}`));
    expect(wrong).toEqual([]);
  });
});

describe("the answers for real builds", () => {
  const SPARK = "Metadata/Items/Gems/SkillGemSpark";
  const ICE_STRIKE = "Metadata/Items/Gems/SkillGemIceStrike";
  const EVISCERATE = "Metadata/Items/Gems/SkillGemEviscerate";
  const build = (mainSkill: string, main: string | null, more: Partial<TreeBuild> = {}): TreeBuild => ({ set: { main, offHand: null }, mainSkill, otherSkills: [], mainDefence: null, secondDefence: null, preferences: [], ...more });
  const nodes = [...passiveTree(tree, "Sorceress", null).nodes.values()];
  const match = (one: TreeBuild) => matchTree(effects, nodes, one);
  const lines = (one: TreeBuild, name: string): LineAnswer[] => { const { node } = match(one); return nodes.filter((other) => other.name === name && other.stats.length > 0).slice(0, 1).flatMap((found) => node(found).lines); };
  const idOf = (name: string): string => Object.values(effects.skills).find((skill) => skill.name === name)!.id;

  it("check 2: Spark uses Spell Damage, and not Attack Damage or an area", () => {
    const { line } = match(build(SPARK, "Wand"));
    expect(line("10% increased Spell Damage")).toMatchObject({ answer: "works", subjects: ["main skill"] });
    expect(line("10% increased Attack Damage")).toMatchObject({ answer: "does not work", reason: "Spark is not an Attack." });
    expect(line("8% increased Area of Effect")).toMatchObject({ answer: "does not work", reason: "Spark has no area." });
  });

  it("needs Stealth for Darkness and for an enemy on High Alert", () => {
    const { line } = match(build(EVISCERATE, "One Hand Sword"));
    const lines = ["+3 to Maximum Darkness", "Regenerate 1 Darkness per second", "20% increased Damage against High Alert Enemies"].map((text) => Object.keys(effects.texts).find((one) => textForm(one) === textForm(text))!);
    expect(lines.map((text) => line(text).answer)).toEqual(["possible", "possible", "does not work"]);
    // The support Dark Torture only counts as Stealth. It does not put an enemy on High Alert.
    expect(lines.map((text) => waysOf(line(text)).map(({ name }) => name))).toEqual([["Dark Torture"], ["Dark Torture"], []]);
  });

  it("check 3: a second One Hand Sword for Blade Flurry, and no suggestion with a Shield", () => {
    const open = match(build(EVISCERATE, "One Hand Sword"));
    const shield = match(build(EVISCERATE, "One Hand Sword", { set: { main: "One Hand Sword", offHand: "Shield" } }));
    const text = "8% increased Attack Speed while Dual Wielding";
    expect(open.suggestion?.offHand).toBe("One Hand Sword");
    expect(open.line(text)).toMatchObject({ answer: "works" });
    expect(shield.suggestion).toBeNull();
    expect(shield.line(text)).toMatchObject({ answer: "does not work" });
  });

  it("check 4: Block as the second defence gives a Shield", () => {
    expect(match(build(EVISCERATE, "One Hand Sword", { secondDefence: "Block" })).suggestion?.offHand).toBe("Shield");
  });

  it("check 5: Return to Nature works sometimes", () => {
    expect(lines(build(SPARK, "Wand"), "Return to Nature").find(({ text }) => text.includes("Killed Recently"))).toMatchObject({ answer: "works sometimes", reason: "Spark deals damage. It counts if you've Killed Recently." });
  });

  it("check 6: Killer Instinct is possible with Coward's Legacy", () => {
    const [low] = lines(build(EVISCERATE, "One Hand Sword"), "Killer Instinct").filter(({ text }) => text.includes("Low Life"));
    expect(low!.answer).toBe("possible");
    expect(waysOf(low!).map(({ name }) => name)).toContain("Coward's Legacy");
    expect(waysOf(low!).map(({ name }) => name)).not.toContain("The Deepest Tower");
  });

  it("check 7: a line against Bleeding enemies depends on a skill that causes Bleeding", () => {
    const text = "12% increased Attack Damage against Bleeding Enemies";
    expect(match(build(idOf("Rake"), "Spear")).line(text).answer).toBe("works sometimes");
    expect(match(build(ICE_STRIKE, "Warstaff")).line(text)).toMatchObject({ answer: "possible", groups: [{ ways: [{ name: "The Blood Thorn" }] }] });
    // Each support with a chance for Bleeding can no longer be obtained, and no unique sword gives it.
    expect(match(build(EVISCERATE, "One Hand Sword")).line(text)).toMatchObject({ answer: "does not work", groups: [] });
  });

  it("check 10: Hollow Palm Technique needs empty hands, and Advanced Thaumaturgy shows the additional effect or not known", () => {
    expect(lines(build(ICE_STRIKE, "Warstaff"), "Hollow Palm Technique")[0]).toMatchObject({ answer: "does not work" });
    expect(lines(build(ICE_STRIKE, "Warstaff"), "Hollow Palm Technique")[0]!.reason).toContain("two empty hands");
    const text = "Gem Quality grants Socketed Skills an additional effect";
    const [known, unknown] = [true, false].map((state) => Object.values(effects.skills).find(({ quality }) => (quality !== null) === state)!);
    expect(match(build(known!.id, null)).line(text)).toMatchObject({ answer: "works" });
    expect(match(build(known!.id, null)).line(text).reason).toContain(known!.quality![0]);
    expect(match(build(unknown!.id, null)).line(text)).toMatchObject({ answer: "not known" });
  });

  it("check 11: each line of a notable, a keystone and an ascendancy node has an answer, and not known has a reason", () => {
    for (const one of REPORT_BUILDS) {
      const { match: found, nodes: visible } = answersFor(data, one);
      const all = visible.filter(({ kind, ascendancyId }) => kind === "notable" || kind === "keystone" || ascendancyId !== undefined).map((node) => ({ node, lines: [...found.node(node).lines, ...found.node(node).options.flatMap((option) => option.lines)] }));
      const flat = all.flatMap((node) => node.lines);
      expect(flat.length).toBeGreaterThan(1800);
      expect(flat.filter(({ answer, reason }) => answer === null || reason.trim() === "")).toEqual([]);
      const main = all.filter(({ node }) => node.kind === "notable" && node.ascendancyId === undefined).flatMap((node) => node.lines);
      // The stop condition of the brief is 10%.
      expect(main.filter(({ answer }) => answer === "not known").length / main.length).toBeLessThan(0.01);
    }
  });

  it("the Path of Building check: a Pierce, a distance and another modifier are conditions", () => {
    const { line } = match(build(SPARK, "Wand"));
    const pierced = line("Projectiles deal 15% increased Damage with Hits for each time they have Pierced");
    expect(pierced.answer).toBe("possible");
    expect(waysOf(pierced).map(({ name }) => name)).toContain("Pierce I");
    expect(line("Increases and Reductions to Companion Damage also apply to you").answer).toBe("possible");
    expect(match(build(ICE_STRIKE, "Warstaff")).line("30% reduced penalty to Accuracy Rating at range")).toMatchObject({ answer: "works sometimes" });
  });

  it("the locks: Avatar of Fire changes the damage of Spark to Fire", () => {
    const avatar = nodes.find(({ name }) => name === "Avatar of Fire")!.id;
    const answers = (locks: number[]) => { const { line } = matchTree(effects, nodes, build(SPARK, "Wand"), new Set(locks)); return ["10% increased Fire Damage", "10% increased Lightning Damage"].map((text) => line(text).answer); };
    expect(answers([])).toEqual(["does not work", "works"]);
    expect(answers([avatar])[0]).toBe("works");
  });

  // The corrections after the review of part 1, and decisions 21 to 23.
  const named = (name: string) => nodes.find((node) => node.name === name)!;
  const all = Object.entries(effects.texts);
  const readings = (form: RegExp) => all.filter(([text]) => form.test(text)).map(([, reading]) => reading.effects);
  const locked = (one: TreeBuild, ...names: string[]) => matchTree(effects, nodes, one, new Set(names.map((name) => named(name).id)));

  it("finding 1: Hollow Palm Technique is possible for Ice Strike with two open hands", () => {
    const [open] = lines(build(ICE_STRIKE, null), "Hollow Palm Technique");
    expect(effects.skills[ICE_STRIKE]!.notWith).toContain("Unarmed");
    expect(open).toMatchObject({ answer: "possible" });
    expect(open!.groups[0]).toMatchObject({ need: "two empty hands", ways: [{ kind: "equipment", text: "Leave both hands empty" }] });
    expect(lines(build(ICE_STRIKE, null, { set: { main: null, offHand: "Shield" } }), "Hollow Palm Technique")[0]).toMatchObject({ answer: "does not work" });
  });

  it("finding 2: without a main skill, no line says that no skill of the build gives a state", () => {
    const { line } = matchTree(effects, nodes, { ...build(SPARK, null), mainSkill: null, mainDefence: "Armour", secondDefence: "Block" });
    expect(line("60% increased Evasion Rating if you have Hit an Enemy Recently")).toMatchObject({ answer: null, reason: "This needs a recent Hit. Select a main skill to get this answer." });
    const withSkill = new Set(Object.values(STATES).filter(({ ways }) => ways.some(({ kind }) => kind === "skill" || kind === "named skill")).map(({ name }) => name));
    expect(all.map(([text]) => line(text)).filter(({ answer, reason }) => answer === "does not work" && [...withSkill].some((name) => reason.startsWith(`This needs ${name}. No skill`)))).toEqual([]);
  });

  it("finding 3: a text that changes a Mana Cost to a Life Cost gives a skill that costs Life", () => {
    const cost = readings(/^\d+% of (Skill|Spell) Mana Costs? Converted to Life Cost|gain a Base Life Cost/i);
    expect(cost).toHaveLength(9);
    expect(cost.filter((found) => !found.some(({ gives }) => gives?.includes("SkillCostsLife")))).toEqual([]);
    expect(readings(/Spell Mana Cost Converted/).every((found) => found[0]!.needs.some(({ any }) => any.includes("Spell")))).toBe(true);
    expect(readings(/Converted to Life Costs if you've used a Life Flask/)[0]![0]!.states).toMatchObject([{ any: ["UsedLifeFlask"] }]);
    const text = "12% increased Spell Damage with Spells that cost Life";
    expect(match(build(SPARK, "Wand")).line(text).answer).toBe("possible");
    expect(locked(build(SPARK, "Wand"), "Blood Transfusion").line(text)).toMatchObject({ answer: "works" });
    expect(locked(build(SPARK, "Wand"), "Blood Transfusion").line(text).reason).toContain("The locked node Blood Transfusion gives it.");
  });

  it("findings 4 and 5: a Rare or Unique enemy is a condition, and a Unique enemy has its own state", () => {
    const enemies = (form: RegExp) => readings(form).map((found) => found[0]!.states.flatMap(({ any }) => any));
    expect(enemies(/Heavy Stun(ning)? a Rare or Unique/)).toEqual(Array(3).fill(["HeavyStunHit", "enemy:RareOrUnique"]));
    expect(enemies(/slain Rare or Unique/)).toEqual([["Kill", "enemy:RareOrUnique"]]);
    expect(match(build(ICE_STRIKE, "Warstaff")).line("Gain 1 Reaper's Touch per Power of slain Rare or Unique Enemies")).not.toHaveProperty("helps");
    expect(enemies(/against Unique Enemies/i)).toEqual(Array(4).fill(["enemy:Unique"]));
    expect(match(build(SPARK, "Wand")).line("40% increased Critical Damage Bonus against Unique Enemies")).toMatchObject({ answer: "works sometimes", helps: "a boss", reason: "Spark can be a Critical Hit. It counts against Unique enemies." });
  });

  it("finding 6: no reading has the same condition two times", () => {
    const double = all.filter(([, { effects: found }]) => found.some(({ states }) => states.some((a, i) => states.some((b, j) => i !== j && !a.not && !b.not && a.any.every((id) => b.any.includes(id))))));
    expect(double.map(([text]) => text)).toEqual([]);
    expect(match(build(ICE_STRIKE, "Warstaff")).line("40% increased Energy Shield from Equipped Focus").reason).toContain("This needs a Focus.");
  });

  it("finding 7: Thorns with a recent Block has two groups of ways", () => {
    const { groups } = match(build("Metadata/Items/Gem/SkillGemShadowAssault", "Dagger")).line("75% increased Thorns damage if you've Blocked Recently");
    expect(groups.map(({ need }) => need)).toEqual(["Thorns", "a recent Block"]);
    expect(groups[0]!.ways.map(({ name }) => name)).toContain("Briarpatch");
    expect(groups[1]!.ways.map(({ text }) => text)).toEqual(["Use a Shield, not the suggested Dagger"]);
  });

  it("finding 8: the Shield is the reason, and not the skill Boneshatter", () => {
    const { answer, reason } = match(build(idOf("Boneshatter"), null, { set: { main: null, offHand: "Shield" } })).line("8% increased Attack Speed while Dual Wielding");
    expect([answer, reason]).toEqual(["does not work", "This needs two weapons. The off-hand is Shield, and the main hand is open."]);
  });

  it("finding 10: each support of the table is a way for more than one skill", () => {
    const supports = Object.entries(STATES).flatMap(([id, { ways }]) => ways.flatMap((way) => (way.kind === "support" ? [{ id, name: way.name, count: 0 }] : [])));
    for (const skill of Object.values(effects.skills)) {
      const { state } = matchTree(effects, [], build(skill.id, null));
      for (const one of supports) if (state(one.id).ways.some(({ kind, name }) => kind === "support" && name === one.name)) one.count += 1;
    }
    expect(supports.filter(({ count }) => count < 2)).toEqual([]);
    expect(supports.find(({ name }) => name === "Jagged Ground")!.count).toBeGreaterThan(20);
    expect(supports.filter(({ name }) => ["Shocking Leap", "Burning Inscription", "Exposing Cry", "Opening Move"].includes(name))).toHaveLength(4);
  });

  it("finding 11: a locked node takes a fact or a state away, and the reason names it", () => {
    const spark = build(SPARK, "Wand");
    const check = (one: TreeBuild, name: string, form: RegExp, state?: string) => { const [text] = all.find(([other, { effects: found }]) => form.test(other) && (state === undefined || found.some(({ states }) => states.some(({ any, not }) => !not && any.includes(state)))))!; const [free, now] = [match(one).line(text), locked(one, name).line(text)]; return { free: free.answer, now: now.answer, named: now.reason.toLowerCase().includes(`the locked node ${name.toLowerCase()}`) }; };
    const no = { now: "does not work", named: true };
    expect(check(spark, "Resolute Technique", /^15% increased Critical Damage Bonus$/)).toEqual({ free: "works", ...no });
    expect(check(spark, "Resolute Technique", /Spell Damage if you've dealt a Critical Hit Recently/)).toEqual({ free: "works sometimes", ...no });
    expect(check(spark, "Resolute Technique", /Thorns Critical Damage Bonus/)).toEqual({ free: "possible", ...no });
    expect(check(build(idOf("Contagion"), "Wand"), "Withering Disintegration", /^\d+% increased Chaos Damage$/)).toEqual({ free: "works", ...no });
    expect(check(build(ICE_STRIKE, "Warstaff"), "Withering Disintegration", /^\d+% increased Magnitude of Poison you inflict$/)).toEqual({ free: "possible", ...no });
    expect(check(spark, "Oasis", /Charm/, "UsingCharm")).toMatchObject(no);
    expect(check(spark, "Conduit", /Maximum Frenzy Charges$/)).toMatchObject(no);
    expect(check(spark, "Eldritch Battery", /while you have Energy Shield/)).toMatchObject(no);
    expect(check(spark, "Blood Magic", /if on Low Mana$/)).toMatchObject({ now: "not known", named: true });
    // The line of the locked node itself keeps its answer.
    const own = named("Resolute Technique").stats[0]!;
    expect(locked(build(ICE_STRIKE, "Warstaff"), "Resolute Technique").line(own)).toEqual(match(build(ICE_STRIKE, "Warstaff")).line(own));
  });

  it("decision 22: a locked node takes a full subject away, only where the game text says it", () => {
    const [no, open] = ["does not work", "not known"];
    // Each text is one of the tree. "stays": the answer does not change.
    const cases: [name: string, skill: string, weapon: string, expected: Record<string, string>][] = [
      ["Oasis", SPARK, "Wand", { "15% increased Charm Effect Duration": no, "+1 Charm Slot": no, "20% increased Charm Charges gained": no, "20% increased Flask Charges gained": "stays" }],
      ["Blood Magic", SPARK, "Wand", {
        "10% increased Mana Regeneration Rate": no, "+20 to maximum Mana": no, "20% increased Mana Recovery from Flasks": no, "10% of Damage is taken from Mana before Life": no,
        "10% increased Mana Cost Efficiency": no, "15% increased Mana Flask Charges gained": open, "10% increased Cost Efficiency": "stays", "You have Arcane Surge": "stays",
      }],
      ["Zealot's Oath", SPARK, "Wand", { "15% increased Energy Shield Recharge Rate": no, "15% faster start of Energy Shield Recharge": no, "15% increased maximum Energy Shield": "stays" }],
      ["Scarred Faith", SPARK, "Wand", { "15% increased Energy Shield Recharge Rate": no, "15% faster start of Energy Shield Recharge": no, "15% increased maximum Energy Shield": "stays" }],
      // Modifiers to the Energy Shield Recharge also apply to the Life Recharge (keyword LifeRecharge).
      // The answer stays, but the reason is a different one. The test for the pairs of locked nodes checks it.
      ["Eternal Youth", SPARK, "Wand", { "15% increased Energy Shield Recharge Rate": "works", "15% faster start of Energy Shield Recharge": "works", "15% increased maximum Energy Shield": "stays" }],
      // The allies gain the Charges, so a line that gives a Charge can still help them.
      ["Conduit", ICE_STRIKE, "Warstaff", { "Deflecting grants a Frenzy Charge if you haven't Deflected Recently": open, "Gain an Endurance Charge when you Heavy Stun a Rare or Unique Enemy": open, "+1 to Maximum Frenzy Charges": no, "20% increased Flask Charges gained": "stays" }],
      ["Resonance", ICE_STRIKE, "Warstaff", { "Gain an Endurance Charge when you Heavy Stun a Rare or Unique Enemy": open, "20% increased Flask Charges gained": "stays" }],
      ["Vaal Pact", ICE_STRIKE, "Warstaff", {
        "10% increased Life Regeneration rate": no, "4% of Damage taken Recouped as Life": no, "20% increased Life Recovery from Flasks": no, "Recover 1% of maximum Life on Kill": no,
        "5% increased Life Recovery rate": open, "12% increased amount of Life Leeched": "stays", "3% increased maximum Life": "stays", "20% increased Stun Threshold": "stays",
      }],
      // Path of Building: the thresholds still use the Life before the keystone, so maximum Life is "not known" and not "does not work".
      ["Chaos Inoculation", ICE_STRIKE, "Warstaff", { "3% increased maximum Life": open, "+7% to Chaos Resistance": open, "10% increased Life Regeneration rate": open, "12% increased amount of Life Leeched": open, "20% increased Stun Threshold": "stays", "15% increased maximum Energy Shield": "stays" }],
      ["Eldritch Battery", SPARK, "Wand", { "15% increased Energy Shield Recharge Rate": no, "15% faster start of Energy Shield Recharge": no, "15% increased maximum Energy Shield": no, "10% increased maximum Mana": "stays", "10% increased Mana Regeneration Rate": "stays" }],
      ["Iron Reflexes", SPARK, "Wand", { "Gain Deflection Rating equal to 8% of Evasion Rating": open, "15% increased Evasion Rating": no, "15% increased Armour": "stays" }],
      ["Primal Hunger", ICE_STRIKE, "Warstaff", { "2% increased Rage effect per Buried Blade in your Presence": no, "Every Rage also grants 1% increased Armour": open, "Gain 1 Rage on Melee Hit": "stays", "+4 to Maximum Rage": "stays" }],
      ["Withering Disintegration", idOf("Gas Arrow"), "Bow", { "15% increased Magnitude of Poison you inflict": no, "Poisons you inflict deal Damage 5% faster": no, "10% increased Poison Duration": open, "15% increased Ignite Duration on Enemies": open, "20% increased Flammability Magnitude": open }],
    ];
    const byForm = new Map(all.map(([text]) => [textForm(text), text]));
    const found = cases.flatMap(([name, skill, weapon, expected]) => {
      const [free, now] = [match(build(skill, weapon)), locked(build(skill, weapon), name)];
      return Object.entries(expected).map(([sample, wanted]) => {
        const text = byForm.get(textForm(sample));
        if (text === undefined) return [name, sample, "the tree has no such text"];
        const [before, after] = [free.line(text), now.line(text)];
        const changed = before.answer !== after.answer && after.reason.toLowerCase().includes(`the locked node ${name.toLowerCase()}`);
        return [name, sample, wanted === "works" ? (before.answer === after.answer ? after.answer : "the answer changes") : wanted === "stays" ? (JSON.stringify(before) === JSON.stringify(after) && before.answer !== no ? "stays" : after.answer) : changed ? after.answer : "no change by the node"];
      });
    });
    expect(found).toEqual(cases.flatMap(([name, , , expected]) => Object.entries(expected).map(([sample, wanted]) => [name, sample, wanted])));
    // The line of the locked node itself does not change.
    for (const [name, skill, weapon] of cases) for (const own of named(name).stats) expect(locked(build(skill, weapon), name).line(own), name).toEqual(match(build(skill, weapon)).line(own));
  });

  // A person decided each sentence that can take something away. A new or changed game text needs a new decision.
  it("decision 22: each sentence that takes something away has a decision, and its decisions agree with the effects", () => {
    const formOf = (sentence: string): string => sentence.replace(/\d+(\.\d+)?/g, "#");
    const decisions = new Map<string, Set<LossDecision>>();
    for (const { decision, reason, forms } of REVIEWED_LOSSES) {
      expect(reason.trim()).not.toBe("");
      for (const form of forms) { const own = decisions.get(form) ?? new Set(); expect(own.has(decision), form).toBe(false); decisions.set(form, own.add(decision)); }
    }
    // "takes nothing away" is the only decision of its sentence.
    for (const [form, own] of decisions) if (own.has("takes nothing away")) expect(own.size, form).toBe(1);
    {
    }
    const sentences = (text: string): string[] => text.split("\n").filter((one) => LOSS_WORDS.test(one)).map(formOf);
    const found = new Set(texts.flatMap(({ text }) => sentences(text)));
    expect([...found].filter((form) => !decisions.has(form))).toEqual([]);
    expect([...decisions.keys()].filter((form) => !found.has(form))).toEqual([]);
    const some = (list: { facts: readonly string[]; states: readonly string[]; topics: readonly string[] } | undefined): boolean => list !== undefined && list.facts.length + list.states.length + list.topics.length > 0;
    const wrong = texts.flatMap(({ text }) => {
      const own = effects.texts[text]!.effects;
      const has = { "removes": own.some(({ removes }) => some(removes?.no)), "not known": own.some(({ removes }) => some(removes?.unsure)), "changes the damage types": own.some(({ changes }) => changes !== undefined), "changes the subject": own.some(({ replaces, full }) => (replaces ?? full) !== undefined), "adds a condition": own.some(({ limits }) => limits !== undefined) };
      const said = new Set(sentences(text).flatMap((form) => [...(decisions.get(form) ?? [])]));
      const missing = (["removes", "not known", "changes the damage types", "changes the subject", "adds a condition"] as const).filter((decision) => said.has(decision) && !has[decision]);
      // The other direction: a removal needs a sentence that says it.
      return missing.length > 0 || (has.removes && !said.has("removes") && !said.has("changes the damage types")) || (has["changes the subject"] && !said.has("changes the subject")) || (has["adds a condition"] && !said.has("adds a condition")) || (has["not known"] && !said.has("removes") && !said.has("not known") && !said.has("changes the damage types")) ? [[text, ...missing]] : [];
    });
    expect(wrong).toEqual([]);
  });

  // Step 3 of the method: the lines that said "works" with the node locked, and that the node changes.
  it("decision 22: the errors that the read of the lines that stay showed", () => {
    const answerFor = (name: string, one: TreeBuild, sample: string) => { const text = all.find(([other]) => textForm(other) === textForm(sample))![0]; const node = tree.nodes.flatMap((other) => [other, ...(other.options ?? [])]).find((other) => other.name === name)!; const every = [...nodes, ...tree.nodes.filter((other) => (other.id === node.id || other.options?.some(({ id }) => id === node.id)) && nodes.every(({ id }) => id !== other.id))]; return [matchTree(effects, every, one).line(text).answer, matchTree(effects, every, one, new Set([node.id])).line(text).answer]; };
    const spark = build(SPARK, "Wand", { mainDefence: "Evasion", secondDefence: "Energy Shield" });
    const [no, open] = ["does not work", "not known"];
    const cases: [name: string, sample: string, before: string, after: string, one?: TreeBuild][] = [
      ["Unwavering Stance", "20% increased Stun Threshold", "works", open],
      ["Unwavering Stance", "Cannot be Light Stunned if you haven't been Hit Recently", "works sometimes", no],
      ["Unwavering Stance", "Add 10% of maximum Energy Shield to your Ailment Threshold", "works", "works"],
      ["Relentless Pursuit", "Immune to Hinder", "works", no],
      ["Relentless Pursuit", "Remove Chill on you when you use a Mana Flask", "works sometimes", open],
      ["Relentless Pursuit", "Immune to Maim", "works", "works"],
      ["Soulless Form", "10% increased Mana Regeneration Rate", "works", open],
      ["Soulless Form", "Regenerate Mana equal to 6% of maximum Life per second", "works", "works"],
      ["Chaos Inoculation", "+25% of Armour also applies to Chaos Damage", "works", open],
      ["Chaos Inoculation", "Deflected Hits cannot inflict Bleeding on you", "possible", no, build(SPARK, "Wand")],
      ["Iron Reflexes", "Enemies have an Accuracy Penalty against you based on Distance", "works sometimes", open],
      ["Embrace the Night", "Grants Skill: Herald of Chayula", "works", open],
      ["Embrace the Night", "Grants Skill: Encase in Jade", "works", "works"],
      ["Eternal Youth", "Sacrificing Energy Shield does not interrupt Recharge", "works", open],
      ["Eternal Youth", "Grants Skill: Meditate", "works", open],
      ["Eternal Youth", "Grants Skill: Navira's Well", "works", open],
      ["Resonance", "Grants Skill: Abyssal Apparition", "works", open],
      ["Avatar of Fire", "10% increased Chaos Damage", "works", open, build(idOf("Contagion"), "Wand")],
      ["Avatar of Fire", REVIEWED_NODES.find(({ name }) => name === "Blackflame Covenant")!.text, "works", no, build(idOf("Fireball"), "Wand")],
      ["Vaal Pact", REVIEWED_NODES.find(({ name }) => name === "Zealot's Oath")!.text, "works", open],
      ["Eldritch Battery", REVIEWED_NODES.find(({ name }) => name === "Scarred Faith")!.text, "works", no],
      ["Withering Disintegration", "15% increased Magnitude of Bleeding you inflict", "works sometimes", no, build(idOf("Blood Sacrifice"), null)],
      ["Zealot's Oath", "15% increased Energy Shield Recharge Rate", "works", no],
      ["Scarred Faith", "15% increased Energy Shield Recharge Rate", "works", no],
      ["Scarred Faith", "15% increased maximum Energy Shield", "works", "works"],
      ["Eternal Life", "10% increased Life Regeneration rate", "works", open],
      ["Furious Wellspring", "Inherent loss of Rage is 25% slower", "possible", no],
      ["Elemental Equilibrium", "+1 to maximum Cold Infusions", "works", no, build(idOf("Frost Bomb"), null)],
      ["Elemental Equilibrium", "+1 to maximum number of Elemental Infusions", "works", "works", build(idOf("Snap"), null)],
      ["Lethal Venom", "Targets can be affected by +1 of your Poisons at the same time", "works", open, build(idOf("Gas Arrow"), "Bow")],
      ["Embrace the Night", REVIEWED_NODES.find(({ name }) => name === "Ancestral Bond")!.text, "works sometimes", open, build(idOf("Shockwave Totem"), null)],
      ["Turtle Charm", "+3% to maximum Block chance", "works", no, build(SPARK, "Wand", { mainDefence: "Block" })],
      // Part U: a support can make a Remnant on a kill.
      ["Smith's Masterwork", "Remnants can be collected from 20% further away", "possible", "possible"],
      ["Toxic Tolerance", "Remove Poison on you when you use a Life Flask", "works sometimes", no],
      ["Light on your Feet", "Deflected Hits cannot inflict Maim on you", "possible", no],
      ["Chakra of Sight", "Cannot be Blinded while on Full Life", "works sometimes", no],
      ["Wildwood Persistence", "Remove Corrupted Blood from you when you use a Life Flask", "works sometimes", no],
      // Third review, L1 and L1b: a gain reads the damage after the conversion and before the loss, and only Fire damage stays.
      ["Avatar of Fire", "Gain 12% of Physical Damage as Extra Fire Damage", "works", "works", build(idOf("Boneshatter"), null)],
      ["Avatar of Fire", "Gain 12% of Physical Damage as Extra Fire Damage", "does not work", no],
      ["Avatar of Fire", "Gain 6% of Elemental Damage as Extra Fire Damage", "does not work", "works", build(idOf("Boneshatter"), null)],
      ["Avatar of Fire", "Gain 10% of Damage as Extra Fire Damage", "works", "works", build(idOf("Boneshatter"), null)],
      ["Avatar of Fire", "Gain 10% of Damage as Extra Damage of a random Element", "works", "works", build(idOf("Boneshatter"), null)],
      ["Avatar of Fire", "Gain 10% of Damage as Extra Cold Damage", "works", no, build(idOf("Boneshatter"), null)],
      ["Avatar of Fire", "Gain 10% of Damage as Extra Lightning Damage", "works", no, build(idOf("Boneshatter"), null)],
      ["Avatar of Fire", "Gain 10% of Damage as Extra Physical Damage", "works", no, build(idOf("Boneshatter"), null)],
      ["Avatar of Fire", "Gain 10% of Damage as Extra Chaos Damage", "works", no, build(idOf("Boneshatter"), null)],
      ["Avatar of Fire", "16% increased Thorns damage", "possible", open, build(idOf("Boneshatter"), null)],
      // L2 and the other granted skills of the same kind.
      ["Vaal Pact", "Grants Skill: Life Remnants", "works", no],
      ["Chaos Inoculation", "Grants Skill: Life Remnants", "works", open],
      ["Zealot's Oath", "Grants Skill: Life Remnants", "works", "works"],
      ["Zealot's Oath", "Grants Skill: Meditate", "works", no],
      ["Eldritch Battery", "Grants Skill: Navira's Well", "works", no],
      ["Conduit", "Grants Skill: Abyssal Apparition", "works", no],
      ["Chaos Inoculation", "Grants Skill: Blood Reservoir", "works", open],
      ["Chaos Inoculation", "Grants Skill: Encase in Jade", "works", open],
      ["Blood Magic", "Grants Skill: Pyromantic Pact", "works", no],
      ["Blood Magic", "Grants Skill: Explosive Concoction", "works", open],
      ["Avatar of Fire", "Grants Skill: Archon of Chayula", "works", no],
      ["Avatar of Fire", "Grants Skill: Blood of the Arena", "works", no],
      ["Resolute Technique", "Grants Skill: Hollow Resonance", "works", no],
      ["Eldritch Battery", "Grants Skill: Covenant of K'Tash", "works", open],
      // L3: Dominate has a second duration that is not the Curse.
      ["Incessant Cacophony", "40% increased Curse Duration", "works", no, build(idOf("Despair"), null)],
      ["Incessant Cacophony", "Your Curses have 20% increased Effect if 50% of Curse Duration expired", "works sometimes", no, build(idOf("Despair"), null)],
      ["Incessant Cacophony", "4% increased Skill Effect Duration", "works", no, build(idOf("Despair"), null)],
      ["Incessant Cacophony", "40% increased Curse Duration", "works", no, build(idOf("Dominate"), null)],
      ["Incessant Cacophony", "Your Curses have 20% increased Effect if 50% of Curse Duration expired", "works sometimes", no, build(idOf("Dominate"), null)],
      ["Incessant Cacophony", "4% increased Skill Effect Duration", "works", open, build(idOf("Dominate"), null)],
      ["Incessant Cacophony", "10% increased Curse Magnitudes", "works", "works", build(idOf("Despair"), null)],
      // L4.
      ["Mind Over Matter", "4% of Damage is taken from Mana before Life", "works", no],
      ["Mind Over Matter", "100% of Elemental Damage is taken from Mana before Life", "works", no],
      ["Mind Over Matter", "2% of Damage is taken from Mana before Life if you've\nused a Mana Flask in the past 8 seconds", "works sometimes", no],
      ["Mind Over Matter", "Hit damage is taken from Mana before Life if your current Mana is higher than your current Life", "works", no],
      ["Mind Over Matter", "+20 to maximum Mana", "works", "works"],
      // L6: a Totem that fires is not you.
      ["Cannons, Ready!", "16% increased Totem Life", "works sometimes", "works sometimes", build(idOf("Shockwave Totem"), null, { otherSkills: [idOf("Lightning Arrow")] })],
      ["Cannons, Ready!", "15% increased Totem Damage", "works", "works sometimes", build(idOf("Shockwave Totem"), null, { otherSkills: [idOf("Lightning Arrow")] })],
      ["Cannons, Ready!", "16% increased Totem Life", "works sometimes", open, build(idOf("Shockwave Totem"), null)],
      ["Cannons, Ready!", "15% increased Totem Damage", "works", open, build(idOf("Shockwave Totem"), null)],
      ["Cannons, Ready!", "8% increased Physical Damage", "works", open, build(idOf("Shockwave Totem"), null)],
      ["Cannons, Ready!", "16% increased Totem Life", "works sometimes", open, build(idOf("Siege Ballista"), null)],
      ["Cannons, Ready!", "15% increased Totem Damage", "works", open, build(idOf("Siege Ballista"), null)],
      ["Cannons, Ready!", "8% increased Physical Damage", "works", open, build(idOf("Siege Ballista"), null)],
      ["Cannons, Ready!", "Your Totems apply Ravenous on Hit for 8 seconds", "possible", open, build(idOf("Shockwave Totem"), null)],
      ["Cannons, Ready!", "Trigger Ancestral Spirits when you Summon a Totem", "works sometimes", "works sometimes", build(idOf("Shockwave Totem"), null)],
      ["Cannons, Ready!", "+10% to Cold Resistance while you have a Totem", "works sometimes", "works sometimes", build(idOf("Shockwave Totem"), null)],
      // L7: the protection needs a Normal Body Armour, a Helmet or the colour of the Support Gems.
      ["Heatproofing", "25% reduced Ignite Duration on you", "works", open],
      ["Heatproofing", "Immune to Poison", "works", open],
      ["Heatproofing", "Damaging Ailments Cannot Be inflicted on you while you already have one", "works", open],
      ["Internal Layer", "Cannot be Critically Hit while Parrying", "possible", open],
      ["Heatproofing", "25% reduced Shock duration on you", "works", "works"],
      ["Crystallised Immunities", "25% reduced Shock duration on you", "works", open],
      ["Crystallised Immunities", "30% reduced Magnitude of Ignite on you", "works", open],
      ["Internal Layer", "Hits against you have 15% reduced Critical Damage Bonus", "works", open],
      ["Internal Layer", "Enemy Critical Hit Chance against you is Unlucky", "works", open],
      ["Gem Studded", "Hits against you have 15% reduced Critical Damage Bonus", "works", open],
      ["Tolerant Equipment", "Remove Bleeding on you when you use a Life Flask", "works sometimes", open],
      ["Chaos Inoculation", "Immune to Bleeding while affected by an Archon Buff", "possible", no],
      // L8.
      ["Conduit", REVIEWED_NODES.find(({ name }) => name === "Resonance")!.text, "possible", open, build(idOf("Ice Strike"), null)],
      // L10 and the other lines that give all of something. The node still gives its own state.
      ["Constant Gale", "5% chance to Gain Arcane Surge when you deal a Critical Hit", "works sometimes", no],
      ["Constant Gale", "8% increased effect of Arcane Surge on you", "possible", "works"],
      ["Pitiless Killer", "Culling Strike against Enemies you Mark", "works sometimes", no, build(idOf("Boneshatter"), null, { otherSkills: [idOf("Sniper's Mark")] })],
      ["Pitiless Killer", "5% increased Culling Strike Threshold", "possible", "works", build(idOf("Boneshatter"), null)],
      ["The Lesser Harm", "20% chance for Damage of Enemies Hitting you to be Unlucky", "works", no],
      ["Vaal Pact", "Life Leech effects are not removed when Unreserved Life is Filled", "possible", no, build(idOf("Boneshatter"), null)],
      ["Vaal Pact", "Arcane Surge grants more Life Regeneration Rate instead of Mana Regeneration Rate", "possible", no],
      ["Shaper of Storms", "Chaos Damage from Hits also Contributes to Shock Chance", "works", no, build(idOf("Chaos Bolt"), null)],
      ["Imploding Impacts", "Fully Broken Armour you inflict also increases Fire Damage Taken from Hits", "possible", no, build(idOf("Boneshatter"), null)],
      ["Warcaller's Bellow", "18% increased Warcry Cooldown Recovery Rate", "works", no, build(idOf("Infernal Cry"), null)],
    ];
    expect(cases.map(([name, sample, , , one = spark]) => [name, sample, ...answerFor(name, one, sample)])).toEqual(cases.map(([name, sample, before, after]) => [name, sample, before, after]));
  });

  it("third review, L5: with Indomitable Will, a line about a threshold from Energy Shield is about Mana", () => {
    const lines = ["Add 8% of maximum Energy Shield to your Stun Threshold", "Add 8% of maximum Energy Shield to your Ailment Threshold", "Add 50% of maximum Energy Shield to your Freeze Threshold"].map((sample) => all.find(([text]) => textForm(text) === textForm(sample))![0]);
    const answers = (...names: string[]) => { const { line } = matchTree(effects, nodes, build(SPARK, "Wand"), new Set(names.map((name) => named(name).id))); return lines.map((text) => line(text).answer); };
    expect(answers("Indomitable Will")).toEqual(["works", "works", "works"]);
    expect(answers("Blood Magic")).toEqual(["works", "works", "works"]);
    expect(answers("Indomitable Will", "Blood Magic")).toEqual(["does not work", "does not work", "works"]);
    // Eldritch Battery changes the Energy Shield. The two lines do not use it any more with Indomitable Will.
    expect(answers("Eldritch Battery")).toEqual(["not known", "not known", "not known"]);
    expect(answers("Indomitable Will", "Eldritch Battery")).toEqual(["works", "works", "not known"]);
  });

  // Full review, M1, M2 and N1: a locked node makes one resource of another one, and a second locked node takes the new one away.
  it("full review: a line about a changed resource gets its answer from the new resource", () => {
    // "Eternal Life" is a node of an ascendancy.
    const every = tree.nodes.flatMap((node) => [node, ...(node.options ?? [])]);
    const answers = (samples: readonly string[], ...names: string[]) => {
      const { line } = matchTree(effects, tree.nodes, build(SPARK, "Wand", { mainDefence: "Energy Shield", secondDefence: "Evasion" }), new Set(names.map((name) => every.find((node) => node.name === name && node.stats.length > 0)!.id)));
      return samples.map((sample) => line(all.find(([text]) => textForm(text) === textForm(sample))![0]));
    };
    const only = (samples: readonly string[], ...names: string[]) => answers(samples, ...names).map(({ answer }) => answer);
    const [no, open] = ["does not work", "not known"];

    const recharge = ["4% faster start of Energy Shield Recharge", "15% increased Energy Shield Recharge Rate", "10% faster start of Energy Shield Recharge when not on Full Life"];
    expect(only(recharge)).toEqual(["works", "works", "works sometimes"]);
    expect(only(recharge, "Vaal Pact")).toEqual(["works", "works", "works sometimes"]);
    expect(only(recharge, "Eternal Youth")).toEqual(["works", "works", "works sometimes"]);
    expect(only(recharge, "Eternal Youth", "Vaal Pact")).toEqual([no, no, no]);
    expect(only(recharge, "Eternal Youth", "Chaos Inoculation")).toEqual([open, open, no]);
    expect(only(recharge, "Eternal Youth", "Eternal Life")).toEqual([open, open, open]);
    // These nodes stop only the Recharge of the Energy Shield. The Life still Recharges.
    for (const name of ["Zealot's Oath", "Scarred Faith", "Eldritch Battery"]) {
      expect([name, ...only(recharge, name)]).toEqual([name, no, no, no]);
      expect([name, ...only(recharge, name, "Eternal Youth")]).toEqual([name, "works", "works", "works sometimes"]);
    }
    expect(answers(recharge, "Eternal Youth", "Vaal Pact")[0]!.reason).toBe("It is about the Energy Shield Recharge. The locked node Eternal Youth makes it about Life recovery that is not Leech, but the locked node Vaal Pact takes this away.");
    expect(answers(recharge, "Eternal Youth", "Chaos Inoculation")[0]!.reason).toBe("It is about the Energy Shield Recharge. The locked node Eternal Youth makes it about Life recovery that is not Leech. The locked node Chaos Inoculation changes this. It is not known if this line still helps the build.");
    // N1: the line helps Life, and not the Energy Shield as a defence.
    expect(answers(recharge)[0]).toMatchObject({ reason: "You selected Energy Shield as a defence.", subjects: ["main defence"] });
    expect(answers(recharge, "Eternal Youth")[0]).toMatchObject({ reason: "It is about the Energy Shield Recharge. The locked node Eternal Youth makes it about Life recovery that is not Leech.", subjects: ["general"] });

    // A base value becomes Mana. The next test has the percentages.
    const shield = ["+5 to maximum Energy Shield", "+1 to Maximum Energy Shield per 8 Maximum Life"];
    const other = ["3% increased maximum Life, Mana and Energy Shield", "10% increased Armour, Evasion and Energy Shield", "+2 to Armour per 1 Item Energy Shield on Equipped Boots"];
    for (const names of [[], ["Eldritch Battery"], ["Blood Magic"]]) expect([names, ...only([...shield, ...other], ...names)]).toEqual([names, ...[...shield, ...other].map(() => "works")]);
    expect(only(shield, "Eldritch Battery", "Blood Magic")).toEqual(shield.map(() => no));
    expect(only(other, "Eldritch Battery", "Blood Magic")).toEqual(other.map(() => "works"));
    expect(answers(shield, "Eldritch Battery", "Blood Magic")[0]!.reason).toBe("It is about Energy Shield. The locked node Eldritch Battery makes it about Mana, but the locked node Blood Magic takes this away.");
    // No source tells if the Energy Shield from a conversion of Life can become Mana. So it is also not known if Blood Magic takes it away.
    const fromLife = ["4% of Maximum Life Converted to Energy Shield"];
    expect([[], ["Blood Magic"], ["Eldritch Battery"], ["Eldritch Battery", "Blood Magic"]].map((names) => only(fromLife, ...names)[0])).toEqual(["works", "works", open, open]);
    // The parts of the combined lines that stay are the only ones in the reason.
    for (const { reason, subjects } of answers(other.slice(0, 2), "Eldritch Battery", "Blood Magic")) { expect(reason).not.toMatch(/You selected Energy Shield|Mana/); expect(subjects).not.toContain("main defence"); }
  });

  // Point P1 of the full review. A full conversion moves the base value, and only the percentages of the new value apply (VERIFIED DATA: the keyword StatConversion).
  it("P1: a percentage of a fully converted value does nothing, and its base value and the new value stay", () => {
    const answers = (names: readonly string[], samples: readonly string[]) => {
      const { line } = matchTree(effects, tree.nodes, build(SPARK, "Wand", { mainDefence: "Energy Shield", secondDefence: "Evasion" }), new Set(names.map((name) => named(name).id)));
      return samples.map((sample) => line(all.find(([text]) => textForm(text) === textForm(sample))![0]));
    };
    const cases: [names: string[], nothing: string[], stays: string[]][] = [
      [["Eldritch Battery"], ["18% increased maximum Energy Shield", "70% increased Energy Shield from Equipped Helmet"], [
        "+5 to maximum Energy Shield", "+1 to Maximum Energy Shield per 8 Maximum Life", "3% increased maximum Mana", "3% increased maximum Life, Mana and Energy Shield",
        "10% increased Armour, Evasion and Energy Shield", "15% increased Evasion Rating", "+2 to Armour per 1 Item Energy Shield on Equipped Boots",
      ]],
      [["Eldritch Battery", "Blood Magic"], ["18% increased maximum Energy Shield", "70% increased Energy Shield from Equipped Helmet"], ["10% increased Armour, Evasion and Energy Shield"]],
      [["Iron Reflexes"], ["15% increased Evasion Rating", "20% increased Evasion Rating if you have been Hit Recently", "15% increased Evasion Rating while Parrying", "Evasion Rating from Equipped Helmet, Gloves and Boots is doubled"], [
        "+20 to Evasion Rating", "15% increased Armour", "15% increased Armour and Evasion Rating", "10% increased Armour, Evasion and Energy Shield", "18% increased maximum Energy Shield",
      ]],
      [["Blood Magic"], ["10% increased Mana Cost Efficiency"], ["10% increased Cost Efficiency", "18% increased maximum Energy Shield"]],
    ];
    for (const [names, nothing, stays] of cases) {
      const before = answers([], [...nothing, ...stays]).map(({ answer }) => answer);
      expect(before.slice(0, nothing.length)).not.toContain("does not work");
      expect([names, ...answers(names, [...nothing, ...stays]).map(({ answer }) => answer)]).toEqual([names, ...nothing.map(() => "does not work"), ...before.slice(nothing.length)]);
    }
    const reason = (name: string, sample: string) => answers([name], [sample])[0]!.reason;
    expect(reason("Eldritch Battery", "18% increased maximum Energy Shield")).toBe("The locked node Eldritch Battery changes all Energy Shield to Mana. A percentage of Energy Shield then does nothing.");
    expect(reason("Iron Reflexes", "15% increased Evasion Rating")).toBe("The locked node Iron Reflexes changes all Evasion to Armour. A percentage of Evasion then does nothing.");
    expect(reason("Iron Reflexes", "+20 to Evasion Rating")).toBe("It is about Evasion. The locked node Iron Reflexes makes it about Armour. It is about Armour. You did not select it as a defence.");
    // A lower percentage does no harm and gives no help, so it has no warning.
    for (const [name, samples] of [["Eldritch Battery", ["10% reduced maximum Energy Shield"]], ["Iron Reflexes", ["20% less Evasion Rating", "20% reduced Evasion Rating if you have been Hit Recently", "Evasion Rating from Equipped Body Armour is halved"]]] as const) {
      for (const { warning } of answers([], samples)) expect(warning).toBe("This line makes the build worse.");
      for (const { answer, warning } of answers([name], samples)) expect([answer, warning]).toEqual(["does not work", undefined]);
    }
  });

  it("P1: only three nodes convert a full value, and each line that changes the amount of such a value tells how", () => {
    const own = Object.entries(effects.texts).flatMap(([text, { effects: some }]) => some.map((effect) => ({ text, effect })));
    expect(own.flatMap(({ effect: { full = [] } }) => full.map(({ from, to }) => `${from}>${to}`)).sort()).toEqual(["energy-shield>mana", "evasion>armour", "mana-cost>life-cost"]);
    // The other lines about these values do not change the amount: they convert or recover it, use it, or change the chance to Evade.
    const open = own.filter(({ text, effect: { topic, amount } }) => ["energy-shield", "evasion", "mana-cost"].includes(topic) && amount === undefined && !text.includes("\n")).map(({ text }) => textForm(text));
    expect([...new Set(open)].sort()).toEqual([
      "#% of Damage taken bypasses Energy Shield",
      "#% of Evasion Rating also grants Elemental Damage reduction",
      "#% of Maximum Life Converted to Energy Shield",
      "#% of Skill Mana Costs Converted to Life Costs",
      "#% of Skill Mana costs Converted to Life Costs if you've used a Life Flask in the past # seconds",
      "#% of Spell Mana Cost Converted to Life Cost",
      "Converts all Evasion Rating to Armour",
      "Gain # Energy Shield when you Block",
      "Maximum Chance to Evade is #%",
      "Physical Damage Reduction from Armour is based on your combined Armour and Evasion Rating",
      "Skills gain a Base Life Cost equal to Base Mana Cost",
    ]);
  });

  it("full review: no locked node changes the new subject of a different one again", () => {
    const changes = tree.nodes.flatMap(({ stats }) => stats.flatMap((text) => effects.texts[text]!.effects.flatMap(({ replaces = [], full = [] }) => [...replaces, ...full])));
    expect([...new Set(changes.map(({ from, to }) => `${from}>${to}`))].sort()).toEqual(["energy-shield-recharge>life-recovery", "energy-shield-threshold>mana", "energy-shield>mana", "evasion>armour", "mana-cost>life-cost"]);
    expect(changes.filter(({ to }) => changes.some(({ from }) => from === to))).toEqual([]);
  });

  it("L11: extra damage does not work for a skill that deals damage only over time", () => {
    const gains = all.filter(([text]) => /^(?:Gain|Spells Gain|Attacks Gain) \d+% of (?:\w+ )?damage as extra (?:\w+ )?damage(?: of a random element)?$/i.test(text)).map(([text]) => text);
    expect(new Set(gains.map(textForm)).size).toBe(16);
    const works = (one: TreeBuild) => gains.filter((text) => match(one).line(text).answer === "works").length;
    for (const name of ["Blood Boil", "Profane Ritual", "Contagion", "Vaal Standard", "Blood Reservoir", "Soul Extraction", "Tornado", "Blood Pool"]) expect([name, works(build(idOf(name), null))]).toEqual([name, 0]);
    const text = gains.find((one) => /^Gain \d+% of Damage as Extra Fire Damage$/.test(one))!;
    expect(match(build(idOf("Contagion"), null)).line(text)).toMatchObject({ answer: "does not work", reason: "Contagion deals this damage only over time, and damage over time cannot benefit from damage Gain." });
    // Essence Drain also hits.
    expect(match(build(idOf("Essence Drain"), null)).line(text).answer).toBe("works");
    expect(match(build(idOf("Contagion"), null, { otherSkills: [idOf("Essence Drain")] })).line(text)).toMatchObject({ answer: "works", subjects: ["additional skill"] });
    // The Attack of a Trap does not have the type "Hit". The explosion has it, so the line still works.
    expect(match(build(idOf("Fire Trap"), null)).line(text)).toMatchObject({ answer: "works", reason: "Fire Trap deals damage." });
  });

  it("third review: no node takes away the state that it gives", () => {
    const every = tree.nodes.flatMap((node) => [node, ...(node.options ?? [])]);
    const wrong = every.filter(({ stats }) => {
      const own = stats.flatMap((text) => effects.texts[text]!.effects);
      const gone = new Set<string>(own.flatMap(({ removes }) => [...(removes?.no.topics ?? []), ...(removes?.unsure.topics ?? [])]));
      return own.some(({ gives, topic, about = [] }) => gives !== undefined && [topic, ...about].some((subject) => gone.has(subject)));
    });
    expect(wrong.map(({ name }) => name)).toEqual([]);
  });

  it("second review, A: Hollow Palm Technique does not work for a skill that cannot use a Quarterstaff", () => {
    const answers = (name: string) => [null, "Unarmed"].map((main) => lines(build(idOf(name), main), "Hollow Palm Technique")[0]!);
    expect(answers("Boneshatter").map(({ answer }) => answer)).toEqual(["does not work", "does not work"]);
    expect(answers("Boneshatter")[0]!.reason).toBe("Boneshatter cannot use a Quarterstaff.");
    expect(answers("Ice Strike").map(({ answer }) => answer)).toEqual(["possible", "works"]);
  });

  it("second review, B: Embrace the Night takes Spirit away, and a skill with a reservation is not known", () => {
    const one = build(idOf("Skeletal Warrior"), null);
    const [free, now] = [match(one), locked(one, "Embrace the Night")];
    const of = (form: RegExp) => { const [text] = all.find(([other]) => form.test(other))!; return [free.line(text).answer, now.line(text).answer]; };
    expect(of(/^\+\d+ to Spirit$/)).toEqual(["works", "does not work"]);
    expect(of(/^\d+% increased Spirit$/)).toEqual(["works", "does not work"]);
    expect(of(/^\d+% increased Spirit Reservation Efficiency of Skills$/)).toEqual(["works", "not known"]);
    expect(of(/^Minions deal \d+% increased Damage$/)).toEqual(["works", "not known"]);
    // Spark reserves nothing.
    const damage = "10% increased Spell Damage";
    expect(locked(build(SPARK, "Wand"), "Embrace the Night").line(damage)).toEqual(match(build(SPARK, "Wand")).line(damage));
  });

  it("second review, D: The Storm Lord makes the chance to Shock not known and the Magnitude stays", () => {
    const storm = tree.nodes.find(({ name }) => name === "The Storm Lord")!;
    const every = [...nodes.filter(({ id }) => id !== storm.id), storm];
    const answers = (skill: string) => { const { line } = matchTree(effects, every, build(skill, null), new Set([storm.id])); return ["30% increased chance to Shock", "30% increased Magnitude of Shock you inflict"].map((sample) => line(all.find(([text]) => textForm(text) === textForm(sample))![0]).answer); };
    expect(answers(SPARK)).toEqual(["not known", "works"]);
    // No skill of the data has a chance to Shock from a different source. match.test.ts has a made-up one.
    expect(matchTree(effects, every, build(SPARK, null)).line(all.find(([text]) => /^\d+% increased chance to Shock$/.test(text))![0]).answer).toBe("works");
  });

  it("second review, G: a second use by a different locked node makes a removal not known", () => {
    const text = "10% increased Mana Regeneration Rate";
    const one = build(idOf("Boneshatter"), null);
    const wellspring = tree.nodes.flatMap((node) => [node, ...(node.options ?? [])]).find(({ name }) => name === "Furious Wellspring")!;
    const every = [...nodes, ...tree.nodes.filter(({ id, options }) => (id === wellspring.id || options?.some((option) => option.id === wellspring.id)) && nodes.every((node) => node.id !== id))];
    const answers = (...ids: number[]) => matchTree(effects, every, one, new Set(ids)).line(text);
    expect(answers(named("Blood Magic").id).answer).toBe("does not work");
    expect(answers(named("Blood Magic").id, wellspring.id)).toMatchObject({ answer: "not known" });
    expect(answers(named("Blood Magic").id, wellspring.id).reason).toContain("change this. It is not known if this line still helps the build.");
  });

  it("second review, H: a support that needs spent Mana is not a way with Blood Magic", () => {
    const supports = (match: ReturnType<typeof matchTree>) => match.state("AffectedByArcaneSurge").ways.filter(({ kind }) => kind === "support").map(({ name }) => name);
    const one = build(SPARK, "Wand");
    expect([supports(match(one)), supports(locked(one, "Blood Magic"))]).toEqual([["Arcane Surge"], []]);
  });

  it("second review, H: a locked node can take the need of a support or of a unique item away", () => {
    const cases = [["Blood Magic", "LowLife", "Serpent's Lesson"], ["Vaal Pact", "HaveRecoup", "Unyielding", "Boneshatter"], ["Chaos Inoculation", "HaveThorns", "Cat O' Nine Tails"], ["Avatar of Fire", "enemy:Frozen", "Cold Attunement"], ["Iron Reflexes", "HaveDeflection", "Quatl's Molt"]] as const;
    const of = (skill = "Spark") => build(idOf(skill), null);
    const has = (found: ReturnType<typeof matchTree>, state: string, name: string) => found.state(state).ways.some((way) => way.name === name);
    expect(cases.map(([node, state, name, skill]) => [name, has(match(of(skill)), state, name), has(locked(of(skill), node), state, name)])).toEqual(cases.map(([, , name]) => [name, true, false]));
  });

  it("second review, I: no locked node makes the state of an enemy always true", () => {
    const every = tree.nodes.flatMap((node) => [node, ...(node.options ?? [])]);
    const givers = every.flatMap(({ id, stats }) => stats.flatMap((text) => effects.texts[text]!.effects.flatMap(({ gives = [] }) => gives.filter((state) => state.startsWith("enemy:")).map((state) => ({ id, state })))));
    expect(givers.length).toBeGreaterThan(10);
    const found = givers.map(({ id, state }) => matchTree(effects, tree.nodes, build(SPARK, "Wand"), new Set([id])).state(state).answer);
    expect(found).toContain("works sometimes");
    expect(found).not.toContain("works");
  });

  it("decision 22: the reading separates the Recharge, the Mana and the damage of an ailment", () => {
    const topics = (form: RegExp) => new Set(readings(form).flat().map(({ topic }) => topic));
    const without = (form: RegExp, test: (effect: TreeEffect) => boolean) => all.filter(([text, { effects: found }]) => form.test(text) && !found.some(test)).map(([text]) => text);
    expect([...topics(/^(?!Enemies).*Energy Shield Recharge (Rate|Delay)|start of Energy Shield Recharge|interrupt Recharge/i)]).toEqual(["energy-shield-recharge"]);
    // A text about Mana has the topic, or it is about the cost, a Mana Flask, Low Mana, or it only names a modifier of the Mana.
    const onlyNames = /Mana Costs? Converted|Mana Cost|Mana Flask|Low Mana|Full Mana|spending|Rage Regeneration|instead of Mana Regeneration/i;
    expect(without(/\bMana\b/, ({ topic, about = [] }) => topic === "mana" || about.includes("mana") || about.includes("mana-flasks")).filter((text) => !onlyNames.test(text))).toEqual([]);
    expect(without(/\bMana Cost/, ({ topic }) => topic === "mana-cost").filter((text) => !text.startsWith("You have no Mana"))).toEqual([]);
    expect(without(/(Magnitude of (Poison|Ignite|Bleeding|Damaging Ailments) you inflict|(Ignite|Bleeding) Magnitude$|deal(s)? damage \d+% faster|Aggravate)/i, ({ about = [] }) => about.includes("damage-over-time"))).toEqual([]);
  });

  it("full review, S1: no reason shows a raw name with {0}", () => {
    const raw = Object.values(effects.skills).filter(({ name }) => name.includes("{0}"));
    expect(raw.map(({ name }) => name).sort()).toEqual(["Companion: {0}", "Soul Crystal: {0}", "Spectre: {0}"]);
    for (const { id, name } of raw) {
      const shown = name.replace(": {0}", "");
      const reasons = [[], ["Embrace the Night"], ["Avatar of Fire"], ["Resolute Technique"], ["Conduit"]].flatMap((names) => ["Wand", null].flatMap((main) => {
        const { line, state, suggestion } = matchTree(effects, nodes, build(id, main), new Set(names.map((one) => named(one).id)));
        return [...all.map(([text]) => line(text).reason), ...Object.keys(STATES).map((one) => state(one).reason), suggestion?.reason ?? ""];
      }));
      expect(reasons.filter((reason) => reason.includes("{0}")).slice(0, 3)).toEqual([]);
      expect(reasons.some((reason) => reason.includes(`${shown} `))).toBe(true);
    }
  });

  it("decision 21: no way shows a raw name with {0}", () => {
    // The first build has the names in supports of its skill, and the second build has them in the skills to add.
    const matches = [match(build(idOf("Companion: {0}"), null)), match(build(SPARK, null, { candidates: Object.keys(effects.skills) }))];
    const ways = matches.flatMap(({ line }) => all.flatMap(([text]) => line(text).groups.flatMap((group) => group.ways)));
    expect(ways.filter(({ text }) => text.includes("{0}"))).toEqual([]);
    expect(ways.some(({ name, text }) => name === "Spectre: {0}" && text.startsWith("Add the skill Spectre."))).toBe(true);
    expect(ways.some(({ kind, text }) => kind === "support" && text.includes(" on Companion"))).toBe(true);
  });

  it("decision 22: a node that allows a different pair of items says that the weapon check does not use it yet", () => {
    for (const [name, main] of [["Giant's Blood", "Two Hand Sword"], ["Lord of the Wilds", "Talisman"], ["Arcane Archery", "Bow"]] as const) expect(lines(build(SPARK, main), name)[0]!.reason, name).toContain("The weapon check of this project does not use this node yet.");
    expect(readings(/^Instruments of Power|equip a .*Staff/i).flat().some(({ topic }) => topic === "weapon-pair")).toBe(true);
  });

  it("the small corrections: the conditions of the game texts are in the readings", () => {
    const has = (form: RegExp) => readings(form)[0]![0]!;
    expect(has(/trigger Abyssal Apparition/).needs).toContainEqual(parseEffects("other [Spell]")[0]!.needs[0]);
    expect(has(/do not already consume Power Charges/).needs).toContainEqual(parseEffects("other [!SkillConsumesPowerChargesOnUse]")[0]!.needs[0]);
    expect(has(/^Deflecting grants a Frenzy Charge/).states).toContainEqual(parseEffects("other {HaveDeflection}")[0]!.states[0]);
    for (const form of [/Damage with Hits against Enemies affected by Elemental Ailments/, /Duration of Elemental Ailments on Enemies/, /Elemental Ailment Application/, /for each type of Elemental Ailment/, /Enemies affected by an Elemental Ailment/]) expect(readings(form).every((found) => found.some(({ states }) => states.some(({ any }) => any.includes("enemy:Electrocuted")))), String(form)).toBe(true);
  });

  it("the small corrections: one Herald, a support that is perhaps not possible, and a Quiver", () => {
    const { line } = match(build(SPARK, "Wand", { otherSkills: [idOf("Herald of Thunder")] }));
    expect([line("40% increased Lightning Damage while affected by Herald of Thunder").answer, line("12% increased Damage while affected by a Herald").answer]).toEqual(["works", "works"]);
    expect(match(build(idOf("Raise Zombie"), null)).state("Ambushing").ways.find(({ name }) => name === "Dark Torture")!.text).toContain("It is not known if this support can support Raise Zombie");
    const quiver = "20% increased bonuses gained from Equipped Quiver";
    expect([idOf("Gas Arrow"), idOf("Boneshatter")].map((id) => match(build(id, null)).line(quiver).answer)).toEqual(["possible", "not known"]);
  });

  it("check 17: Tawhoa's Cultivation names real Totem skills in the order of the caller, and unique items are last", () => {
    const [spell, dark] = [idOf("Spell Totem"), idOf("Dark Effigy")];
    const ways = (more: Partial<TreeBuild>) => { const [line] = lines(build(SPARK, "Wand", more), "Tawhoa's Cultivation"); return { answer: line!.answer, names: waysOf(line!).map(({ name }) => name), ways: waysOf(line!) }; };
    const every = Object.keys(effects.skills);
    // The caller puts a skill with the preference first. A skill that needs other weapons is still after it.
    const found = ways({ candidates: [idOf("Shockwave Totem"), dark, spell], skillPreferences: { [dark]: "AoE" } });
    expect([found.answer, found.names]).toEqual(["possible", ["Dark Effigy", "Spell Totem", "Shockwave Totem"]]);
    expect(found.ways.map(({ preference, otherWeapons }) => [preference, otherWeapons])).toEqual([["AoE", undefined], [undefined, undefined], [undefined, true]]);
    expect(ways({ candidates: [spell, dark] }).names).toEqual(["Spell Totem", "Dark Effigy"]);
    // The caller leaves a "Never use" skill out.
    expect(ways({ candidates: every.filter((id) => id !== dark) }).names).not.toContain("Dark Effigy");
    expect(ways({ candidates: every }).ways.every(({ kind, skill }) => kind === "skill" && effects.skills[skill!]!.parts.some(({ types }) => types.includes("SummonsTotem")))).toBe(true);
    const { line } = match(build(SPARK, "Wand", { candidates: every }));
    // A skill of the build is first. A way that needs one more state is after the ways that need nothing more, and before the unique items.
    const kinds = all.map(([text]) => line(text)).flatMap(({ groups }) => groups.map((group) => group.ways.map(({ kind, also, inBuild }) => inBuild ? 0 : ({ tree: 0, support: 1, skill: 2, equipment: 3, choice: 3, unique: 20 })[kind] + (also === undefined || kind === "unique" ? 0 : 10))));
    expect(kinds.some((order) => order.some((kind) => kind >= 10 && kind < 20) && order[0]! < 10)).toBe(true);
    expect(kinds.filter((order) => order.some((kind, place) => place > 0 && kind < order[place - 1]!))).toEqual([]);
  });

  const shadow = [...passiveTree(tree, "Shadow", "Shadow2").nodes.values()];
  const names = Object.keys(effects.texts);
  const answersOf = (text: string, builds: readonly (readonly string[])[], locks: ReadonlySet<number> = new Set()): (string | null)[] => builds.map(([main, ...others]) =>
    matchTree(effects, shadow, build(idOf(main!), null, { otherSkills: others.map(idOf), candidates: Object.keys(effects.skills) }), locks).line(text).answer);

  it("X1: a line about Detonators helps a skill that a Detonator detonates, and not a skill with a Detonation Time", () => {
    const text = "Skills detonated by Detonators deal 20% more Damage";
    expect(answersOf(text, [["Frost Bomb"], ["Frost Bomb", "Explosive Shot"], ["Earthquake"], ["Escape Shot"], ["Toxic Growth"], ["Fireball"]])).toEqual(Array(6).fill("does not work"));
    // Without a Detonator in the build it is only possible.
    expect(answersOf(text, [["Gas Arrow"], ["Rapid Assault"], ["Gas Grenade"]])).toEqual(["possible", "possible", "possible"]);
    expect(answersOf(text, [["Gas Arrow", "Detonating Arrow"], ["Poison Trap", "Fire Trap"], ["Decompose", "Detonate Dead"]])).toEqual(["works sometimes", "works sometimes", "works sometimes"]);
    // The cloud of Acidic Concoction also needs a Poisoned enemy. The text of Oil Barrage does not settle it.
    expect(answersOf(text, [["Acidic Concoction", "Explosive Shot"], ["Oil Barrage"]])).toEqual(["possible", "not known"]);
    // A Grenade and a Trap need a support.
    const ways = (main: string) => waysOf(matchTree(effects, shadow, build(idOf(main), null, { candidates: Object.keys(effects.skills) })).line(text)).filter(({ kind }) => kind === "support").map(({ name }) => name);
    expect([ways("Voltaic Grenade"), ways("Fire Trap"), ways("Gas Grenade"), ways("Frost Bomb")]).toEqual([["Planned Fuse"], ["Calculated Traps"], [], []]);
  });

  it("X1: with Leave No Trace, an Area Fire skill of the build is the Detonator", () => {
    const lock = shadow.find(({ stats }) => stats.includes("Non-Persistent Area Fire Skills are Detonators"))!;
    const locks = new Set([lock.id]);
    expect(answersOf("Skills detonated by Detonators deal 20% more Damage", [["Gas Arrow", "Fireball"], ["Frost Bomb", "Fireball"]], locks)).toEqual(["works", "does not work"]);
    expect(answersOf("Detonator skills have 10% increased Area of Effect", [["Fireball"], ["Frost Bomb"], ["Explosive Shot"]], locks)).toEqual(["works", "does not work", "works"]);
    expect(answersOf("Detonator skills have 10% increased Area of Effect", [["Fireball"], ["Frost Bomb"]])).toEqual(["possible", "does not work"]);
  });

  it("the audit: an Invocation Spell needs an Invocation, and the lines of Tame Beast need Tame Beast", () => {
    const invoked = "Invocation Spells have 20% increased Critical Damage Bonus";
    expect(answersOf(invoked, [["Fireball"], ["Firestorm"], ["Fireball", "Spellslinger"], ["Ice Strike", "Spellslinger"]])).toEqual(["possible", "possible", "works sometimes", "does not work"]);
    expect(answersOf("Invocated Spells deal 15% increased Damage", [["Fireball"], ["Fireball", "Elemental Invocation"], ["Ice Strike"]])).toEqual(["possible", "works sometimes", "does not work"]);
    for (const text of names.filter((one) => /Tame Beast|Unique Tamed Beasts/.test(one))) expect(answersOf(text, [["Tame Beast"], ["Manifest Weapon"]]), text).toEqual(["works", "does not work"]);
  });

  it("the audit: a skill that inflicts Decay or uses a Charge without the type of the data gets the line", () => {
    expect(answersOf("17% increased Decay inflicted", [["Herald of Chayula"], ["Fireball"]])).toEqual(["works", "does not work"]);
    expect(answersOf("Skills have 10% chance to not remove Charges but still count as consuming them", [["Ferocious Roar"], ["Crater"], ["Moonbeams"], ["Fireball"]])).toEqual(["works", "works", "works", "does not work"]);
  });

  const on = (main: string, ...rest: string[]) => [main, ...rest] as const;

  it("X5: a line for one element of Infusions helps only a skill that makes or uses this element", () => {
    const of = (element: string, ...mains: string[]) => answersOf(`+1 to maximum ${element} Infusions`, mains.map((main) => on(main)));
    expect(of("Fire", "Fireball", "Living Bomb", "Firestorm", "Siphon Elements", "Spark", "Arc", "Ice Nova")).toEqual(["works", "works", "works", "works", "does not work", "does not work", "does not work"]);
    expect(of("Cold", "Spark", "Frost Bomb", "Firestorm", "Fireball", "Arc")).toEqual(["works", "works", "works", "does not work", "does not work"]);
    expect(of("Lightning", "Arc", "Ember Fusillade", "Flame Wall", "Comet", "Spark")).toEqual(["works", "works", "works", "does not work", "does not work"]);
    // The text of Snap has no element, and the text of a Verisium Infusion does not settle it.
    for (const element of ["Fire", "Cold", "Lightning"]) expect(of(element, "Snap", "Skyfall", "Powered by Verisium"), element).toEqual(["not known", "not known", "not known"]);
    // With Elemental Equilibrium, a skill that makes Cold Infusions makes Fire Infusions. A skill that only uses an Infusion does not change.
    const equilibrium = new Set([nodes.find(({ name }) => name === "Elemental Equilibrium")!.id]);
    const elements = (main: string, locks?: ReadonlySet<number>) => ["Fire", "Cold", "Lightning"].map((element) => answersOf(`+1 to maximum ${element} Infusions`, [[main]], locks)[0]);
    expect([elements("Frost Bomb"), elements("Frost Bomb", equilibrium)]).toEqual([["possible", "works", "does not work"], ["works", "does not work", "does not work"]]);
    expect([elements("Orb of Storms"), elements("Orb of Storms", equilibrium)]).toEqual([["does not work", "possible", "works"], ["does not work", "works", "does not work"]]);
    // Y7: Living Bomb loses Fire. Snap has no element, Siphon Elements makes all three, and the text of Lightning Warp names no Remnant.
    expect(elements("Living Bomb", equilibrium)).toEqual(["does not work", "does not work", "works"]);
    expect([elements("Snap", equilibrium), elements("Siphon Elements", equilibrium), elements("Lightning Warp", equilibrium)]).toEqual([["not known", "not known", "not known"], ["works", "works", "works"], ["does not work", "works", "not known"]]);
    // A second skill that still makes or uses Cold Infusions keeps the line open.
    expect(answersOf("+1 to maximum Cold Infusions", [["Frost Bomb", "Orb of Storms"], ["Frost Bomb", "Spark"]], equilibrium)).toEqual(["works", "works"]);
    expect([elements("Fireball"), elements("Fireball", equilibrium)]).toEqual([["works", "does not work", "does not work"], ["works", "does not work", "does not work"]]);
    // The number of Spirits of Ngamahu is the maximum of the Fire Infusions.
    expect(["Fire", "Cold"].flatMap((element) => of(element, "Spirit of Ngamahu"))).toEqual(["works", "does not work"]);
    expect(answersOf("+1 to maximum number of Elemental Infusions", [["Fireball"], ["Snap"], ["Skyfall"], ["Spirit of Ngamahu"], ["Fire Trap"]])).toEqual(["works", "works", "works", "works", "does not work"]);
    // The triggered copies use an Infusion too.
    const copies = Object.keys(effects.skills).filter((id) => /TriggeredSpark|TriggeredBlazingCluster/.test(id)).sort();
    const copy = (text: string) => copies.map((id) => matchTree(effects, shadow, build(id, null)).line(text).answer);
    expect([copy("+1 to maximum Lightning Infusions"), copy("+1 to maximum Cold Infusions"), copy("+1 to maximum number of Elemental Infusions")]).toEqual([["works", "does not work"], ["does not work", "works"], ["works", "works"]]);
    const consumed = (...otherSkills: string[]) => matchTree(effects, shadow, build(copies[0]!, null, { otherSkills })).state("InfusionConsumedRecently");
    expect([consumed().answer, consumed().ways[0]]).toEqual(["possible", expect.objectContaining({ inBuild: true, also: ["a Lightning Infusion"] })]);
    expect(consumed(idOf("Orb of Storms")).answer).toBe("works sometimes");
  });

  it("X5: Tame Beast makes a Companion, so the general lines help it, and a line for one kind stays", () => {
    const general = ["25% increased Reservation Efficiency of Companion Skills", "Companions deal 15% increased Damage"].map((text) => names.find((one) => textForm(one) === textForm(text))!);
    for (const text of general) expect(answersOf(text, [["Tame Beast"], ["Primal Avatar"], ["Companion: {0}"], ["His Grave Command"], ["Fireball"]]), text).toEqual(["works", "works", "works", "does not work", "does not work"]);
    expect(answersOf(general[1]!, [["Hydra Familiar"]])).toEqual(["not known"]);
    for (const text of names.filter((one) => /Tame Beast|Unique Tamed Beasts/.test(one))) expect(answersOf(text, [["Tame Beast"], ["Primal Avatar"], ["Companion: {0}"], ["Wolf Pack"]]), text).toEqual(["works", "not known", "not known", "does not work"]);
    // The state of a Companion uses the same fact.
    expect(["Tame Beast", "Fireball"].map((main) => match(build(idOf(main), null)).state("CompanionInPresence").answer)).toEqual(["works", "does not work"]);
  });

  it("X5: a Spell of the build that a Meta Skill can trigger is perhaps a Triggered Spell", () => {
    for (const text of names.filter((one) => one.startsWith("Triggered Spells deal"))) {
      expect(answersOf(text, [["Fireball"], ["Arc", "Cast on Shock"], ["Fireball", "Spellslinger"], ["Ice Strike", "Cast on Shock"]]), text).toEqual(["possible", "works sometimes", "works sometimes", "does not work"]);
      // The Meta Skill needs Energy: Fireball does not Shock, and Arc is not a Melee Attack.
      expect(answersOf(text, [["Fireball", "Cast on Shock"], ["Arc", "Thundergod's Wrath"], ["Fireball", "Fire Spell on Hit"]]), text).toEqual(["possible", "possible", "possible"]);
      // Thundergod's Wrath triggers only Lightning Spells.
      expect(answersOf(text, [["Fireball", "Thundergod's Wrath", "Ice Strike"], ["Arc", "Thundergod's Wrath", "Ice Strike"], ["Fireball", "Fire Spell on Hit", "Ice Strike"], ["Fireball", "Blasphemy"]]), text).toEqual(["possible", "works sometimes", "works sometimes", "possible"]);
    }
    const text = names.find((one) => one.startsWith("Triggered Spells deal"))!;
    const ways = (main: string) => waysOf(match(build(idOf(main), null, { candidates: Object.keys(effects.skills) })).line(text)).map(({ name }) => name);
    expect(ways("Fireball")).toEqual(expect.arrayContaining(["Cast on Critical", "Spellslinger", "Fire Spell on Hit"]));
    expect(ways("Fireball")).not.toContain("Thundergod's Wrath");
  });

  it("X5: Molten Fissures, damage over time, Consume Shock, Hazards and Command come from the text", () => {
    const molten = names.filter((one) => one.includes("Molten Fissures"));
    expect(molten).toHaveLength(2);
    expect(answersOf(molten.find((one) => one.includes("Aftershock every"))!, [["Volcanic Fissure"], ["Starborn Onslaught"], ["Crater"], ["Rolling Magma"], ["Sunder"]])).toEqual(["works", "works", "not known", "does not work", "does not work"]);
    expect(answersOf("10% increased Damage", [["Bitter Dead"], ["Spiralling Conspiracy"]])).toEqual(["works", "does not work"]);
    // The game does not say if Avatar of Fire changes damage over time, so its own damage type is not known. Without the reviewed fact it was "does not work".
    const avatar = new Set([nodes.find(({ name }) => name === "Avatar of Fire")!.id]);
    expect(answersOf("10% increased Cold Damage", [["Bitter Dead"], ["Spiralling Conspiracy"]], avatar)).toEqual(["not known", "does not work"]);
    // A line about Hits does not count damage over time. Vine Arrow has Chaos damage over time, and the data does not show if its hit has Chaos damage.
    expect(answersOf("Damage Penetrates 15% Cold Resistance", [["Bitter Dead"], ["Blood Nova"], ["Essence Drain"]], avatar)).toEqual(["does not work", "does not work", "does not work"]);
    expect(answersOf("Chaos Damage from Hits also Contributes to Shock Chance", [["Vine Arrow"]])).toEqual(["not known"]);
    expect(matchTree(effects, nodes, build(idOf("Bitter Dead"), null), avatar).line("Damage Penetrates 15% Cold Resistance").reason).toBe("Bitter Dead deals no Cold damage.");
    expect(answersOf("8% increased Physical Damage", [["Blade Plunge"], ["Blood Nova"], ["Worldcutter"], ["Spiralling Conspiracy"]], avatar)).toEqual(["not known", "not known", "not known", "does not work"]);
    expect(answersOf("25% chance on Consuming a Shock on an Enemy to reapply it", [["Elemental Siphon"], ["Shard Scavenger"], ["Arc"]])).toEqual(["works", "does not work", "does not work"]);
    const rearm = names.find((one) => /^Hazards have .* Rearm$/.test(one))!;
    expect(answersOf(rearm, [["Fire Trap"], ["Ruzhan's Gambit"], ["Dart Traps"]])).toEqual(["works", "not known", "does not work"]);
    expect(answersOf("Minions have 25% increased Cooldown Recovery Rate for Command Skills", [["Beetle Swarm"], ["Fireball"]])).toEqual(["not known", "does not work"]);
    expect(answersOf("Minions deal 10% increased Damage", [["Beetle Swarm"], ["Tame Beast"]])).toEqual(["works", "works"]);
  });

  it("X5: gas clouds and the final stab are not settled, and Skills with a Ground Surface in the text get the line", () => {
    const ground = "20% more Area of Effect of Ground Surfaces you create";
    expect(answersOf(ground, [["Gas Arrow"], ["Poison Trap"], ["Rampage"], ["Earthquake"], ["Blood Nova"], ["Tornado"], ["Fireball"]])).toEqual(["not known", "not known", "not known", "works", "works", "does not work", "does not work"]);
    expect(answersOf("Final Strikes can be performed twice in succession", [["Rapid Assault"], ["Apocalypse"], ["Ice Strike"], ["Fireball"]])).toEqual(["not known", "not known", "works", "does not work"]);
    // The answer from a different need stays.
    expect(answersOf("10% increased Attack Damage", [["Gas Arrow"], ["Rapid Assault"]])).toEqual(["works", "works"]);
  });

  it("X5: a Concoction does not attack with the weapon of the build", () => {
    const sword = (main: string, ...others: string[]) => match(build(idOf(main), "One Hand Sword", { otherSkills: others.map(idOf) })).line("3% increased Attack Speed with Swords");
    const concoctions = Object.values(effects.skills).filter(({ name }) => name.endsWith(" Concoction"));
    expect(concoctions).toHaveLength(5);
    for (const { name } of concoctions) {
      expect(sword("Fireball", name).answer, name).toBe("does not work");
      expect(sword("Perforate", name), name).toMatchObject({ answer: "works", subjects: ["main skill"] });
      expect(answersOf("10% increased Attack Damage", [[name]]), name).toEqual(["works"]);
    }
  });

  it("X5: only a skill with Energy gets a line about Energy, and a skill that triggers a skill counts for the state", () => {
    expect(answersOf("Meta Skills gain 15% increased Energy", [["Cast on Shock"], ["Cast when Stunned"], ["Cast while Channelling"], ["Blasphemy"], ["Spell Totem"], ["Called Shots"]])).toEqual(["works", "works", "works", "does not work", "does not work", "does not work"]);
    expect(answersOf("Invocated skills have 30% increased Maximum Energy", [["Spellslinger"], ["Cast on Shock"]])).toEqual(["works", "does not work"]);
    // Trail of Caltrops has the type GeneratesEnergy, and its stat says "does not use energy". It is no Meta Skill.
    expect(answersOf("25% chance for Trigger skills to refund half of Energy Spent", [["Cast on Shock"], ["Cast when Stunned"], ["Weaver's Trap"], ["Toxic Domain"], ["Trail of Caltrops"]])).toEqual(["works", "works", "does not work", "does not work", "does not work"]);
    expect(["Toxic Domain", "Shock and Awe", "Tempest Bell", "Elemental Siphon"].map((main) => match(build(idOf(main), null)).state("TriggeredSkillRecently").answer)).toEqual(["works sometimes", "works sometimes", "does not work", "not known"]);
  });

  it("X2: the words Detonation Time and Chance to Block show each line with exactly this name", () => {
    const named = (name: string) => names.filter((text) => effects.texts[text]!.effects.some((effect) => effectNames(effect, effect.topic).includes(name)));
    const time = names.filter((text) => text.includes("Detonation Time"));
    expect(new Set(time.filter((text) => text.startsWith("Fragment")).map((text) => text.replace(/\d+/g, "#"))).size).toBe(3);
    expect(named("detonation time")).toEqual(expect.arrayContaining(time));
    expect(named("chance to block")).toEqual(expect.arrayContaining(names.filter((text) => text.includes("Chance to Block"))));
  });

  // Y2, Y3 and Y5: a missing type is not a proof. The reasons do not say "no Projectiles", "no Limit", "no duration" or "no area".
  it("Y2: a skill with a type or a text for its Projectiles, and without the type Projectile, is \"not known\"", () => {
    const ten = ["Blazing Vortex", "Hailstorm Rounds", "Lightning Rod", "Siege Cascade", "Stormblast Bolts", "Tornado Shot", "Vine Arrow", "Rain of Arrows", "Rain of Steel", "Artillery Ballista"];
    const found = Object.values(effects.skills).filter(({ parts }) => parts.some(({ types }) => types.includes("ProjectileSpeed") || types.includes("ProjectileNumber")) && !parts.some(({ types }) => types.includes("Projectile"))).map(({ name }) => name);
    expect(found.sort()).toEqual([...ten].sort());
    // The texts of these skills settle these lines.
    const settled: Record<string, readonly string[]> = { "10% increased Projectile Speed": ["Rain of Arrows"], "Skills fire an additional Projectile": ["Artillery Ballista"], "10% increased Projectile Damage": ["Blazing Vortex", "Tornado Shot"] };
    for (const text of ["10% increased Projectile Speed", "Skills fire an additional Projectile", "10% increased Projectile Damage", "+15% Surpassing chance to Pierce a target", "Projectiles have 5% chance to Chain an additional time from terrain", "15% increased Projectile Stun Buildup"])
      for (const name of ten) {
        const { answer, reason } = match(build(idOf(name), null)).line(text);
        expect([name, text, answer, /no Projectiles/.test(reason)]).toEqual([name, text, settled[text]?.includes(name) ? "works" : "not known", false]);
      }
    expect(match(build(idOf("Vine Arrow"), null)).line("10% increased Projectile Damage").reason).toBe("The data does not show if a line about Projectiles applies to Vine Arrow.");
    expect(match(build(idOf("Rain of Arrows"), null)).line("10% increased Projectile Speed").reason).toBe("The game text says that changes to Projectile Speed apply to Rain of Arrows.");
    // The Projectiles of a different skill or of an enemy are not those of the skill.
    expect(["Flame Wall", "Barrage", "Parry", "Boneshatter"].map((name) => match(build(idOf(name), null)).line("10% increased Projectile Damage").answer)).toEqual(Array(4).fill("does not work"));
    // A text says that the number does not change.
    expect(["Shield Throw", "Spear of Solaris", "Spark"].map((name) => match(build(idOf(name), null)).line("Skills fire an additional Projectile").answer)).toEqual(["does not work", "does not work", "works"]);
    expect(match(build(idOf("Shield Throw"), null)).line("Skills fire an additional Projectile").reason).toBe("Shield Throw does not use changes to the number of Projectiles.");
    // F1: the text is only about the second part of the skill, for example the Firebolts of Fireball.
    for (const name of ["Fireball", "Ice Shot", "Frost Darts", "Molten Blast", "Cluster Grenade", "Perfect Squall"])
      expect(match(build(idOf(name), null)).line("Skills fire an additional Projectile")).toMatchObject({ answer: "works", reason: `${name} fires Projectiles.` });
  });

  it("Y3: the text gives a Limit, and the type is missing", () => {
    const of = (text: string, ...names: string[]) => names.map((name) => match(build(idOf(name), null)).line(text).answer);
    expect(of("Fissure Skills have +1 to Limit", "Fury of the Mountain", "Molten Crash", "Starborn Onslaught", "Arc")).toEqual(["works", "works", "works", "does not work"]);
    expect(of("+2 to Limit for Elemental Skills", "Ice Shards", "Lightning Rod", "Shockchain Arrow", "Stormblast Bolts", "Arc")).toEqual(["not known", "not known", "not known", "not known", "does not work"]);
  });

  it("Y4: a line about Companions or Warcries needs a Companion or a Warcry", () => {
    const of = (text: string, ...names: string[]) => names.map((name) => match(build(idOf(name), "Bow")).line(text).answer);
    expect(of("Warcries Debilitate Enemies", "Infernal Cry", "Arc")).toEqual(["works", "does not work"]);
    expect(of("Companions gain added Attack damage equal to 60% of your main hand Weapon's damage", "Tame Beast", "Arc", "Skeletal Arsonist")).toEqual(["works", "does not work", "does not work"]);
    // Z3: the line uses the damage of the weapon in the main hand.
    const free = (text: string, name: string) => match(build(idOf(name), null)).line(text);
    expect(free("Companions gain added Attack damage equal to 60% of your main hand Weapon's damage", "Tame Beast").answer).toBe("possible");
    const allies = "Allies in your Presence gain added Attack Damage equal\nto 25% of your main hand Weapon's damage";
    expect(names).toContain(allies);
    expect([free(allies, "Raise Zombie").answer, ...of(allies, "Raise Zombie")]).toEqual(["possible", "works"]);
  });

  // Z1: the text settles which speed changes the skill.
  it("Z1: a speed that cannot change, and the movement speed instead of Attack Speed", () => {
    const of = (text: string, ...names: string[]) => names.map((name) => { const { answer, reason } = match(build(idOf(name), null)).line(text); return [answer, reason]; });
    const attack = "3% increased Attack Speed", skill = "3% increased Skill Speed";
    expect(of(attack, "Supercharged Slam", "Stampede", "Liberator's Chariot")).toEqual([
      ["does not work", "Supercharged Slam has a speed that cannot change."], ["does not work", "Stampede uses your movement speed instead of Attack Speed."],
      ["does not work", "Liberator's Chariot uses your movement speed instead of Attack Speed."],
    ]);
    expect(of(attack, "Perfect Draw")).toEqual([["works", "The game text says that increases to Attack Speed apply to the Critical Damage Bonus of Perfect Draw."]]);
    expect(of("3% increased Cast Speed", "Temporal Rift", "Dancing Mirages", "Arc").map(([answer]) => answer)).toEqual(["does not work", "does not work", "works"]);
    // W3: the texts of Rampage and Shield Charge are only about the run speed, and not about the full skill.
    expect(of(attack, "Rampage", "Shield Charge").map(([answer]) => answer)).toEqual(["not known", "not known"]);
    // W4: a text about movement speed names only Attack Speed, and the text of Perfect Draw also does not name Skill Speed.
    expect(of(skill, "Stampede", "Liberator's Chariot", "Shield Charge", "Rampage", "Perfect Draw").map(([answer]) => answer)).toEqual(Array(5).fill("not known"));
    expect(of(skill, "Supercharged Slam", "Temporal Rift", "Dancing Mirages", "Boneshatter").map(([answer]) => answer)).toEqual(["does not work", "does not work", "does not work", "works"]);
  });

  // Z2: a skill deals its own damage if it has the type Hit and a number, also if it makes Minions, or if its text says it.
  it("Z2: general damage lines read the own damage of the skill, and not the damage of its Minions", () => {
    const of = (text: string, ...names: string[]) => names.map((name) => match(build(idOf(name), null)).line(text));
    const answers = (text: string, ...names: string[]) => of(text, ...names).map(({ answer }) => answer);
    const damage = "10% increased Damage";
    expect(answers(damage, "Unearth", "Skyfall", "Briarpatch", "His Dark Horizon")).toEqual(Array(4).fill("works"));
    expect(answers("10% increased Physical Damage", "Unearth", "Skyfall", "Briarpatch", "His Dark Horizon")).toEqual(["works", "works", "not known", "does not work"]);
    // The own hits of Skyfall deal Cold damage, so they can Freeze. The data has no number for its Minions.
    expect(answers("20% increased Freeze Buildup", "Skyfall", "Unearth", "Skeletal Frost Mage")).toEqual(["works", "does not work", "does not work"]);
    const unscalable = ["Bloodmoon Crystals", "Herald of the Royal Queen", "Plague Bearer", "Blood Reservoir", "Herald of Ash"];
    expect(of(damage, ...unscalable).map(({ answer, reason }) => [answer, reason])).toEqual(unscalable.map((name) => ["does not work", `${name} deals only unscalable damage, so changes to damage do not apply.`]));
    // Only a part of the damage of these skills is unscalable.
    expect(answers(damage, "Herald of Blood", "Harbinger of Madness", "His Winnowing Flame", "Explosive Shot", "Oil Grenade", "Oil Barrage")).toEqual(Array(6).fill("works"));
    expect(answers(damage, "Runic Tempering", "Iron Ward", "Serpent Bearer", "Seething Metal")).toEqual(Array(4).fill("not known"));
    expect(of(damage, "Heart of Ice")[0]).toMatchObject({ answer: "does not work", reason: "Heart of Ice deals no damage by itself." });
    // Unearth and Skyfall are the only skills that make Minions in the part with their own hits.
    const minions = Object.values(effects.skills).filter(({ parts }) => parts.length > 0 && parts.every(({ types }) => types.includes("CreatesMinion") || types.includes("CommandsMinions")));
    expect(minions.length).toBeGreaterThan(20);
    for (const line of [damage, "10% increased Physical Damage", "10% increased Fire Damage"]) {
      const works = minions.filter(({ id }) => match(build(id, null)).line(line).answer !== "does not work").map(({ name }) => name);
      expect([line, works.filter((name) => name !== "Unearth" && name !== "Skyfall")]).toEqual([line, []]);
    }
  });

  // W1: the part that deals the damage gives the reason, and not a part without damage.
  it("W1: no skill with a decision about its damage \"deals no damage by itself\"", () => {
    const why = (name: string, line: string) => { const { answer, reason } = match(build(idOf(name), null)).line(line); return [answer, reason]; };
    const ids = [...new Set(REVIEWED_FACTS.filter(({ facts, decision }) => decision !== "no" && (facts.includes("unscalable damage") || facts.includes("damage"))).map(({ skillId }) => skillId))];
    expect(ids.length).toBeGreaterThan(9);
    const lines = Object.keys(effects.texts).filter((text) => /damage/i.test(text));
    expect(lines.length).toBeGreaterThan(500);
    const wrong = ids.flatMap((id) => { const { line } = match(build(id, null)); return lines.filter((text) => /deals no damage by itself/.test(line(text).reason)).map((text) => `${effects.skills[id]!.name}: ${text}`); });
    expect(wrong).toEqual([]);
    for (const name of ["Plague Bearer", "Blood Reservoir"]) expect(why(name, "8% increased Attack Damage")).toEqual(["does not work", `${name} deals only unscalable damage, so changes to damage do not apply.`]);
    expect(why("Seething Metal", "8% increased Attack Damage")).toEqual(["not known", "The data does not show if Seething Metal deals damage."]);
    // The hits of Seething Metal deal no damage, and its other part does not hit.
    expect(why("Seething Metal", "12% increased Critical Hit Chance")).toEqual(["does not work", "Seething Metal has no hit that deals damage, so it cannot be a Critical Hit."]);
    expect(why("Shock and Awe", "8% increased Spell Damage")).toEqual(["does not work", "The part of Shock and Awe that deals the damage is not a Spell."]);
  });

  it("W2: a support or a unique item with a need that is not known is not \"does not work\"", () => {
    const pin = "15% increased Pin Buildup";
    const of = (name: string) => match(build(idOf(name), null)).line(pin);
    expect(["Iron Ward", "Runic Tempering"].map((name) => of(name).answer)).toEqual(["not known", "not known"]);
    expect(of("Iron Ward").reason).toContain("It is not known if the support");
    // The texts name the damage type.
    for (const name of ["Serpent Bearer", "Plague Bearer"]) expect([name, of(name).answer, waysOf(of(name)).filter(({ kind }) => kind === "support").length > 0]).toEqual([name, "possible", true]);
    // A Spell cannot have this support, and this is known.
    expect(of("Spark").answer).toBe("does not work");
  });

  it("W5: no text says if a conversion changes unscalable damage", () => {
    const convert = "75% of Damage Converted to Fire Damage\nDeal no Non-Fire Damage", gain = "Gain 12% of Physical Damage as Extra Fire Damage";
    expect(Object.keys(effects.texts)).toContain(convert);
    const unscalable = ["Plague Bearer", "Bloodmoon Crystals", "Herald of the Royal Queen", "Herald of Ash", "Blood Reservoir"];
    expect(unscalable.map((name) => match(build(idOf(name), null)).line(convert).answer)).toEqual(Array(5).fill("not known"));
    expect(match(build(idOf("Boneshatter"), null)).line(convert).answer).toBe("works");
    expect(match(build(idOf("Plague Bearer"), null)).line(gain)).toMatchObject({ answer: "not known", reason: "The data does not show if a line about extra damage applies to Plague Bearer." });
  });

  it("W6: Skyfall with Avatar of Fire deals no Cold damage, and its text does not settle Freeze", () => {
    const lock = new Set([tree.nodes.find(({ name }) => name === "Avatar of Fire")!.id]);
    const { line } = matchTree(effects, nodes, build(idOf("Skyfall"), null), lock);
    const reasons = Object.keys(effects.texts).filter((text) => /Frozen/.test(text)).map((text) => line(text)).filter(({ reason }) => reason.includes("Skyfall"));
    expect(reasons.filter(({ answer }) => answer === "not known")).toHaveLength(4);
    expect(reasons.filter(({ answer }) => answer === "does not work")).toHaveLength(2);
  });

  const TRAPS = ["Cluster Trap", "Concussive Trap", "Electrocution Trap", "Fire Trap", "Freezing Trap", "Null Trap", "Poison Trap", "Shrapnel Trap", "Weaver's Trap"];

  // T1: the keyword Trap says that modifiers to Detonation Time change the time that a Trap needs to arm.
  it("T1: the lines about Trap Detonation Time work for each Trap, and the lines about Grenades and Fragments do not", () => {
    expect(Object.values(effects.skills).filter(({ parts }) => parts.some(({ types }) => types.includes("ThrowsTrap"))).map(({ name }) => name).sort()).toEqual(TRAPS);
    const lines = Object.keys(effects.texts).filter((text) => text.includes("Trap Detonation Time"));
    expect(lines).toHaveLength(2);
    for (const line of lines) expect(TRAPS.map((name) => match(build(idOf(name), null)).line(line)).map(({ answer, reason }) => [answer, reason])).toEqual(TRAPS.map((name) => ["works", `${name} throws a Trap.`]));
    for (const name of ["Explosive Grenade", "Spark"]) expect(match(build(idOf(name), null)).line(lines[0]!).answer).toBe("does not work");
    const others = Object.keys(effects.texts).filter((text) => /Grenade Detonation Time|^Fragment Skills have .* Detonation Time$/.test(text));
    expect(others.length).toBeGreaterThan(4);
    const wrong = TRAPS.flatMap((name) => others.filter((text) => match(build(idOf(name), null)).line(text).answer !== (name === "Freezing Trap" && text.startsWith("Fragment") ? "works" : "does not work")).map((text) => `${name}: ${text}`));
    expect(wrong).toEqual([]);
    expect(match(build(idOf("Explosive Grenade"), null)).line("25% reduced Grenade Detonation Time").answer).toBe("works");
  });

  // T2: the part that throws the Trap has the type Hazard, and the part with the damage does not have it.
  it("T2: no text says if a line about the damage of Hazards applies to the damage of a Trap", () => {
    const of = (text: string, name: string) => { const { answer, reason } = match(build(idOf(name), null)).line(text); return [answer, reason]; };
    const damaging = TRAPS.filter((name) => name !== "Weaver's Trap");
    for (const line of ["12% increased Hazard Damage", "6% increased Hazard Area of Effect", "20% increased Hazard Immobilisation buildup"]) {
      const why = (name: string) => `${name} creates a Hazard. The data does not show if this is also true for the part of the skill that the line is about.`;
      for (const name of damaging) { const [answer, reason] = of(line, name); expect([answer, reason!.endsWith(why(name))], `${name}: ${line}`).toEqual(["not known", true]); }
      expect(of(line, "Weaver's Trap")[0]).toBe("does not work");
    }
    for (const line of Object.keys(effects.texts).filter((text) => /^Freeze you inflict with Hazards|^Hazards have .* Rearm$/.test(text))) expect(TRAPS.map((name) => of(line, name)[0]), line).toEqual(Array(9).fill("works"));
    // The type is in the same part here, so the answer is sure.
    expect(of("12% increased Hazard Damage", "Spearfield")[0]).toBe("works");
    // Each part of a Trap that hits, and that is no Hazard, has the decision. Without it a check of FACT_RULES fails.
    const parts = Object.values(effects.skills).filter(({ parts: all }) => all.some(({ types }) => types.includes("ThrowsTrap"))).flatMap(({ id, parts: all }) => all.filter(({ types }) => types.includes("Hit") && !types.includes("Hazard")).map((part) => `${id} ${part.id}`));
    const decided = REVIEWED_FACTS.filter(({ facts, decision }) => facts.includes("Hazard") && decision === "not known").map(({ skillId, partId }) => `${skillId} ${partId}`);
    expect(parts).toHaveLength(10);
    expect(parts.filter((part) => !decided.includes(part))).toEqual([]);
  });

  it("Z3: Escape Shot, Cluster Trap, and the lines with one more part about Thorns", () => {
    const more = (name: string) => { const { answer, reason } = match(build(idOf(name), null)).line("Skills fire an additional Projectile"); return [answer, reason]; };
    expect(more("Escape Shot")).toEqual(["not known", "The data does not show if a line about more Projectiles applies to Escape Shot."]);
    expect(more("Cluster Trap")).toEqual(["does not work", "Cluster Trap does not use changes to the number of Projectiles."]);
    const lines = names.filter((text) => /Thorns [Dd]amage/.test(text));
    const found = ["Briarpatch", "Trail of Caltrops"].flatMap((name) => lines.map((text) => match(build(idOf(name), null)).line(text))).filter(({ answer }) => answer === "works" || answer === "works sometimes");
    expect(found.length).toBeGreaterThan(5);
    expect(found.filter(({ reason }) => reason.includes("does not have it yet"))).toEqual([]);
    expect(match(build(idOf("Briarpatch"), null)).line("16% increased Thorns damage").reason).toBe("The game text says that changes to Thorns damage apply to Briarpatch. One more part of this line needs Thorns.");
    // F2: these lines need a Block or a Body Armour. The changes to Thorns damage apply to the skill, so they do not need Thorns.
    const open = ["Briarpatch", "Trail of Caltrops"].flatMap((name) => ["75% increased Thorns damage if you've Blocked Recently", "Body Armour grants 100% increased Thorns damage"].map((text) => match(build(idOf(name), null)).line(text)));
    expect(open.map(({ answer }) => answer)).toEqual(Array.from({ length: 4 }, () => "possible"));
    expect(open.filter(({ reason }) => reason.includes("This needs Thorns.") || !reason.endsWith("One more part of this line needs Thorns."))).toEqual([]);
    expect(open[0]!.reason).toContain("This needs a recent Block. The build does not have it yet.");
  });

  it("Y5: Strike Range, duration and area are \"not known\" if no text settles them", () => {
    const of = (text: string, ...names: string[]) => names.map((name) => { const { answer, reason } = match(build(idOf(name), null)).line(text); return [answer, reason]; });
    expect(of("+0.2 metres to Melee Strike Range", "Perfect Draw", "Gathering Storm")).toEqual(["Perfect Draw", "Gathering Storm"].map((name) => ["not known", `The data does not show if a line about Strike Range applies to ${name}.`]));
    expect(of("+0.2 metres to Melee Strike Range", "Arc")).toEqual([["does not work", "Arc is not a Strike."]]);
    expect(of("4% increased Skill Effect Duration", "Stone Ward", "Cloak of Darkness", "Mantra of Destruction")).toEqual(["Stone Ward", "Cloak of Darkness", "Mantra of Destruction"].map((name) => ["not known", `The data does not show if a line about a duration applies to ${name}.`]));
    expect(of("8% increased Area of Effect", "Runic Tempering", "Shockburst Shards")).toEqual(["Runic Tempering", "Shockburst Shards"].map((name) => ["not known", `The data does not show if a line about areas applies to ${name}.`]));
    // The duration of an ailment or of a different skill is not a duration of the skill.
    expect(of("4% increased Skill Effect Duration", "Viper's Bite", "Hexblast")).toEqual([["does not work", "Viper's Bite has no duration."], ["does not work", "Hexblast has no duration."]]);
  });

  it("Y1 to Y3: a second lock and the ways of a state use the corrected facts", () => {
    // Ways: a skill outside the build is a way only if its facts are sure.
    const waysFor = (id: string): string[] => matchTree(effects, [], build(SPARK, null, { candidates: Object.keys(effects.skills) })).state(id).ways.flatMap(({ kind, name }) => (kind === "skill" ? [name!] : []));
    const fired = waysFor("FiredAttackProjectile");
    expect(fired).toContain("Lightning Arrow");
    expect(fired.filter((name) => ["Blazing Vortex", "Rain of Arrows", "Vine Arrow"].includes(name))).toEqual([]);
    // The build has the skill, and it is not known if it gives the state.
    expect(match(build(idOf("Rain of Arrows"), "Bow")).state("FiredAttackProjectile").answer).toBe("not known");
    // The data has no number for the damage of Briarpatch, and the text says that the line applies.
    expect(match(build(idOf("Briarpatch"), null)).line("16% increased Thorns damage").answer).toBe("works");
    expect(locked(build(idOf("Frost Bomb"), null), "Elemental Equilibrium", "Avatar of Fire").line("+1 to maximum Cold Infusions").reason).toBe("Frost Bomb makes or uses Cold Infusions, but the locked node Elemental Equilibrium takes this away.");
  });

  it("X4: the reason of a line with more than one effect is the one that the player can use", () => {
    const visible = tree.nodes;
    const of = (main: string, text: string, ...locks: string[]) => { const { line } = matchTree(effects, visible, build(idOf(main), null), new Set(locks.map((name) => visible.find((one) => one.name === name)!.id))); const { answer, reason } = line(text); return [answer, reason]; };
    const shock = "All Damage from Hits Contributes to Shock Chance";
    expect(of("Arc", shock)).toEqual(["does not work", "Arc deals only Lightning damage, and this already contributes to the chance to Shock. The line helps if Arc also deals Physical, Fire, Cold or Chaos damage."]);
    expect(of("Arc", "Elemental Damage also Contributes to Bleeding Magnitude")).toEqual(["does not work", "Arc does not cause Bleeding by itself."]);
    // Y7: a need that fails in each effect is the reason. Without it, no effect can work.
    expect(of("Arc", "Detonator skills have 8% increased Area of Effect")).toEqual(["does not work", "Arc has no area."]);
    expect(of("Boneshatter", "Triggered Spells deal 16% increased Spell Damage")).toEqual(["does not work", "Boneshatter is not a Spell."]);
    expect(of("Fireball", "Detonator skills have 8% increased Area of Effect")[0]).toBe("possible");
    // Drenched gives Arc Extra Cold damage, so the line helps.
    expect(visible.find(({ name }) => name === "Drenched")!.stats).toContain("Gain 5% of Lightning damage as Extra Cold damage");
    expect(of("Arc", shock, "Drenched")[0]).toBe("works");
    expect(of("Fireball", shock)[0]).toBe("works");
    // The damage type of the reading is the one of the mechanics library (keyword Shock).
    expect(effects.texts[shock]!.effects.flatMap(({ already }) => already ?? [])).toEqual([{ damage: CAUSED_BY.Shock, about: "shock-chance" }]);
  });

  it("a page file without the reviewed facts still gives an answer", () => {
    const skills = Object.fromEntries(Object.entries(effects.skills).map(([id, one]) => [id, { ...one, parts: one.parts.map(({ reviewed: _reviewed, ...part }) => part) }]));
    const { line } = matchTree({ ...effects, skills }, nodes, build(idOf("Gas Arrow"), null));
    expect(line("Skills detonated by Detonators deal 20% more Damage").answer).toBe("does not work");
  });

  it("a lock changes an answer only if the node gives, takes away or changes something", () => {
    const visible = [...passiveTree(tree, "Sorceress", "Sorceress1").nodes.values()];
    const locks = visible.filter(({ kind }) => kind === "notable" || kind === "keystone");
    const [acting, silent] = [true, false].map((state) => new Set(locks.filter((node) => lockChangesAnswers(effects, node) === state).map(({ id }) => id))) as [Set<number>, Set<number>];
    expect(acting.size).toBeGreaterThan(20);
    expect(silent.size).toBeGreaterThan(700);
    const some = new Set([...acting].filter((_id, place) => place % 9 === 0));
    for (const base of [new Set<number>(), some]) {
      const one = build(SPARK, "Wand", { candidates: Object.keys(effects.skills), mainDefence: "Energy Shield" });
      const [without, all] = [base, new Set([...base, ...silent])].map((set) => { const { node } = matchTree(effects, visible, one, set); return visible.map(node); });
      expect(all).toEqual(without);
    }
  });

  it("the page file keeps its content, has the points at level 100, and refuses a different version", () => {
    const file = JSON.parse(JSON.stringify(effects)) as unknown;
    expect(readEffects(file)).toEqual(effects);
    // 99 points from the levels and 24 from the campaign.
    expect(effects.points).toEqual({ passive: 123, ascendancy: 8 });
    expect(() => readEffects({ ...effects, version: "4.2b.0" })).toThrow();
    expect(() => readEffects({ version: "4.2b.1" })).toThrow();
    expect(() => readEffects([])).toThrow();
  });

  it("the report command uses the name order, without the skills of a different ascendancy", () => {
    const own = skillsByName(data, "Sorceress1");
    const names = own.map((id) => effects.skills[id]!.name);
    expect(names.slice(0, 40)).toEqual([...names.slice(0, 40)].sort((a, b) => compareNames(a, b)));
    const foreign = [...data.exclusive].filter(([, from]) => !from.includes(tree.ascendancies.find(({ id }) => id === "Sorceress1")!.name)).map(([id]) => id);
    expect(foreign.length).toBeGreaterThan(0);
    expect(foreign.filter((id) => own.includes(id))).toEqual([]);
    const { builds, names: asked } = readBuild(["--skill", SPARK, "--weapon", "Wand", "--node", "Tawhoa's Cultivation"], data);
    const text = report(data, builds, asked);
    expect(text).toContain("It needs a Totem. Ways: 8.");
    expect(text).toContain("and 3 more");
  });

  it("the report command shows the reason of a node, and refuses a name with two skills", () => {
    const { builds, names } = readBuild(["--skill", SPARK, "--weapon", "Wand", "--node", "Killer Instinct"], data);
    expect(report(data, builds, names)).toContain("DOES NOT WORK: Spark is not an Attack.");
    expect(() => readBuild(["--skill", "No Skill"], data)).toThrow('No skill has the name "No Skill"');
    expect(() => readBuild(["--skill", SPARK, "--main-defence", "Luck"], data)).toThrow('"Luck" is not a defence');
    expect(() => readBuild(["--skill", "Spark"], data)).toThrow('More than one skill has the name "Spark"');
  });
});
