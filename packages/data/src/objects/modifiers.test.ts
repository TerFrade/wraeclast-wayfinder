// Tests of the phase 2C modifier objects.
// Part 1 uses small fixtures. Part 2 reads the real snapshot set in data/ (all three sources have patchVerified false).
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { OBJECTS_SCHEMA_VERSION } from "./schemas.js";
import { CORE_ALIASES, analyseSuffix, findCoreAlias, isTakenCore, reduceTemplate, cleanTemplate, stripMarkup, type CoreAlias, type Trigger } from "./modifier-name.js";
import { lookupModifier } from "./modifier-lookup.js";
import { formatLookup, formatModifierReport } from "./modifier-report.js";
import { MODIFIERS_SCHEMA_VERSION, modifierSet, type ModifierSet } from "./modifier-schemas.js";
import { loadSnapshotSet, readSnapshotSetFile } from "../set.js";
import { buildModifiersFromData, loadModifiers, readModifierData, numbersToSlots, parsePobFile, serializeModifiers, type ModifierData } from "./modifiers.js";

const here = fileURLToPath(new URL(".", import.meta.url));
const packageRoot = resolve(here, "..", "..");
const cliPath = join(here, "modifiers-cli.ts");

// ---- Part 1: the name rule ----

describe("modifier name rule: templates", () => {
  const ok = (t: string, n = 1) => {
    const r = reduceTemplate(cleanTemplate(t), n);
    if (!r.ok) throw new Error(`not reduced: ${t} (${r.failure})`);
    return r;
  };
  it("cuts the slot, the quantifier word and keeps the kind", () => {
    expect(ok("{0}% increased Attack Speed")).toMatchObject({ kind: "INC", core: "attack speed", display: "Attack Speed", qualifier: null });
    expect(ok("{0}% reduced Attack Speed")).toMatchObject({ kind: "INC", core: "attack speed" });
    expect(ok("{0}% more Attack Speed")).toMatchObject({ kind: "MORE", core: "attack speed" });
    expect(ok("{0}% less Attack Speed")).toMatchObject({ kind: "MORE", core: "attack speed" });
    expect(ok("{0:+d}% to Critical Hit Chance")).toMatchObject({ kind: "FLAT", core: "critical hit chance" });
    expect(ok("{0}% additional Physical Damage Reduction")).toMatchObject({ kind: "FLAT", core: "physical damage reduction" });
  });
  it("gives the direction from the template wording", () => {
    expect(ok("{0}% increased Attack Speed").direction).toBe("increase");
    expect(ok("{0}% reduced Attack Speed").direction).toBe("decrease");
    expect(ok("{0}% more Attack Speed").direction).toBe("increase");
    expect(ok("{0}% less Attack Speed").direction).toBe("decrease");
    expect(ok("{0:+d}% to Critical Hit Chance").direction).toBe("increase");
    expect(ok("{0}% additional Physical Damage Reduction").direction).toBe("increase");
    expect(ok("{0}% chance to Freeze").direction).toBe("increase");
    expect(ok("Skills Chain {0:+d} times").direction).toBe("increase");
    // The stat ID never gives the direction. The templates of "-%" stat IDs say "reduced", so they decrease.
    expect(ok("{0}% reduced Action Speed")).toMatchObject({ kind: "INC", direction: "decrease", core: "action speed" });
    expect(ok("{0}% reduced Mana Cost")).toMatchObject({ kind: "INC", direction: "decrease", core: "mana cost" });
  });
  it("reads the second word of 'additional increased' as the quantifier", () => {
    const r = ok("Inflicts Sundered Armour on hitting Fully Armour Broken targets, causing {0}% additional increased Physical damage taken");
    expect(r).toMatchObject({ kind: "INC", direction: "increase", core: "physical damage taken" });
    expect(r.qualifier).toBe("Inflicts Sundered Armour on hitting Fully Armour Broken targets, causing");
    expect(ok("{0}% additional reduced Fire Damage taken")).toMatchObject({ kind: "INC", direction: "decrease", core: "fire damage taken" });
    // "additional" alone stays FLAT.
    expect(ok("{0}% additional Physical Damage Reduction")).toMatchObject({ kind: "FLAT", core: "physical damage reduction" });
  });
  it("strips [Key|Display] markup", () => {
    expect(stripMarkup("[Fire|Fire] and [Cold] [Hit|Hits]")).toBe("Fire and Cold Hits");
    expect(ok("{0}% increased [Critical|Critical Hit] Chance")).toMatchObject({ core: "critical hit chance" });
  });
  it("folds the case", () => {
    expect(ok("{0}% increased ATTACK speed").core).toBe("attack speed");
  });
  it("marks extra words as a qualifier and keeps the core", () => {
    expect(ok("{0}% increased Attack Speed per 10 Devotion")).toMatchObject({ core: "attack speed", qualifier: "per 10 Devotion" });
    expect(ok("{0}% increased Attack Speed with Axes")).toMatchObject({ core: "attack speed", qualifier: "with Axes" });
    expect(ok("{0}% increased Attack Speed during any Flask Effect")).toMatchObject({ core: "attack speed", qualifier: "during any Flask Effect" });
    expect(ok("Allies in your Presence have {0}% increased Attack Speed")).toMatchObject({ core: "attack speed", qualifier: "Allies in your Presence have" });
    expect(ok("Minions have {0}% increased Attack Speed per 10 Dexterity")).toMatchObject({ core: "attack speed", qualifier: "Minions have; per 10 Dexterity" });
  });
  it("keeps 'of' and 'over' inside the name core", () => {
    expect(ok("{0}% increased Area of Effect").core).toBe("area of effect");
    expect(ok("{0}% increased Damage over Time").core).toBe("damage over time");
  });
  it("makes the defence 'taken' core a different core than the offence core", () => {
    const off = ok("{0}% increased Area Damage");
    const def = ok("{0}% increased Area Damage taken from Hits");
    expect(off.core).toBe("area damage");
    expect(def.core).toBe("area damage taken");
    expect(def.qualifier).toBe("from Hits");
    expect(isTakenCore(def.core)).toBe(true);
    expect(isTakenCore(off.core)).toBe(false);
    expect(isTakenCore("area damage")).toBe(false);
  });
  it("reduces chain count templates, and only those, to the core 'chain'", () => {
    expect(ok("Skills Chain {0:+d} times")).toMatchObject({ core: "chain", kind: "FLAT", qualifier: null, rule: "chain-count" });
    expect(ok("Arrows Chain {0:+d} times")).toMatchObject({ core: "chain", qualifier: "Arrows" });
    expect(ok("Chain {0:d} additional Time")).toMatchObject({ core: "chain", qualifier: null });
    expect(ok("Projectiles from Spells Chain +{0} times")).toMatchObject({ core: "chain", qualifier: "Projectiles from Spells" });
    // False hits from the research note. None may give the core "chain".
    for (const t of ["Socketed Gems are Supported by Level {0} Chain", "Grants Level {0} Temporal Chains Skill", "{0:+d} to Level of Temporal Chains Skills"]) {
      const r = reduceTemplate(cleanTemplate(t), 1);
      expect(r.ok && r.core === "chain").toBe(false);
    }
    expect(ok("{0}% increased Temporal Chains Duration").core).toBe("temporal chains duration");
    expect(reduceTemplate("Socketed Gems are Supported by Level {0} Chain", 1)).toEqual({ ok: false, failure: "other-form" });
  });
  it("does not reduce a template that has no clear form", () => {
    expect(reduceTemplate("{0}% increased Damage and {1}% increased Speed", 2)).toEqual({ ok: false, failure: "multi-stat" });
    expect(reduceTemplate("Adds {0} to {1} Fire Damage", 1)).toEqual({ ok: false, failure: "multi-slot" });
    expect(reduceTemplate("Cannot be Stunned", 1)).toEqual({ ok: false, failure: "no-slot" });
    expect(reduceTemplate("{0}% chance for Bleeding to be Aggravated", 1)).toEqual({ ok: false, failure: "other-form" });
    expect(reduceTemplate("{0}% Surpassing chance to gain a Frenzy Charge", 1)).toEqual({ ok: false, failure: "other-form" });
  });
  it("reduces the chance form to the kind CHANCE and the core 'chance to ...'", () => {
    expect(ok("{0}% chance to Freeze")).toMatchObject({ kind: "CHANCE", core: "chance to freeze", display: "Chance to Freeze", qualifier: null, rule: "chance-to" });
    expect(ok("{0:+d}% Chance to Block")).toMatchObject({ kind: "CHANCE", core: "chance to block", qualifier: null });
    expect(ok("{0}% chance to Ignite")).toMatchObject({ kind: "CHANCE", core: "chance to ignite" });
    // The core has the words of the data. It has no alias.
    expect(ok("{0}% chance to Freeze").core).not.toBe("freeze chance");
  });
  it("makes extra words after the event a qualifier of a chance stat", () => {
    expect(ok("{0}% chance to gain a Frenzy Charge on Kill")).toMatchObject({ core: "chance to gain a frenzy charge", qualifier: "on Kill" });
    expect(ok("{0}% chance to gain a Frenzy Charge when Hit")).toMatchObject({ core: "chance to gain a frenzy charge", qualifier: "when Hit" });
    expect(ok("{0}% Chance to Block Attack Damage per Endurance Charge")).toMatchObject({ core: "chance to block attack damage", qualifier: "per Endurance Charge" });
    expect(ok("{0}% Chance to Block Attack Damage while holding a Shield")).toMatchObject({ core: "chance to block attack damage", qualifier: "while holding a Shield" });
    expect(ok("{0}% chance to Poison on Hit against Bleeding Enemies")).toMatchObject({ core: "chance to poison", qualifier: "on Hit against Bleeding Enemies" });
    expect(ok("Hits against Chilled Enemies have {0}% chance to be Freezing")).toMatchObject({ core: "chance to be freezing", qualifier: "Hits against Chilled Enemies have" });
    // The article before the slot is no part of the qualifier.
    expect(ok("Blast Rain has a {0}% chance to fire an additional Arrow")).toMatchObject({ core: "chance to fire an additional arrow", qualifier: "Blast Rain has" });
  });
  it("keeps 'increased Chance to Block' (INC) apart from 'Chance to Block' (CHANCE)", () => {
    expect(ok("{0}% increased Chance to Block")).toMatchObject({ kind: "INC", core: "chance to block", rule: "quantifier" });
    expect(ok("{0}% chance to Block")).toMatchObject({ kind: "CHANCE", core: "chance to block", rule: "chance-to" });
    expect(ok("{0}% more chance to Shock")).toMatchObject({ kind: "MORE", core: "chance to shock" });
    expect(ok("{0}% chance to Shock")).toMatchObject({ kind: "CHANCE", core: "chance to shock" });
  });
  it("does not reduce a chance template with a second slot or with no slot", () => {
    expect(reduceTemplate("{0}% chance to Intimidate Enemies for {1} seconds", 1)).toEqual({ ok: false, failure: "multi-slot" });
    expect(reduceTemplate("{0}% chance to gain a Frenzy Charge when an Enemy Dies", 2)).toEqual({ ok: false, failure: "multi-stat" });
    expect(reduceTemplate("Guaranteed chance to Freeze", 1)).toEqual({ ok: false, failure: "no-slot" });
  });
  it("has one core alias, with the owner evidence, and applies it to the exact core only", () => {
    expect(CORE_ALIASES).toEqual([{ from: "critical strike chance", to: "critical hit chance", evidenceLevel: "owner-direction", verifiedInGame: false, decision: "D-046" }]);
    expect(findCoreAlias("critical strike chance")).toBe(CORE_ALIASES[0]);
    expect(findCoreAlias("critical hit chance")).toBeNull();
    const a = ok("Hits against Cursed Enemies have {0:+d}% to Critical Strike Chance");
    expect(a).toMatchObject({ kind: "FLAT", core: "critical hit chance", display: "Critical Hit Chance", aliasFrom: "critical strike chance", qualifier: "Hits against Cursed Enemies have" });
    expect(ok("{0}% increased Critical Strike Chance with Melee Weapons")).toMatchObject({ core: "critical hit chance", aliasFrom: "critical strike chance", qualifier: "with Melee Weapons" });
    expect(ok("{0}% increased Critical Hit Chance").aliasFrom).toBeNull();
    // Other cores with the words "critical strike" are no alias.
    expect(ok("{0}% increased Critical Strike Multiplier")).toMatchObject({ core: "critical strike multiplier", aliasFrom: null });
    expect(ok("{0:+d}% to Critical Strike Chance to Enemies")).toMatchObject({ core: "critical strike chance to enemies", aliasFrom: null });
    expect(ok("{0}% chance to Freeze").aliasFrom).toBeNull();
  });
  it("turns the numbers of a rendered skill text into slots", () => {
    expect(numbersToSlots("40% increased [Attack|Attack] Speed")).toBe("{0}% increased Attack Speed");
    expect(numbersToSlots("Deals 18 to 27 Damage")).toBe("Deals {0} to {1} Damage");
  });
});

// ---- Part 1a: the trigger ----

describe("modifier name rule: trigger", () => {
  const red = (t: string) => {
    const r = reduceTemplate(cleanTemplate(t), 1);
    if (!r.ok) throw new Error(`not reduced: ${t} (${r.failure})`);
    return r;
  };
  it("takes the plain 'on Hit' as a trigger and does not make the stat scoped", () => {
    expect(red("{0}% chance to Poison on Hit")).toMatchObject({ core: "chance to poison", trigger: "on-hit", conditions: [], qualifier: null });
    expect(red("{0}% chance to Poison on hit")).toMatchObject({ trigger: "on-hit", conditions: [], qualifier: null });
    // The subject before the slot still makes the stat scoped. The trigger stays.
    expect(red("Minions have {0}% chance to Ignite on Hit")).toMatchObject({ core: "chance to ignite", trigger: "on-hit", qualifier: "Minions have" });
    // The plain form is not only for the kind CHANCE.
    expect(red("{0}% increased Damage on Hit")).toMatchObject({ kind: "INC", core: "damage", trigger: "on-hit", qualifier: null });
  });
  it("keeps the compound 'on Hit' forms scoped, with the trigger on-hit and the conditions", () => {
    expect(red("{0}% chance to Poison on Critical Hit")).toMatchObject({ trigger: "on-hit", conditions: ["crit"], qualifier: "on Critical Hit" });
    expect(red("{0}% chance to Bleed on Hit with Attacks")).toMatchObject({ trigger: "on-hit", conditions: ["attack"], qualifier: "on Hit with Attacks" });
    expect(red("{0}% chance to Bleed on Critical Hit with Attacks")).toMatchObject({ trigger: "on-hit", conditions: ["crit", "attack"] });
    expect(red("{0}% chance to Poison on Hit with Spells")).toMatchObject({ trigger: "on-hit", conditions: ["spell"] });
    expect(red("{0}% chance to Poison on Hit with Melee Weapons")).toMatchObject({ trigger: "on-hit", conditions: ["melee weapon"] });
    expect(red("{0}% chance to Poison on Melee Hit")).toMatchObject({ trigger: "on-hit", conditions: ["melee"] });
    expect(red("{0}% chance to Poison on Melee Weapon Hit")).toMatchObject({ trigger: "on-hit", conditions: ["melee weapon"] });
    expect(red("{0}% chance to Poison on Hit against Bleeding Enemies")).toMatchObject({ trigger: "on-hit", conditions: ["against bleeding enemies"] });
    expect(red("{0}% chance to Poison on Hit if you have at least 150 Devotion")).toMatchObject({ trigger: "on-hit", conditions: ["if you have at least 150 devotion"] });
    expect(red("{0}% chance to Poison for 4 seconds on Hit")).toMatchObject({ trigger: "on-hit", conditions: ["for 4 seconds"], qualifier: "for 4 seconds on Hit" });
    expect(red("{0}% chance to Poison on Hit, lasting 6 seconds")).toMatchObject({ trigger: "on-hit", conditions: ["lasting 6 seconds"] });
    expect(red("{0}% chance to Poison on targets you Hit with Attacks")).toMatchObject({ trigger: "on-hit", conditions: ["attack"] });
    // The core has no trigger word in all of these forms.
    for (const t of ["{0}% chance to Freeze on Hit", "{0}% chance to Freeze on Critical Hit", "{0}% chance to Freeze on Hit with Attacks", "{0}% chance to Freeze when Hit", "{0}% chance to Freeze on Kill", "{0}% chance to Freeze"]) {
      expect(red(t).core).toBe("chance to freeze");
    }
    // A compound form is scoped. Only the plain form is not.
    for (const t of ["{0}% chance to Poison on Critical Hit", "{0}% chance to Poison on Hit with Attacks"]) expect(red(t).qualifier).not.toBeNull();
  });
  it("gives 'when Hit' its own trigger and keeps the stat scoped", () => {
    expect(red("{0}% chance to Freeze when Hit")).toMatchObject({ trigger: "when-hit", conditions: [], qualifier: "when Hit" });
    expect(red("{0}% chance to Freeze when you are Hit")).toMatchObject({ trigger: "when-hit" });
    expect(red("{0}% chance to Freeze when they Hit you")).toMatchObject({ trigger: "when-hit" });
    expect(red("{0}% chance to Freeze when you take a Critical Hit")).toMatchObject({ trigger: "when-hit", conditions: ["crit"] });
    expect(red("{0}% chance to Freeze when you take Cold Damage from a Hit")).toMatchObject({ trigger: "when-hit", conditions: ["cold damage"], qualifier: "when you take Cold Damage from a Hit" });
    expect(red("{0}% chance to Freeze when Hit while Channelling")).toMatchObject({ trigger: "when-hit", conditions: ["while channelling"] });
    expect(red("{0}% chance to Freeze when Hit by an Attack")).toMatchObject({ trigger: "when-hit", conditions: ["attack"] });
  });
  it("gives 'on Kill', 'on Block' and 'on Death' their own triggers and keeps the stat scoped", () => {
    expect(red("{0}% chance to gain a Frenzy Charge on Kill")).toMatchObject({ trigger: "on-kill", conditions: [], qualifier: "on Kill" });
    expect(red("{0}% chance to gain a Frenzy Charge on Kill while holding a Shield")).toMatchObject({ trigger: "on-kill", conditions: ["while holding a shield"] });
    expect(red("{0}% chance to gain a Frenzy Charge on Killing Blow")).toMatchObject({ trigger: "on-kill", conditions: ["killing blow"] });
    expect(red("{0}% chance to gain a Frenzy Charge on Killing a Frozen Enemy")).toMatchObject({ trigger: "on-kill", conditions: ["frozen enemy"] });
    expect(red("{0}% chance to gain Fortify on Block")).toMatchObject({ trigger: "on-block", conditions: [], qualifier: "on Block" });
    expect(red("{0}% chance to gain Fortify for 4 seconds on Block")).toMatchObject({ trigger: "on-block", conditions: ["for 4 seconds"] });
    expect(red("{0}% chance to gain Fortify on Death")).toMatchObject({ trigger: "on-death", qualifier: "on Death" });
    expect(red("{0}% chance to gain Fortify on Death, lasting 3 seconds")).toMatchObject({ trigger: "on-death", conditions: ["lasting 3 seconds"] });
  });
  it("gives every other event clause the trigger 'other'", () => {
    expect(red("{0}% chance to gain Fortify when you Block")).toMatchObject({ trigger: "other", qualifier: "when you Block" });
    expect(red("{0}% chance to gain Fortify when you Kill an Enemy")).toMatchObject({ trigger: "other" });
    expect(red("{0}% chance to gain Fortify when you use a Flask")).toMatchObject({ trigger: "other" });
    expect(red("{0}% chance to gain Fortify when Slain")).toMatchObject({ trigger: "other" });
  });
  it("does not read a clause before the value slot: the trigger stays 'unspecified' and the clause is in the qualifier", () => {
    const r = red("When you Kill a Rare Monster, {0}% chance to gain one of its Modifiers for 10 seconds");
    expect(r.trigger).toBe("unspecified");
    expect(r.conditions).toEqual([]);
    expect(r.qualifier).toContain("When you Kill a Rare Monster,");
    expect(red("When a Player Kills a Rare Monster, they have {0}% chance to gain its Modifiers for 20 seconds").trigger).toBe("unspecified");
    // The same clause after the name core gives a trigger.
    expect(red("{0}% chance to gain a Frenzy Charge on Kill").trigger).toBe("on-kill");
  });
  it("gives 'unspecified' when the text has no trigger clause, and never turns it into on-hit", () => {
    for (const t of [
      "{0}% chance to Freeze",
      "{0}% chance to Shock",
      "{0}% chance to Ignite enemies",
      "{0}% increased Attack Speed",
      "{0}% increased Attack Speed while holding a Shield",
      "{0}% increased Attack Speed per 10 Devotion",
      "{0}% increased Damage with Axes",
      "{0}% chance to Block Attack Damage per Endurance Charge",
      "{0}% increased Damage while on Low Life",
      "{0}% increased Damage when on Full Life",
      "{0}% increased Damage on Consecrated Ground",
      "{0}% increased Damage on Low Life",
      "Allies in your Presence have {0}% increased Attack Speed",
    ]) {
      const r = red(t);
      expect(r.trigger, t).toBe("unspecified");
      expect(r.conditions, t).toEqual([]);
    }
    // The chain form has no trigger.
    expect(red("Skills Chain {0:+d} times")).toMatchObject({ trigger: "unspecified", conditions: [] });
  });
  it("analyses a suffix by itself", () => {
    expect(analyseSuffix(null)).toEqual({ trigger: "unspecified", conditions: [], plainOnHit: false });
    expect(analyseSuffix("on Hit")).toEqual({ trigger: "on-hit", conditions: [], plainOnHit: true });
    expect(analyseSuffix("on hit")).toEqual({ trigger: "on-hit", conditions: [], plainOnHit: true });
    expect(analyseSuffix("on Hit with Attacks")).toMatchObject({ trigger: "on-hit", plainOnHit: false });
    expect(analyseSuffix("from Hits while Phasing")).toMatchObject({ trigger: "unspecified" });
    const all: Trigger[] = ["on-hit", "when-hit", "on-kill", "on-block", "on-death", "other", "unspecified"];
    expect(all).toHaveLength(7);
  });
});

// ---- Part 1c: fixtures for the trigger and the text-read rule ----

function bareData(files: ModifierData["pobFiles"], extra: Partial<ModifierData> = {}): ModifierData {
  return {
    patch: "1.0.0",
    hasUnverifiedPatch: true,
    commits: [
      { sourceId: "ggg-skilltree", commit: "a".repeat(40) },
      { sourceId: "pob-data-poe2", commit: "b".repeat(40) },
      { sourceId: "repoe-poe2", commit: "c".repeat(40) },
    ],
    pobFiles: files,
    mods: new Map(),
    skills: new Map(),
    skillStatEntriesWithoutId: 0,
    ssm: new Map(),
    treeLines: null,
    strictJson: [],
    ...extra,
  };
}

describe("modifier objects: trigger fixture", () => {
  const rows: [string, string][] = [
    ["base_poison_on_hit_%", "{0}% chance to Poison on Hit"],
    ["poison_plain_%", "{0}% chance to Poison"],
    ["poison_crit_%", "{0}% chance to Poison on Critical Hit"],
    ["poison_attack_%", "{0}% chance to Poison on Hit with Attacks"],
    ["freeze_plain_%", "{0}% chance to Freeze"],
    ["freeze_on_hit_%", "{0}% chance to Freeze on Hit"],
    ["freeze_when_hit_%", "{0}% chance to Freeze when Hit"],
    ["freeze_on_kill_%", "{0}% chance to Freeze on Kill"],
    ["ignite_minion_on_hit_%", "Minions have {0}% chance to Ignite on Hit"],
    ["block_other_%", "{0}% chance to Stun when you Block"],
    ["speed_shield_+%", "{0}% increased Attack Speed while holding a Shield"],
    ["speed_plain_+%", "{0}% increased Attack Speed"],
  ];
  const build = (): ModifierSet => {
    const entries: Record<string, { stats: string[]; text: string[] }> = {};
    const index: Record<string, number> = {};
    rows.forEach(([id, text], i) => {
      entries[String(i + 1)] = { stats: [id], text: [text] };
      index[id] = i + 1;
    });
    return buildModifiersFromData(bareData([pobFile("pob-data/poe2/StatDescriptions/stat_descriptions.json", "main", entries, index)]));
  };
  const entry = (set: ModifierSet, id: string) => set.modifiers.flatMap((m) => m.stats).find((x) => x.statId === id)!;

  it("scopes by the trigger form: the plain on-hit is global, the other forms are scoped", () => {
    const set = build();
    expect(modifierSet.safeParse(set).success).toBe(true);
    expect(entry(set, "base_poison_on_hit_%")).toMatchObject({ scope: "global", trigger: "on-hit", conditions: [], qualifier: null });
    expect(entry(set, "poison_crit_%")).toMatchObject({ scope: "scoped", trigger: "on-hit", conditions: ["crit"] });
    expect(entry(set, "poison_attack_%")).toMatchObject({ scope: "scoped", trigger: "on-hit", conditions: ["attack"] });
    expect(entry(set, "freeze_when_hit_%")).toMatchObject({ scope: "scoped", trigger: "when-hit" });
    expect(entry(set, "freeze_on_kill_%")).toMatchObject({ scope: "scoped", trigger: "on-kill" });
    expect(entry(set, "ignite_minion_on_hit_%")).toMatchObject({ scope: "scoped", trigger: "on-hit", qualifier: "Minions have" });
    expect(entry(set, "block_other_%")).toMatchObject({ scope: "scoped", trigger: "other" });
  });
  it("folds 'chance to freeze' and 'chance to freeze on hit' into one core, and keeps INC and CHANCE apart", () => {
    const set = build();
    const f = set.modifiers.find((m) => m.core === "chance to freeze")!;
    expect(f.stats.map((x) => x.statId)).toEqual(["freeze_on_hit_%", "freeze_on_kill_%", "freeze_plain_%", "freeze_when_hit_%"]);
    expect(set.modifiers.some((m) => m.core.includes(" on "))).toBe(false);
    // The speed stats are INC and form one object that has no CHANCE stat.
    expect(set.modifiers.find((m) => m.core === "attack speed")!.stats.map((x) => x.kind)).toEqual(["INC", "INC"]);
  });
  it("resolves a plain word to the on-hit stat and to the unspecified stat of one core, and reports the core as ambiguous", () => {
    const set = build();
    const r = lookupModifier(set, "chance to poison");
    expect(r.status).toBe("resolved");
    if (r.status === "resolved") {
      expect(r.unscopedStats.map((x) => `${x.statId}:${x.trigger}`)).toEqual(["base_poison_on_hit_%:on-hit", "poison_plain_%:unspecified"]);
      expect(r.scopedCount).toBe(2);
    }
    expect(set.summary.triggers.coresWithOnHitAndUnspecifiedUnscoped).toEqual(["chance to freeze", "chance to poison"]);
    expect(set.summary.triggers.coresWithOnHitAndUnspecified).toEqual(["chance to freeze", "chance to poison"]);
    expect(formatModifierReport(set)).toContain("Both unscoped: chance to freeze, chance to poison");
    expect(formatLookup(r)).toContain("trigger on-hit");
  });
  it("counts the trigger 'unspecified' and never gives it to an on-hit stat", () => {
    const set = build();
    const t = set.summary.triggers;
    expect(t.byTrigger).toEqual([
      { value: "on-hit", count: 5 },
      { value: "on-kill", count: 1 },
      { value: "other", count: 1 },
      { value: "unspecified", count: 4 },
      { value: "when-hit", count: 1 },
    ]);
    expect(t.unspecifiedByKind).toEqual([
      { value: "CHANCE", count: 2 },
      { value: "INC", count: 2 },
    ]);
    // The unspecified CHANCE stats: poison_plain and freeze_plain. They are not on-hit.
    expect(t.chanceUnscopedUnspecified).toBe(2);
    expect(t.chanceUnscopedOnHit).toBe(2);
    expect(t.plainOnHitByKind).toEqual([{ value: "CHANCE", count: 2 }]);
    expect(entry(set, "poison_plain_%").trigger).toBe("unspecified");
    expect(entry(set, "freeze_plain_%").trigger).toBe("unspecified");
    expect(entry(set, "speed_shield_+%")).toMatchObject({ trigger: "unspecified", scope: "scoped" });
    expect(formatModifierReport(set)).toContain("unspecified");
  });
});

describe("modifier objects: text-read rule", () => {
  const MAIN = "pob-data/poe2/StatDescriptions/stat_descriptions.json";
  const OTHER = "pob-data/poe2/StatDescriptions/skill_stat_descriptions.json";
  const SPEC = "pob-data/poe2/StatDescriptions/Specific_Skill_Stat_Descriptions/a_skill.json";
  const entry = (set: ModifierSet, id: string) => set.modifiers.flatMap((m) => m.stats).find((x) => x.statId === id);

  it("uses the first entry with a text when the index entry has no text", () => {
    const other = pobFile(
      OTHER,
      "other",
      {
        "1": { stats: ["projectile_speed_+%"], text: ["{0}% increased Projectile Speed"] },
        "2": { stats: ["projectile_speed_+%"] },
        "3": { stats: ["projectile_speed_+%"], text: ["{0}% increased Other Speed"] },
        "4": { stats: ["secondary_min", "secondary_max"] },
        "5": { stats: ["secondary_min", "secondary_max"], text: ["{0} to {1} Chaos Damage"] },
        "6": { stats: ["really_empty_+%"] },
      },
      { "projectile_speed_+%": 2, secondary_min: 4, secondary_max: 4, "really_empty_+%": 6 },
    );
    const main = pobFile(MAIN, "main", { "1": { stats: ["x"], text: ["{0}% increased Foo"] } }, { x: 1 });
    const set = buildModifiersFromData(bareData([main, other]));
    const e = entry(set, "projectile_speed_+%")!;
    expect(e).toMatchObject({ kind: "INC", scope: "global", template: "{0}% increased Projectile Speed", textPick: "first-entry-with-text", textSource: "pob-other" });
    // The two secondary IDs get the text of entry 5. They list two stats, so the rule does not reduce them.
    expect(set.unreduced.filter((u) => u.statId.startsWith("secondary_")).map((u) => `${u.statId}:${u.failure}:${u.template}`)).toEqual([
      "secondary_max:multi-stat:{0} to {1} Chaos Damage",
      "secondary_min:multi-stat:{0} to {1} Chaos Damage",
    ]);
    // An ID with no text in any entry stays unknown.
    expect(set.noTemplate.map((n) => n.statId)).toEqual(["really_empty_+%"]);
    expect(set.summary.textRead).toMatchObject({ idsFixedByFirstEntryWithText: 3, fixedPreviouslyNoTemplate: 3, fixedPreviouslySkillTextOnly: 0, fixedReduced: 1 });
    // The stat entries that came from the index entry have the pick "index-entry".
    expect(entry(set, "x")).toMatchObject({ textPick: "index-entry", textSource: "pob-main" });
  });
  it("does not change an ID that already has a text through an index entry", () => {
    // The main file has an index entry with no text and a later entry with a text. A later file has a text through its index. The later file wins, as before.
    const main = pobFile(MAIN, "main", { "1": { stats: ["a_+%"] }, "2": { stats: ["a_+%"], text: ["{0}% increased Main Fallback"] } }, { "a_+%": 1 });
    const other = pobFile(OTHER, "other", { "1": { stats: ["a_+%"], text: ["{0}% increased Other Text"] } }, { "a_+%": 1 });
    const set = buildModifiersFromData(bareData([main, other]));
    expect(entry(set, "a_+%")).toMatchObject({ template: "{0}% increased Other Text", textPick: "index-entry", textSource: "pob-other" });
    expect(set.summary.textRead.idsFixedByFirstEntryWithText).toBe(0);
  });
  it("takes the fallback of the first file in the order main, other, skill-specific", () => {
    const mk = (file: string, tier: "main" | "other" | "skill-specific", text: string) => pobFile(file, tier, { "1": { stats: ["b_+%"] }, "2": { stats: ["b_+%"], text: [text] } }, { "b_+%": 1 });
    const set = buildModifiersFromData(bareData([mk(MAIN, "main", "{0}% increased Main"), mk(OTHER, "other", "{0}% increased Other"), mk(SPEC, "skill-specific", "{0}% increased Spec")]));
    expect(entry(set, "b_+%")).toMatchObject({ template: "{0}% increased Main", textSource: "pob-main", textPick: "first-entry-with-text" });
    expect(set.summary.textRead.idsFixedByFirstEntryWithText).toBe(1);
    // The rule adds one template for one ID. It does not add a text for each file.
    expect(set.summary.textRead.idsWithDifferentTextsInFiles).toBe(0);
  });
  it("counts an ID with different texts in several files, and keeps the first file in the order main, other, skill-specific", () => {
    const mk = (file: string, tier: "main" | "other" | "skill-specific", text: string) => pobFile(file, tier, { "1": { stats: ["e_+%"], text: [text] } }, { "e_+%": 1 });
    // The first file in the given order has the first template. readModifierData gives the order main, other, skill-specific.
    const set = buildModifiersFromData(bareData([mk(MAIN, "main", "{0}% increased Main"), mk(OTHER, "other", "{0}% increased Other"), mk(SPEC, "skill-specific", "{0}% increased Spec")]));
    expect(entry(set, "e_+%")).toMatchObject({ template: "{0}% increased Main", textSource: "pob-main" });
    expect(set.summary.textRead.idsWithDifferentTextsInFiles).toBe(1);
    expect(formatModifierReport(set)).toContain("Stat IDs with different template texts in two or more files: 1");
  });
  it("replaces a skill stat_text only with a PoB text that the rule finds, and counts it", () => {
    const main = pobFile(MAIN, "main", { "1": { stats: ["c_+%"] }, "2": { stats: ["c_+%"], text: ["{0}% increased Cast Speed"] } }, { "c_+%": 1 });
    const data = bareData([main], { skills: new Map([["c_+%", { skills: 1, text: { template: "{0}% increased Skill Cast Speed", multi: false, skill: "S" } }]]) });
    const set = buildModifiersFromData(data);
    expect(entry(set, "c_+%")).toMatchObject({ template: "{0}% increased Cast Speed", textSource: "pob-main", textPick: "first-entry-with-text" });
    expect(set.summary.textRead).toMatchObject({ idsFixedByFirstEntryWithText: 1, fixedPreviouslyNoTemplate: 0, fixedPreviouslySkillTextOnly: 1 });
  });
  it("counts an ID that has the same text in two files as one text", () => {
    const mk = (file: string, tier: "main" | "other") => pobFile(file, tier, { "1": { stats: ["d_+%"], text: ["{0}% increased Same"] } }, { "d_+%": 1 });
    const set = buildModifiersFromData(bareData([mk(MAIN, "main"), mk(OTHER, "other")]));
    expect(set.summary.textRead.idsWithDifferentTextsInFiles).toBe(0);
  });
  it("gives the skill stat_text the pick 'skill-stat-text'", () => {
    const main = pobFile(MAIN, "main", { "1": { stats: ["x"], text: ["{0}% increased Foo"] } }, { x: 1 });
    const data = bareData([main], { skills: new Map([["s_+%", { skills: 1, text: { template: "{0}% increased Skill Speed", multi: false, skill: "S" } }]]) });
    expect(entry(buildModifiersFromData(data), "s_+%")).toMatchObject({ textSource: "skill-stat-text", textPick: "skill-stat-text" });
  });
});


// ---- Part 1b: a fixture pipeline ----

function pobFile(file: string, tier: "main" | "other" | "skill-specific", entries: Record<string, { stats: string[]; text?: string[] }>, index: Record<string, number>, parent?: string): ReturnType<typeof parsePobFile> {
  const json: Record<string, unknown> = {};
  for (const [k, e] of Object.entries(entries)) {
    json[k] = { stats: e.stats, ...(e.text === undefined ? {} : { "1": e.text.map((t, i) => ({ limit: [[1, "#"]], text: t, ...(i > 0 ? { "1": { k: "negate", v: 1 } } : {}) })) }) };
  }
  for (const [id, n] of Object.entries(index)) json[id] = n;
  if (parent !== undefined) json["parent"] = parent;
  return parsePobFile(file, tier, json);
}

const SHA = (c: string): string => c.repeat(40);

function fixtureData(): ModifierData {
  const main = pobFile(
    "pob-data/poe2/StatDescriptions/stat_descriptions.json",
    "main",
    {
      "1": { stats: ["attack_speed_+%"], text: ["{0}% increased Attack Speed", "{0}% reduced Attack Speed"] },
      "2": { stats: ["local_attack_speed_+%"], text: ["{0}% increased Attack Speed"] },
      "3": { stats: ["allies_in_presence_attack_speed_+%"], text: ["Allies in your Presence have {0}% increased Attack Speed"] },
      "4": { stats: ["area_damage_+%"], text: ["{0}% increased Area Damage", "{0}% reduced Area Damage"] },
      "5": { stats: ["area_damage_taken_from_hits_+%"], text: ["{0}% increased Area Damage taken from Hits"] },
      "6": { stats: ["base_skill_area_of_effect_+%"], text: ["{0}% increased Area of Effect"] },
      "7": { stats: ["critical_strike_chance_+%"], text: ["{0}% increased Critical Hit Chance"] },
      "8": { stats: ["local_critical_strike_chance"], text: ["{0:+d}% to Critical Hit Chance"] },
      "9": { stats: ["number_of_chains"], text: ["Skills Chain {0:+d} times"] },
      "10": { stats: ["temporal_chains_duration_+%"], text: ["{0}% increased Temporal Chains Duration"] },
      "11": { stats: ["local_display_supported_by_level_x_chain"], text: ["Socketed Gems are Supported by Level {0} Chain"] },
      "12": { stats: ["frenzy_charge_duration_+%_per_x"], text: ["{0}% increased Frenzy Charge Duration per Strength"] },
      "13": { stats: ["no_text_stat"] },
      "14": { stats: ["a_stat", "b_stat"], text: ["{0}% and {1}%"] },
      "15": { stats: ["base_chance_to_freeze_%"], text: ["{0}% chance to Freeze"] },
      "16": { stats: ["add_frenzy_charge_on_kill_%_chance"], text: ["{0}% chance to gain a Frenzy Charge on Kill"] },
      "17": { stats: ["block_chance_+%"], text: ["{0}% increased Chance to Block"] },
      "18": { stats: ["additional_block_%"], text: ["{0:+d}% Chance to Block"] },
      "19": { stats: ["intimidate_for_x_seconds_%"], text: ["{0}% chance to Intimidate Enemies for {1} seconds"] },
      "20": { stats: ["bleed_aggravate_chance_%"], text: ["{0}% chance for Bleeding to be Aggravated"] },
    },
    {
      "attack_speed_+%": 1,
      "local_attack_speed_+%": 2,
      "allies_in_presence_attack_speed_+%": 3,
      "area_damage_+%": 4,
      "area_damage_taken_from_hits_+%": 5,
      "base_skill_area_of_effect_+%": 6,
      "critical_strike_chance_+%": 7,
      local_critical_strike_chance: 8,
      number_of_chains: 9,
      "temporal_chains_duration_+%": 10,
      local_display_supported_by_level_x_chain: 11,
      "frenzy_charge_duration_+%_per_x": 12,
      no_text_stat: 13,
      a_stat: 14,
      b_stat: 14,
      "base_chance_to_freeze_%": 15,
      "add_frenzy_charge_on_kill_%_chance": 16,
      "block_chance_+%": 17,
      "additional_block_%": 18,
      "intimidate_for_x_seconds_%": 19,
      "bleed_aggravate_chance_%": 20,
    },
  );
  return {
    patch: "1.0.0",
    hasUnverifiedPatch: true,
    commits: [
      { sourceId: "ggg-skilltree", commit: SHA("a") },
      { sourceId: "pob-data-poe2", commit: SHA("b") },
      { sourceId: "repoe-poe2", commit: SHA("c") },
    ],
    pobFiles: [main],
    mods: new Map([
      ["attack_speed_+%", { mods: 3, domains: new Set(["item"]), textAvailable: true }],
      ["mystery_mod_stat", { mods: 2, domains: new Set(["item"]), textAvailable: false }],
    ]),
    skills: new Map([
      ["attack_speed_+%", { skills: 1, text: null }],
      ["mystery_skill_stat", { skills: 4, text: null }],
      ["skill_only_speed_+%", { skills: 2, text: { template: "{0}% increased Cast Speed", multi: false, skill: "SkillA" } }],
    ]),
    skillStatEntriesWithoutId: 0,
    ssm: new Map([["attack_speed_+%", [{ name: "Speed", type: "INC", flags: 1 }]]]),
    treeLines: ["10% increased Attack Speed", "Something unknown 5"],
    strictJson: [],
  };
}

describe("modifier objects: fixture", () => {
  let set: ModifierSet;
  beforeAll(() => {
    set = buildModifiersFromData(fixtureData());
  });
  it("is valid against the schema and has the 2c version", () => {
    expect(modifierSet.safeParse(set).success).toBe(true);
    expect(set.schemaVersion).toBe("2c.5");
    expect(set.nameRule).toBe("2c.name.5");
  });
  it("groups the stat IDs of one name core under one object, each with kind, scope and source", () => {
    const m = set.modifiers.find((x) => x.core === "attack speed")!;
    expect(m.id).toBe("modifier:attack speed");
    expect(m.name).toBe("Attack Speed");
    expect(m.stats.map((s) => `${s.statId}:${s.kind}:${s.scope}`)).toEqual([
      "allies_in_presence_attack_speed_+%:INC:scoped",
      "attack_speed_+%:INC:global",
      "local_attack_speed_+%:INC:local",
    ]);
    const base = m.stats.find((s) => s.statId === "attack_speed_+%")!;
    expect(base.template).toBe("{0}% increased Attack Speed");
    expect(base.textSource).toBe("pob-main");
    expect(base.evidenceLevel).toBe("main-source");
    expect(base.groupingEvidence).toBe("inferred");
    expect(base.direction).toBe("increase");
    expect(m.evidenceLevel).toBe("main-source");
    expect(m.groupingEvidence).toBe("inferred");
    expect(base.source).toMatchObject({ sourceId: "pob-data-poe2", commit: SHA("b"), file: "pob-data/poe2/StatDescriptions/stat_descriptions.json", key: "attack_speed_+%" });
    expect(base.usedByMods).toBe(3);
    expect(base.usedBySkills).toBe(1);
    expect(m.stats.find((s) => s.scope === "scoped")!.qualifier).toBe("Allies in your Presence have");
  });
  it("keeps INC and FLAT of one core as separate entries", () => {
    const m = set.modifiers.find((x) => x.core === "critical hit chance")!;
    expect(m.stats).toHaveLength(2);
    expect(m.stats.map((s) => s.kind).sort()).toEqual(["FLAT", "INC"]);
    expect(new Set(m.stats.map((s) => s.statId)).size).toBe(2);
  });
  it("gives a CHANCE stat its own kind, and keeps it apart from the INC stat of the same core", () => {
    const f = set.modifiers.find((x) => x.core === "chance to freeze")!;
    expect(f.stats).toHaveLength(1);
    expect(f.stats[0]).toMatchObject({ statId: "base_chance_to_freeze_%", kind: "CHANCE", scope: "global", rule: "chance-to" });
    const b = set.modifiers.find((x) => x.core === "chance to block")!;
    expect(b.stats.map((s) => `${s.statId}:${s.kind}:${s.scope}`)).toEqual(["additional_block_%:CHANCE:global", "block_chance_+%:INC:global"]);
    expect(set.summary.ambiguity.coresWithIncAndChance).toEqual(["chance to block"]);
    expect(set.summary.counts.statEntriesByKind.find((k) => k.value === "CHANCE")?.count).toBe(3);
  });
  it("makes the scope of a 'chance to X on Kill' stat scoped, with the qualifier", () => {
    const g = set.modifiers.find((x) => x.core === "chance to gain a frenzy charge")!;
    expect(g.stats).toHaveLength(1);
    expect(g.stats[0]).toMatchObject({ kind: "CHANCE", scope: "scoped", qualifier: "on Kill" });
    // A plain word does not resolve to a scoped chance stat.
    expect(lookupModifier(set, "chance to gain a frenzy charge")).toMatchObject({ status: "unresolved", reason: "only-scoped" });
  });
  it("resolves a chance word and does not guess a player word", () => {
    const r = lookupModifier(set, "Chance to Freeze");
    expect(r.status).toBe("resolved");
    if (r.status === "resolved") expect(r.unscopedStats.map((s) => s.kind)).toEqual(["CHANCE"]);
    expect(lookupModifier(set, "Freeze chance")).toMatchObject({ status: "unresolved", reason: "no-match" });
    expect(lookupModifier(set, "Crit chance")).toMatchObject({ status: "unresolved", reason: "no-match" });
    expect(lookupModifier(set, "freeze").status).toBe("unresolved");
  });
  it("keeps a chance template with two slots as not reduced", () => {
    expect(set.unreduced.find((u) => u.statId === "intimidate_for_x_seconds_%")?.failure).toBe("multi-slot");
    expect(set.unreduced.find((u) => u.statId === "bleed_aggravate_chance_%")?.failure).toBe("other-form");
    expect(set.summary.reduction.chanceToNotReduced).toEqual([{ value: "multi-slot", count: 1 }]);
    expect(set.summary.reduction.otherFormOtherChance).toBe(1);
  });
  it("does not merge a defence 'taken' stat with the offence stats of the same words", () => {
    const off = set.modifiers.find((x) => x.core === "area damage")!;
    const def = set.modifiers.find((x) => x.core === "area damage taken")!;
    expect(off.taken).toBe(false);
    expect(def.taken).toBe(true);
    expect(off.stats.map((s) => s.statId)).toEqual(["area_damage_+%"]);
    expect(def.stats.map((s) => s.statId)).toEqual(["area_damage_taken_from_hits_+%"]);
    expect(set.modifiers.find((x) => x.core === "area of effect")!.stats.map((s) => s.statId)).toEqual(["base_skill_area_of_effect_+%"]);
  });
  it("gives the chain object only the count stat, never a skill name", () => {
    const m = set.modifiers.find((x) => x.core === "chain")!;
    expect(m.stats.map((s) => s.statId)).toEqual(["number_of_chains"]);
    const all = set.modifiers.flatMap((x) => x.stats.map((s) => s.statId));
    expect(all).not.toContain("local_display_supported_by_level_x_chain");
    expect(set.unreduced.find((u) => u.statId === "local_display_supported_by_level_x_chain")?.failure).toBe("other-form");
    expect(lookupModifier(set, "chain")).toMatchObject({ status: "resolved" });
    expect(lookupModifier(set, "chains").status).toBe("unresolved");
    const tc = lookupModifier(set, "temporal chains");
    expect(tc.status === "resolved" && tc.modifier.core === "chain").toBe(false);
  });
  it("uses a skill stat_text only when no PoB file has a template, and marks the source", () => {
    const m = set.modifiers.find((x) => x.core === "cast speed")!;
    expect(m.stats).toHaveLength(1);
    expect(m.stats[0]).toMatchObject({ statId: "skill_only_speed_+%", textSource: "skill-stat-text", kind: "INC" });
    expect(m.stats[0]!.source).toMatchObject({ sourceId: "repoe-poe2", file: "data/skills.json", key: "SkillA" });
  });
  it("keeps a stat with no template as unknown in the gap report, and never as zero or as a modifier", () => {
    const ids = set.noTemplate.map((n) => n.statId);
    expect(ids).toContain("mystery_mod_stat");
    expect(ids).toContain("mystery_skill_stat");
    expect(ids).toContain("no_text_stat");
    const mystery = set.noTemplate.find((n) => n.statId === "mystery_mod_stat")!;
    expect(mystery).toEqual({ statId: "mystery_mod_stat", inMods: true, inSkills: false, inPobIndex: false, modTextAvailable: false });
    const all = new Set(set.modifiers.flatMap((m) => m.stats.map((s) => s.statId)));
    for (const id of ["mystery_mod_stat", "mystery_skill_stat", "no_text_stat"]) {
      expect(all.has(id)).toBe(false);
      expect(set.unreduced.some((u) => u.statId === id)).toBe(false);
    }
    expect(set.summary.statIds.unionWithNoTemplate).toBe(set.noTemplate.length);
    const report = formatModifierReport(set);
    expect(report).toContain("mystery_mod_stat");
    expect(report).toContain("name unknown");
    expect(JSON.stringify(set.noTemplate)).not.toMatch(/"weight"|"value":0/);
  });
  it("counts the gap numbers from the data", () => {
    const t = set.summary.statIds;
    expect(t.mods).toBe(2);
    expect(t.skills).toBe(3);
    expect(t.pobIndexMain).toBe(21);
    // Union: 21 PoB index IDs + mystery_mod_stat + mystery_skill_stat + skill_only_speed_+%.
    expect(t.union).toBe(24);
    expect(t.unionWithPobTemplate + t.unionWithSkillTextOnly + t.unionWithNoTemplate).toBe(t.union);
    expect(t.unionWithSkillTextOnly).toBe(1);
    expect(set.summary.reduction.failures).toEqual([
      { value: "multi-slot", count: 1 },
      { value: "multi-stat", count: 2 },
      { value: "other-form", count: 2 },
    ]);
    expect(set.summary.skillTreeCheck).toMatchObject({ measured: true, lines: 2, matched: 1 });
    expect(set.summary.skillStatMapCheck).toMatchObject({ statIds: 1, statIdsWithOurEntry: 1, comparable: 1, nameAgree: 1, kindAgree: 1 });
  });
  it("gives the same bytes for the same input", () => {
    expect(serializeModifiers(buildModifiersFromData(fixtureData()))).toBe(serializeModifiers(set));
  });
});

describe("modifier lookup: fixture", () => {
  let set: ModifierSet;
  beforeAll(() => {
    set = buildModifiersFromData(fixtureData());
  });
  it("resolves a plain word to one object, case-insensitive", () => {
    for (const w of ["attack speed", "Attack Speed", "  ATTACK   speed "]) {
      const r = lookupModifier(set, w);
      expect(r.status).toBe("resolved");
      if (r.status === "resolved") {
        expect(r.modifier.core).toBe("attack speed");
        // Only the unscoped stats count.
        expect(r.unscopedStats.map((s) => s.scope).sort()).toEqual(["global", "local"]);
        expect(r.scopedCount).toBe(1);
      }
    }
  });
  it("does not resolve a word that only starts a name core, and lists the cores as a hint", () => {
    const r = lookupModifier(set, "area");
    expect(r).toMatchObject({ status: "unresolved", reason: "no-match", modifierId: null });
    // "area damage taken" has no unscoped stat, so it is no hint.
    if (r.status === "unresolved") {
      expect(r.didYouMean).toEqual(["area damage", "area of effect"]);
      expect(r.detail).toContain("Did you mean: area damage, area of effect?");
    }
    // A prefix is never a resolution: "cast" does not resolve to "cast speed", "attack" not to "attack speed".
    expect(lookupModifier(set, "cast")).toMatchObject({ status: "unresolved", reason: "no-match", didYouMean: ["cast speed"] });
    expect(lookupModifier(set, "attack")).toMatchObject({ status: "unresolved", reason: "no-match", didYouMean: ["attack speed"] });
    expect(lookupModifier(set, "zzz")).toMatchObject({ didYouMean: [] });
  });
  it("lists at most 5 cores as a hint, and says how many more", () => {
    const base = set.modifiers.find((m) => m.core === "attack speed")!;
    const many: ModifierSet = { ...set, modifiers: ["a", "b", "c", "d", "e", "f", "g"].map((x) => ({ ...base, id: `modifier:zz ${x}`, core: `zz ${x}` })) };
    const r = lookupModifier(many, "zz");
    expect(r.status).toBe("unresolved");
    if (r.status === "unresolved") {
      expect(r.didYouMean).toEqual(["zz a", "zz b", "zz c", "zz d", "zz e"]);
      expect(r.detail).toContain("(2 more)");
    }
  });
  it("does not resolve a scoped stat from a plain word", () => {
    // The object "frenzy charge duration" has only a scoped stat.
    const r = lookupModifier(set, "frenzy charge duration");
    expect(r).toMatchObject({ status: "unresolved", reason: "only-scoped", modifierId: "modifier:frenzy charge duration" });
    // "area damage taken" has only a scoped stat too. It never falls back to "area damage".
    expect(lookupModifier(set, "area damage taken")).toMatchObject({ status: "unresolved", reason: "only-scoped" });
    // A scoped phrase does not resolve.
    // The words after the core are the qualifier of a scoped stat of the object.
    expect(lookupModifier(set, "attack speed allies in your presence have")).toMatchObject({ status: "unresolved", reason: "scoped-phrase", modifierId: "modifier:attack speed" });
    // Extra words that no scoped stat has are only a no-match. The reason must not say "scoped phrase".
    const nope = lookupModifier(set, "attack speed per 10 devotion");
    expect(nope).toMatchObject({ status: "unresolved", reason: "no-match", modifierId: null });
    if (nope.status === "unresolved") expect(nope.detail).not.toContain("qualifier");
    expect(lookupModifier(set, "")).toMatchObject({ status: "unresolved", reason: "empty-word" });
    expect(lookupModifier(set, "zzz")).toMatchObject({ status: "unresolved", reason: "no-match" });
  });
  it("prints a lookup", () => {
    expect(formatLookup(lookupModifier(set, "attack speed"))).toContain("modifier:attack speed");
    expect(formatLookup(lookupModifier(set, "area"))).toContain("Did you mean");
    const text = formatLookup(lookupModifier(set, "attack speed"));
    expect(text).toContain("INC increase global");
    expect(text).toContain("Unscoped means no extra words in the text, not that the stat applies to all skills.");
    expect(text).toContain("Evidence: the template text is main-source. The grouping is inferred.");
    expect(formatLookup(lookupModifier(set, "zzz"))).toContain("unresolved");
  });
});

// ---- Part 2: real data ----

describe("modifier objects: real pinned data", () => {
  let set: ModifierSet;
  beforeAll(() => {
    set = loadModifiers({ allowUnverified: true });
  }, 120_000);
  const stat = (core: string, id: string) => set.modifiers.find((m) => m.core === core)?.stats.find((s) => s.statId === id);

  it("carries the 2c schema version and leaves the 2A version alone", () => {
    expect(MODIFIERS_SCHEMA_VERSION).toBe("2c.5");
    expect(set.schemaVersion).toBe("2c.5");
    expect(set.nameRule).toBe("2c.name.5");
    expect(OBJECTS_SCHEMA_VERSION).toBe("2a.5");
    expect(set.hasUnverifiedPatch).toBe(true);
    expect(modifierSet.safeParse(set).success).toBe(true);
    for (const s of set.sources) expect(s.commit).toMatch(/^[0-9a-f]{40}$/);
  });
  it("Attack speed: one object with the global, the local and the scoped stat IDs", () => {
    const r = lookupModifier(set, "Attack speed");
    expect(r.status).toBe("resolved");
    if (r.status !== "resolved") return;
    expect(r.modifier.name).toBe("Attack Speed");
    expect(stat("attack speed", "attack_speed_+%")).toMatchObject({ kind: "INC", scope: "global", textSource: "pob-main" });
    expect(stat("attack speed", "local_attack_speed_+%")).toMatchObject({ kind: "INC", scope: "local" });
    expect(stat("attack speed", "allies_in_presence_attack_speed_+%")).toMatchObject({ scope: "scoped", qualifier: "Allies in your Presence have" });
    expect(stat("attack speed", "attack_speed_+%_per_10_dex")).toMatchObject({ scope: "scoped", qualifier: "per 10 Dexterity" });
    expect(r.unscopedStats.some((s) => s.statId === "attack_speed_+%")).toBe(true);
    expect(r.unscopedStats.some((s) => s.scope === "scoped")).toBe(false);
  });
  it("Area damage: the clean ID, the scoped forms, and no defence stat inside", () => {
    const r = lookupModifier(set, "Area damage");
    expect(r.status).toBe("resolved");
    expect(stat("area damage", "area_damage_+%")).toMatchObject({ kind: "INC", scope: "global" });
    expect(stat("area damage", "area_damage_+%_per_10_devotion")).toMatchObject({ scope: "scoped" });
    expect(stat("area damage", "area_damage_taken_from_hits_+%")).toBeUndefined();
    const def = set.modifiers.find((m) => m.core === "area damage taken")!;
    expect(def.taken).toBe(true);
    expect(def.stats.map((s) => s.statId)).toContain("area_damage_taken_from_hits_+%");
    expect(lookupModifier(set, "area damage taken").status).toBe("unresolved");
    // "Area of Effect" is a different object.
    expect(stat("area of effect", "base_skill_area_of_effect_+%")).toMatchObject({ kind: "INC", scope: "global" });
    expect(stat("area damage", "base_skill_area_of_effect_+%")).toBeUndefined();
  });
  it("Projectile speed: the main ID, and scoped IDs are not counted as the main one", () => {
    const r = lookupModifier(set, "Projectile speed");
    expect(r.status).toBe("resolved");
    expect(stat("projectile speed", "base_projectile_speed_+%")).toMatchObject({ kind: "INC", scope: "global" });
    expect(stat("projectile speed", "minion_projectile_speed_+%")).toMatchObject({ scope: "scoped" });
    if (r.status === "resolved") expect(r.unscopedStats.every((s) => s.scope !== "scoped")).toBe(true);
  });
  it("Chain: the count stats only, with no skill name such as Temporal Chains or Supported by Level N Chain", () => {
    const r = lookupModifier(set, "Chain");
    expect(r.status).toBe("resolved");
    expect(stat("chain", "number_of_chains")).toMatchObject({ kind: "FLAT", scope: "global", rule: "chain-count" });
    expect(stat("chain", "arrow_chains_+")).toMatchObject({ scope: "scoped", qualifier: "Arrows" });
    const chain = set.modifiers.find((m) => m.core === "chain")!;
    for (const s of chain.stats) {
      expect(s.statId).not.toMatch(/temporal_chains|supported_by/);
      expect(s.template).not.toMatch(/Temporal Chains|Supported by/);
      expect(s.template).toMatch(/Chain/);
    }
    expect(set.modifiers.filter((m) => m.core.includes("temporal chains")).every((m) => m.core !== "chain")).toBe(true);
    const tc = lookupModifier(set, "temporal chains");
    expect(tc.status === "resolved" && tc.modifier.core === "chain").toBe(false);
  });
  it("Critical hit chance: the INC and the FLAT stat stay separate entries, named by the text", () => {
    const r = lookupModifier(set, "Critical hit chance");
    expect(r.status).toBe("resolved");
    expect(stat("critical hit chance", "critical_strike_chance_+%")).toMatchObject({ kind: "INC", scope: "global" });
    expect(stat("critical hit chance", "local_critical_strike_chance")).toMatchObject({ kind: "FLAT", scope: "local" });
    // Some PoB files use the older words "Critical Strike Chance". The core alias (D-046) puts these stats in this object, as scoped stats.
    expect(set.modifiers.some((m) => m.core === "critical strike chance")).toBe(false);
    expect(stat("critical hit chance", "critical_strike_chance_+%")!.aliasFrom).toBeUndefined();
  });
  it("Core alias: the 5 old-wording stats sit in 'critical hit chance' as scoped stats and keep their template", () => {
    const obj = set.modifiers.find((m) => m.core === "critical hit chance")!;
    const aliased = obj.stats.filter((s) => s.aliasFrom !== undefined);
    expect(aliased.map((s) => s.statId)).toEqual([
      "critical_strike_chance_+%_with_tinctured_weapons",
      "enemy_additional_critical_strike_chance_against_self",
      "mine_critical_strike_chance_+%_per_power_charge",
      "skill_buff_grants_critical_strike_chance_+%",
      "tinctured_weapon_additional_critical_strike_chance_percent_against_full_life_enemies",
    ]);
    for (const s of aliased) {
      expect(s.aliasFrom).toBe("critical strike chance");
      expect(s.scope).toBe("scoped");
      expect(s.template).toMatch(/Critical Strike Chance/);
    }
    // Only the 5 entries have the field. The other entries of the whole set have no such field (the bytes stay stable).
    const all = set.modifiers.flatMap((m) => m.stats);
    expect(all.filter((s) => s.aliasFrom !== undefined)).toHaveLength(5);
    expect(all.filter((s) => "aliasFrom" in s && s.aliasFrom === undefined)).toHaveLength(0);
    expect(obj.name).toBe("Critical Hit Chance");
    expect(set.summary.aliases).toEqual([
      { from: "critical strike chance", to: "critical hit chance", evidenceLevel: "owner-direction", verifiedInGame: false, decision: "D-046", statEntries: 5, statIds: aliased.map((s) => s.statId) },
    ]);
    expect(formatModifierReport(set)).toContain("Aliases (");
    // The other "critical strike" cores stay apart. The owner did not decide them.
    expect(set.modifiers.filter((m) => m.core.includes("critical strike")).map((m) => m.core)).toEqual([
      "critical strike chance to enemies",
      "critical strike multiplier",
      "critical strikes",
      "melee weapon critical strike multiplier",
    ]);
  });
  it("Core alias: the word 'critical strike chance' resolves to the new object and shows the alias", () => {
    const r = lookupModifier(set, "Critical strike chance");
    expect(r.status).toBe("resolved");
    if (r.status !== "resolved") return;
    expect(r.modifier.id).toBe("modifier:critical hit chance");
    expect(r.alias).toMatchObject({ from: "critical strike chance", to: "critical hit chance", evidenceLevel: "owner-direction", verifiedInGame: false, decision: "D-046" });
    expect(r.word).toBe("critical strike chance");
    const text = formatLookup(r);
    expect(text).toContain('Alias: "critical strike chance" is read as "critical hit chance"');
    expect(text).toContain("owner-direction");
    expect(text).toContain("D-046");
    // The new wording needs no alias.
    const n = lookupModifier(set, "Critical hit chance");
    expect(n.status === "resolved" && n.alias === null && n.modifier.id === r.modifier.id).toBe(true);
    // Other critical strike words get no alias.
    expect(lookupModifier(set, "critical strike multiplier")).toMatchObject({ alias: null });
    expect(lookupModifier(set, "crit chance")).toMatchObject({ status: "unresolved", alias: null });
  });
  it("Core alias: without the alias exactly one core is gone, and the stat IDs do not change", () => {
    const withoutAlias = (): ModifierSet => {
      const data = readModifierData(loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true }));
      const list = CORE_ALIASES as CoreAlias[];
      const saved = list.splice(0, list.length);
      try {
        return buildModifiersFromData(data);
      } finally {
        list.push(...saved);
      }
    };
    const before = withoutAlias();
    expect(CORE_ALIASES).toHaveLength(1);
    const cb = new Set(before.modifiers.map((m) => m.core));
    const ca = new Set(set.modifiers.map((m) => m.core));
    expect([...cb].filter((c) => !ca.has(c))).toEqual(["critical strike chance"]);
    expect([...ca].filter((c) => !cb.has(c))).toEqual([]);
    expect(before.modifiers.length - set.modifiers.length).toBe(1);
    const ids = (s: ModifierSet): string[] => s.modifiers.flatMap((m) => m.stats.map((x) => x.statId)).sort();
    expect(ids(set)).toEqual(ids(before));
    expect(set.summary.counts.statEntries).toBe(before.summary.counts.statEntries);
    // Every object that is not the two cores is equal, byte for byte.
    const byCore = (s: ModifierSet) => new Map(s.modifiers.map((m) => [m.core, JSON.stringify(m)]));
    const bb = byCore(before);
    const aa = byCore(set);
    for (const [core, json] of aa) if (core !== "critical hit chance") expect(bb.get(core), core).toBe(json);
    expect(before.summary.aliases).toEqual([]);
  }, 120_000);
  it("Chance to ...: CHANCE entries from the real data, in the 'chance to' cores", () => {
    expect(stat("chance to shock", "base_chance_to_shock_%")).toMatchObject({ kind: "CHANCE", scope: "global", rule: "chance-to" });
    // The INC and the MORE stat of the same core stay separate entries.
    expect(stat("chance to shock", "shock_chance_+%")).toMatchObject({ kind: "INC", scope: "global" });
    expect(stat("chance to shock", "active_skill_shock_chance_+%_final")).toMatchObject({ kind: "MORE" });
    expect(stat("chance to block", "local_additional_block_chance_%")).toMatchObject({ kind: "CHANCE", scope: "local" });
    expect(stat("chance to gain a frenzy charge", "add_frenzy_charge_on_kill_%_chance")).toMatchObject({ kind: "CHANCE", scope: "scoped", qualifier: "on kill" });
    expect(set.summary.ambiguity.coresWithIncAndChance).toContain("chance to block");
    expect(set.summary.counts.statEntriesByKind.find((k) => k.value === "CHANCE")!.count).toBeGreaterThan(1000);
    // "chance to Poison": the base stat has the text "chance to Poison on Hit". Plain "on Hit" does not make it scoped, so the word resolves to it.
    expect(stat("chance to poison", "base_chance_to_poison_on_hit_%")).toMatchObject({ kind: "CHANCE", scope: "global", trigger: "on-hit", conditions: [] });
    const poison = lookupModifier(set, "chance to poison");
    expect(poison.status).toBe("resolved");
    if (poison.status === "resolved") expect(poison.unscopedStats.map((x) => x.statId)).toEqual(expect.arrayContaining(["base_chance_to_poison_on_hit_%", "poison_chance_+%"]));
    // Compound forms stay scoped, with the trigger on-hit and the conditions.
    expect(stat("chance to poison", "chance_to_poison_on_hit_with_attacks_%")).toMatchObject({ scope: "scoped", trigger: "on-hit", conditions: ["attack"] });
    expect(stat("chance to inflict bleeding", "bleed_on_crit_%")).toMatchObject({ scope: "scoped", trigger: "on-hit", conditions: ["crit"] });
    // The text of the base shock stat has no trigger words. The trigger stays "unspecified". It is not turned into on-hit.
    expect(stat("chance to shock", "base_chance_to_shock_%")).toMatchObject({ scope: "global", trigger: "unspecified", conditions: [] });
    // "chance to Freeze": the base stat has the text "Always Freezes Enemies on Hit" (two stat IDs), which the rule does not reduce. "chance to Ignite": the base stat has the core "chance to ignite enemies" and the qualifier "This Attack and Minions have". So both words still have scoped stats only in this data.
    expect(lookupModifier(set, "chance to freeze")).toMatchObject({ status: "unresolved", reason: "only-scoped" });
    expect(lookupModifier(set, "chance to ignite")).toMatchObject({ status: "unresolved", reason: "only-scoped" });
    expect(stat("chance to ignite enemies", "base_chance_to_ignite_%")).toMatchObject({ scope: "scoped", trigger: "unspecified" });
    // A player word is not guessed.
    for (const w of ["freeze chance", "crit chance", "chance to freeze enemies"]) expect(lookupModifier(set, w).status).toBe("unresolved");
    // "Block chance" and "Chance to Block" are two cores. The rule has no alias.
    expect(set.modifiers.some((m) => m.core === "block chance")).toBe(true);
    expect(set.modifiers.some((m) => m.core === "chance to block")).toBe(true);
  });
  it("Cast speed: the main ID", () => {
    const r = lookupModifier(set, "Cast speed");
    expect(r.status).toBe("resolved");
    expect(stat("cast speed", "base_cast_speed_+%")).toMatchObject({ kind: "INC", scope: "global" });
    expect(stat("cast speed", "attack_speed_+%")).toBeUndefined();
  });
  it("resolves by the exact name core only: 'area', 'speed', 'cast' and 'charge' do not resolve", () => {
    // "area" and "speed" are cores of objects with scoped stats only.
    expect(set.modifiers.find((m) => m.core === "area")?.stats.every((s) => s.scope === "scoped")).toBe(true);
    expect(set.modifiers.find((m) => m.core === "speed")?.stats.every((s) => s.scope === "scoped")).toBe(true);
    // "cast" and "charge" are no core at all.
    expect(set.modifiers.some((m) => m.core === "cast" || m.core === "charge")).toBe(false);
    for (const [w, reason] of [["area", "only-scoped"], ["speed", "only-scoped"], ["cast", "no-match"], ["charge", "no-match"]] as const) {
      const r = lookupModifier(set, w);
      expect(r, w).toMatchObject({ status: "unresolved", reason });
    }
    // The hints name the cores that start with the word. They are not results.
    const area = lookupModifier(set, "area");
    if (area.status === "unresolved") {
      expect(area.didYouMean.length).toBe(5);
      expect(area.didYouMean).toContain("area damage");
      expect(area.didYouMean).toContain("area of effect");
    }
    expect(lookupModifier(set, "speed")).toMatchObject({ didYouMean: ["speed of recoup effects"] });
    expect(lookupModifier(set, "cast")).toMatchObject({ didYouMean: ["cast speed"] });
    expect(lookupModifier(set, "charge")).toMatchObject({ didYouMean: ["charge duration"] });
    // The exact words still resolve.
    for (const w of ["cast speed", "charge duration", "area damage", "area of effect"]) expect(lookupModifier(set, w).status, w).toBe("resolved");
  });
  it("uses the scoped-phrase reason only when a scoped stat has the words, and no-match otherwise", () => {
    expect(lookupModifier(set, "attack speed per 10 dexterity")).toMatchObject({ status: "unresolved", reason: "scoped-phrase", modifierId: "modifier:attack speed" });
    expect(lookupModifier(set, "life leech")).toMatchObject({ status: "unresolved", reason: "no-match", modifierId: null });
  });
  it("gives every stat entry a direction from the template wording, and the stat ID never decides it", () => {
    const all = set.modifiers.flatMap((m) => m.stats);
    for (const s of all) {
      const after = s.template.replace(/^.*?\{\d*(?::[^}]*)?\}/, "");
      // A template with a "reduced" or "less" quantifier right after the slot decreases. One with "increased" or "more" increases. The 2 words never mix.
      if (/^%?\s+(reduced|less)\s/i.test(after)) expect(s.direction, s.statId).toBe("decrease");
      if (/^%?\s+(increased|more|additional|to|chance to)\s/i.test(after)) expect(s.direction, s.statId).toBe("increase");
    }
    // The stat IDs with a minus sign name a reduction. The template wording says "reduced", so they decrease.
    expect(stat("action speed", "action_speed_-%")).toMatchObject({ kind: "INC", direction: "decrease", template: "{0}% reduced Action Speed" });
    expect(stat("mana cost", "display_mana_cost_reduction_%")).toMatchObject({ kind: "INC", direction: "decrease", template: "{0}% reduced Mana Cost" });
    // A stat ID with a plus sign can have a decrease too, when the template says so.
    expect(all.some((s) => s.statId.includes("_+%") && s.direction === "decrease")).toBe(true);
    // The unscoped stats of Attack speed all increase.
    expect(set.modifiers.find((m) => m.core === "attack speed")!.stats.filter((s) => s.scope !== "scoped").every((s) => s.direction === "increase")).toBe(true);
    const total = set.summary.counts.statEntriesByDirection.reduce((a, b) => a + b.count, 0);
    expect(total).toBe(all.length);
    expect(set.summary.counts.statEntriesByDirection.some((d) => d.value === "INC decrease")).toBe(true);
  });
  it("takes the positive range variant: the stat 'chance_to_daze_+%' keeps 'increased', not 'reduced'", () => {
    expect(stat("chance to daze", "chance_to_daze_+%")).toMatchObject({ kind: "INC", direction: "increase", template: "{0}% increased chance to Daze" });
    expect(stat("chance to daze", "chance_to_daze_+%_final")).toMatchObject({ kind: "MORE", direction: "increase", template: "{0}% more chance to Daze" });
    // A stat ID with a minus sign keeps the text of its positive range ("reduced").
    expect(stat("action speed", "action_speed_-%")!.template).toContain("reduced");
  });
  it("reads 'additional increased' as INC and keeps the stat scoped", () => {
    expect(stat("physical damage taken", "sunder_armor_break_extra_magnitude")).toMatchObject({ kind: "INC", direction: "increase", scope: "scoped" });
    expect(set.modifiers.some((m) => m.core === "increased physical damage taken")).toBe(false);
  });
  it("keeps a trigger clause before the slot as a qualifier, with the trigger 'unspecified'", () => {
    const s = set.modifiers.flatMap((m) => m.stats).find((x) => x.statId === "gain_1_rare_monster_mod_on_kill_for_10_seconds_%_chance");
    expect(s).toMatchObject({ scope: "scoped", trigger: "unspecified", conditions: [] });
    expect(s!.qualifier).toContain("When you Kill a Rare Monster");
  });
  it("gives each stat entry an evidence level for the text and one for the grouping", () => {
    const all = set.modifiers.flatMap((m) => m.stats);
    expect(new Set(all.map((s) => s.evidenceLevel))).toEqual(new Set(["main-source"]));
    expect(new Set(all.map((s) => s.groupingEvidence))).toEqual(new Set(["inferred"]));
    // PoB commit 879a078b has a text for each stat that took a skill text before. The tests with made data keep the proof of the skill text.
    expect(new Set(all.map((s) => s.textSource))).toEqual(new Set(["pob-main", "pob-other", "pob-skill-specific"]));
    for (const m of set.modifiers) expect(m.groupingEvidence).toBe("inferred");
    expect(formatModifierReport(set)).toContain("The grouping under the name core is inferred");
  });
  it("keeps a real stat with no template as unknown", () => {
    // A mod stat with no PoB template and no skill text. The name stays unknown.
    const n = set.noTemplate.find((x) => x.statId === "affliction_monster_debuff_action_speed_+%_on_hit");
    expect(n).toMatchObject({ inMods: true, inSkills: false });
    expect(set.modifiers.some((m) => m.stats.some((s) => s.statId === "affliction_monster_debuff_action_speed_+%_on_hit"))).toBe(false);
  });
  it("has gap numbers that add up", () => {
    const t = set.summary.statIds;
    expect(t.unionWithPobTemplate + t.unionWithSkillTextOnly + t.unionWithNoTemplate).toBe(t.union);
    expect(t.noTemplateModsOnly + t.noTemplateSkillsOnly + t.noTemplateBoth).toBeLessThanOrEqual(t.unionWithNoTemplate);
    expect(set.summary.counts.noTemplate).toBe(set.noTemplate.length);
    expect(set.summary.counts.unreduced).toBe(set.unreduced.length);
    expect(set.summary.counts.statEntries + set.unreduced.length).toBe(set.summary.reduction.templates);
    expect(set.summary.counts.statEntries).toBe(set.modifiers.reduce((a, m) => a + m.stats.length, 0));
    for (const d of set.summary.modDomains) expect(d.withTemplate + d.withoutTemplate).toBe(d.statIds);
    expect(set.summary.statIds.mods).toBeGreaterThan(0);
  });
  it("shows that the other PoB files do not repeat the main file", () => {
    const other = set.summary.pobFiles.filter((f) => f.tier !== "main");
    expect(other.length).toBe(set.summary.pobFileTotals.other + set.summary.pobFileTotals.skillSpecific);
    expect(set.summary.pobFileTotals.idsInOtherFilesNotInMain).toBeGreaterThan(0);
    expect(other.some((f) => f.idsNotInMain > 0)).toBe(true);
    expect(other.some((f) => f.differentTemplateFromMain > 0)).toBe(true);
  });
  it("parses both stat_descriptions.json files as strict JSON", () => {
    expect(set.summary.strictJson.length).toBe(2);
    for (const j of set.summary.strictJson) expect(j.parses).toBe(true);
    // The repoe file has English text from commit a81cb433 on. It had none before.
    expect(set.summary.strictJson.find((j) => j.sourceId === "repoe-poe2")!.entriesWithEnglish).toBe(11409);
  });
  it("sorts the objects and the stat IDs, and gives every stat a source", () => {
    const ids = set.modifiers.map((m) => m.id);
    expect(ids).toEqual([...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
    for (const m of set.modifiers) {
      const sids = m.stats.map((s) => s.statId);
      expect(sids).toEqual([...sids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
      for (const s of m.stats) expect(s.source.commit).toMatch(/^[0-9a-f]{40}$/);
    }
    // One stat ID is in at most one object.
    const all = set.modifiers.flatMap((m) => m.stats.map((s) => s.statId));
    expect(new Set(all).size).toBe(all.length);
  });
  it("reads the text of an ID whose index entry has no text (the text-read rule)", () => {
    // The index of skill_stat_descriptions points to an entry with no text. Another entry of the same file has the text.
    expect(stat("projectile speed", "projectile_speed_+%")).toMatchObject({ kind: "INC", scope: "global", template: "{0}% increased Projectile Speed", textPick: "first-entry-with-text", textSource: "pob-other" });
    const ids = set.unreduced.map((u) => u.statId);
    expect(ids).toContain("trap_duration");
    const no = set.noTemplate.map((n) => n.statId);
    for (const id of ["projectile_speed_+%", "trap_duration"]) expect(no).not.toContain(id);
    // PoB commit 879a078b has no text for these IDs in any entry, so they stay unknown.
    for (const id of ["secondary_minimum_chaos_damage", "secondary_maximum_chaos_damage"]) expect(no).toContain(id);
    // On the pinned data the rule fixes these two IDs and no others.
    expect(set.summary.textRead).toMatchObject({ idsFixedByFirstEntryWithText: 2, fixedPreviouslyNoTemplate: 2, fixedPreviouslySkillTextOnly: 0, fixedReduced: 1 });
    // An ID that already had a text keeps it: the main text of the base ID has the pick "index-entry".
    expect(stat("attack speed", "attack_speed_+%")).toMatchObject({ textPick: "index-entry" });
    const picks = new Set(set.modifiers.flatMap((m) => m.stats.map((x) => x.textPick)));
    expect([...picks].sort()).toEqual(["first-entry-with-text", "index-entry"]);
    // The report keeps the line about several texts, and the count is real.
    expect(set.summary.textRead.idsWithDifferentTextsInFiles).toBeGreaterThan(0);
    expect(formatModifierReport(set)).toContain(`Stat IDs with different template texts in two or more files: ${set.summary.textRead.idsWithDifferentTextsInFiles}`);
    expect(formatModifierReport(set)).toContain("Stat IDs with different name cores in two or more files");
  });
  it("gives every stat entry a trigger, and counts 'unspecified' without turning it into on-hit", () => {
    const all = set.modifiers.flatMap((m) => m.stats);
    for (const x of all) {
      expect(["on-hit", "when-hit", "on-kill", "on-block", "on-death", "other", "unspecified"]).toContain(x.trigger);
      if (x.trigger === "unspecified") expect(x.conditions).toEqual([]);
      // The trigger words never stay in the core.
      expect(set.modifiers.find((m) => m.stats.includes(x))!.core).not.toMatch(/ on (hit|kill|block|death)\b| when hit\b/);
    }
    const t = set.summary.triggers;
    const total = t.byTrigger.reduce((a, b) => a + b.count, 0);
    expect(total).toBe(all.length);
    expect(t.byTrigger.find((x) => x.value === "unspecified")!.count).toBe(all.filter((x) => x.trigger === "unspecified").length);
    expect(t.unspecifiedByKind.reduce((a, b) => a + b.count, 0)).toBe(all.filter((x) => x.trigger === "unspecified").length);
    // A plain on-hit stat is unscoped. A compound on-hit stat is scoped.
    for (const x of all) {
      if (x.trigger === "on-hit" && x.conditions.length > 0) expect(x.scope).toBe("scoped");
      if (x.scope !== "scoped" && x.trigger === "on-hit") expect(x.conditions).toEqual([]);
    }
    // The text of the base ID decides. The base ID of Chaos Damage over time has "on Hit" in no text, so it is "unspecified".
    expect(stat("chance to shock", "base_chance_to_shock_%")!.trigger).toBe("unspecified");
    expect(stat("chance to poison", "base_chance_to_poison_on_hit_%")!.trigger).toBe("on-hit");
    expect(stat("chance to gain a frenzy charge", "add_frenzy_charge_on_kill_%_chance")).toMatchObject({ trigger: "on-kill", scope: "scoped" });
    expect(t.chanceUnscopedUnspecified).toBeGreaterThan(0);
    expect(t.plainOnHitByKind.length).toBeGreaterThan(0);
    // Cores with an on-hit stat and an unspecified CHANCE stat are listed, never merged.
    expect(t.coresWithOnHitAndUnspecified).toContain("chance to poison");
    expect(formatModifierReport(set)).toContain("Triggers (the event in the text");
  });
  it("prints a report with the real counts", () => {
    const text = formatModifierReport(set);
    expect(text).toContain(`stat entries ${set.summary.counts.statEntries}`);
    expect(text).toContain("Strict JSON check");
    expect(text).toContain("Cross-check with");
    expect(formatModifierReport(set)).toBe(text);
  });
  it("gives the same bytes in two separate processes", () => {
    const run = (): string =>
      execFileSync(process.execPath, ["--import", "tsx", cliPath, "--allow-unverified", "--json"], { cwd: packageRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024 });
    const a = run();
    const b = run();
    expect(b).toBe(a);
    expect(a).toBe(serializeModifiers(set));
    expect(a).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:/);
    expect(JSON.parse(a).schemaVersion).toBe("2c.5");
    // The field aliasFrom is in the 5 aliased stat entries only.
    expect(a.match(/"aliasFrom"/g)).toHaveLength(5);
  }, 240_000);
});
