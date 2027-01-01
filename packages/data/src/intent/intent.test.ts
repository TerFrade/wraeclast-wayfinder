// Tests of the phase 2B Build Intent layer. They read the real snapshot set in data/ (all sources have patchVerified false).
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { loadObjects } from "../objects/build.js";
import { loadModifiers } from "../objects/modifiers.js";
import type { ModifierSet } from "../objects/modifier-schemas.js";
import type { ObjectSet } from "../objects/schemas.js";
import { MODIFIER_HARD_NOTE, assertHardPreserved, mapIntent, plainNameSkill, snapshotIdOf, serializeMappedIntent, type MappedIntent } from "./map.js";
import { formatIntentReport } from "./report.js";
import { tagDisplayInfo } from "./tag-display.js";
import { weaponClassTable } from "./weapon-check.js";
import { INTENT_SCHEMA_VERSION, parseBuildIntent, type IntentErrorCode } from "./schema.js";
import { checkSynonyms, SYNONYMS, type Synonym } from "./synonyms.js";

const here = fileURLToPath(new URL(".", import.meta.url));
const packageRoot = resolve(here, "..", "..");
const cliPath = join(here, "intent-cli.ts");

let objects: ObjectSet;
beforeAll(() => {
  objects = loadObjects({ allowUnverified: true });
}, 120_000);

/** A valid Build Intent. A test changes one part of it. */
function base(): Record<string, any> {
  return {
    schemaVersion: "2b.1",
    gamePatch: null,
    acquisitionMode: "ssf",
    character: {
      class: { mode: "must_use", requestedName: "Ranger", resolvedId: null },
      ascendancy: { mode: "engine_select", requestedName: null, resolvedId: null },
    },
    unarmed: { mode: "engine_select" },
    weapon: { mode: "must_use", requestedName: "Bow", resolvedId: null },
    target: { mainSkill: { mode: "must_use", requestedName: "Lightning Arrow", sourceType: "gem", resolvedId: null } },
    inspirationSkills: [],
    hardRequirements: [],
    exclusions: [{ requestedMechanic: "Minions", resolvedMechanicId: null, scope: ["skills", "supports"], semanticMatchRequired: true }],
    preferences: [{ mechanic: "Projectile", weight: "high", resolvedMechanicId: null }],
    playstyle: { manualCombatActionLimit: 3, preferSimpleRotation: true, clearFocus: "high", bossFocus: "medium", defensivePreference: "balanced" },
    campaign: { scope: "start_to_endgame", generateMilestones: true, allowTemporaryBridgeSetup: true },
    playerDescription: "I want a bow character. This text is not read.",
  };
}

function mapped(input: Record<string, any>, synonyms?: readonly Synonym[]): MappedIntent {
  const p = parseBuildIntent(input);
  if (!p.ok) throw new Error(JSON.stringify(p.errors));
  return mapIntent(p.intent, objects, synonyms);
}

describe("intent schema: a valid intent", () => {
  it("passes", () => {
    expect(parseBuildIntent(base()).ok).toBe(true);
  });
  it("accepts an absent source type (it means unspecified)", () => {
    const b = base();
    delete b["target"].mainSkill.sourceType;
    const p = parseBuildIntent(b);
    expect(p.ok).toBe(true);
  });
});

describe("intent schema and mapper: main skill source (phase 4.1C)", () => {
  const GEM = "Metadata/Items/Gems/SkillGemSpark";
  const TRIGGERED = "Metadata/Items/Gem/SkillGemUniqueEarthboundTriggeredSpark";
  const input = (schemaVersion: string, requestedName: string, selection?: { recordId: string; snapshotId: string }): Record<string, any> => ({
    ...base(), schemaVersion, target: { mainSkill: { mode: "must_use", requestedName, ...(selection === undefined ? {} : { selection }) } },
  });
  const main = (value: Record<string, any>) => mapped(value).hard.mainSkill;

  it("uses the selected record, and blocks a wrong snapshot or a missing record", () => {
    const snapshotId = snapshotIdOf(objects);
    for (const recordId of [GEM, TRIGGERED]) {
      expect(main(input("4.1c.1", "Spark", { recordId, snapshotId }))).toMatchObject({ status: "resolved", resolvedId: recordId, resolvedName: "Spark", rule: "snapshot-selection", sourceCheck: "gem-found" });
    }
    for (const selection of [{ recordId: GEM, snapshotId: "other" }, { recordId: "gone", snapshotId }]) {
      const m = mapped(input("4.1c.1", "Spark", selection));
      expect(m.hard.mainSkill).toMatchObject({ status: "unresolved", resolvedId: null, reason: "The selected skill record is not present in this snapshot. Select it again." });
      expect(m.summary.blocking).toBe(1);
    }
  });

  it("blocks a record with another name, for the main skill only", () => {
    const selection = { recordId: GEM, snapshotId: snapshotIdOf(objects) };
    expect(main(input("4.1c.1", " sPARK ", selection))).toMatchObject({ status: "resolved", resolvedId: GEM });
    const m = mapped({ ...input("4.1c.1", "Ice Strike", selection), requiredSkills: [{ requestedName: "Ice Strike", selection }], inspirationSkills: [{ requestedName: "Ice Strike", selection }] });
    expect(m.hard.mainSkill).toMatchObject({ status: "unresolved", resolvedId: null, sourceCheck: "gem-not-found", reason: 'The selected skill record has the name "Spark", not "Ice Strike". Select the skill again.' });
    expect(m.summary.blocking).toBe(1);
    expect([m.hard.requiredSkills[0], m.inspiration.skills[0]]).toEqual([expect.objectContaining({ status: "resolved", resolvedId: GEM }), expect.objectContaining({ status: "resolved", resolvedId: GEM })]);
  });

  it("blocks a record that is not in the list of main skills, when the caller gives this list", () => {
    const recordId = "Metadata/Items/Gems/UniqueSkillGemHeraldOfIce";
    const selection = { recordId, snapshotId: snapshotIdOf(objects) };
    const parsed = parseBuildIntent({ ...input("4.1c.1", "Herald of Ice", selection), requiredSkills: [{ requestedName: "Herald of Ice", selection }] });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
    const m = mapIntent(parsed.intent, objects, undefined, null, { mainSkillIds: new Set(["Metadata/Items/Gems/SkillGemHeraldOfIce"]) });
    expect(m.hard.mainSkill).toMatchObject({ status: "unresolved", resolvedId: null, refused: true, reason: "Herald of Ice from this source can only be an additional skill. Choose the Herald of Ice from the main skill list." });
    expect(m.hard.requiredSkills[0]).toMatchObject({ status: "resolved", resolvedId: recordId });
    expect(mapIntent(parsed.intent, objects).hard.mainSkill).toMatchObject({ status: "resolved", resolvedId: recordId });
  });

  it.each(["2b.1", "2g.1", "3b.1"])("reports the field in version %s", (version) => {
    const result = parseBuildIntent(input(version, "Spark", { recordId: GEM, snapshotId: snapshotIdOf(objects) }));
    expect(result).toEqual({ ok: false, errors: [{ path: "schemaVersion", code: "schema_version", message: 'Main skill source selection requires schema "4.1c.1".' }] });
  });

  it("reports a selection without a skill name", () => {
    const value = input("4.1c.1", "Spark", { recordId: GEM, snapshotId: "any" });
    value["target"].mainSkill = { ...value["target"].mainSkill, mode: "engine_select", requestedName: null };
    expect(parseBuildIntent(value)).toMatchObject({ ok: false, errors: [{ path: "target.mainSkill.selection", code: "name_not_allowed" }] });
  });

  it("takes the skill gem for a plain name in the new version only", () => {
    for (const name of ["Spark", "Ember Fusillade", "Withering Presence", "Skeletal Sniper"]) {
      const found = main(input("4.1c.1", name));
      expect(found, name).toMatchObject({ status: "resolved", rule: "skill-gem-default" });
      expect(objects.skills.find((skill) => skill.id === found.resolvedId)?.craftingLevel, name).toBeGreaterThan(0);
      for (const version of ["2b.1", "2g.1", "3b.1"]) expect(main(input(version, name)), `${version} ${name}`).toMatchObject({ status: "ambiguous", resolvedId: null });
    }
    expect(main(input("4.1c.1", "Lightning Bolt"))).toMatchObject({ status: "ambiguous", candidates: expect.arrayContaining(["Metadata/Items/Gems/SkillGemLightningBolt"]) });
  });

  it("does not change the plain name of an additional skill", () => {
    const m = mapped({ ...input("4.1c.1", "Ice Strike"), requiredSkills: [{ requestedName: "Spark" }], inspirationSkills: [{ requestedName: "Spark" }] });
    expect([m.hard.requiredSkills[0]?.status, m.inspiration.skills[0]?.status]).toEqual(["ambiguous", "ambiguous"]);
  });

  it("keeps the skill set for additional skills that each old version uses", () => {
    const status = (schemaVersion: string) => {
      const parsed = parseBuildIntent({ ...base(), schemaVersion, inspirationSkills: [{ requestedName: "Spark" }] });
      if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
      return mapIntent(parsed.intent, objects, undefined, null, { mainSkillIds: new Set([GEM]) }).inspiration.skills[0]?.status;
    };
    expect(["2b.1", "2g.1", "3b.1", "4.1c.1", "4.2b.1"].map(status)).toEqual(["ambiguous", "ambiguous", "resolved", "resolved", "resolved"]);
  });

  it("gives no plain record when no gem or more than one gem has the name", () => {
    const [gem, other, item] = [{ craftingLevel: 1 }, { craftingLevel: 5 }, { craftingLevel: 0 }];
    expect(plainNameSkill([item])).toBe(item);
    expect(plainNameSkill([item, gem, item])).toBe(gem);
    expect(plainNameSkill([item, item])).toBeNull();
    expect(plainNameSkill([gem, other, item])).toBeNull();
    expect(plainNameSkill([])).toBeNull();
  });
});

describe("intent schema and mapper: defences and locked passives", () => {
  const input = (more: Record<string, unknown>, schemaVersion = "4.2b.1"): Record<string, any> => ({ ...base(), schemaVersion, ...more });
  const errors = (more: Record<string, unknown>, schemaVersion?: string) => {
    const parsed = parseBuildIntent(input(more, schemaVersion));
    return parsed.ok ? [] : parsed.errors.map(({ path, code }) => [path, code]);
  };

  it("keeps the two inputs, and changes no other part of the result", () => {
    const defences = { main: "Armour", second: null };
    const m = mapped(input({ defences, lockedPassives: [30, 10] }));
    expect([m.preferences.defences, m.hard.lockedPassives]).toEqual([defences, [30, 10]]);
    const { defences: _defences, ...preferences } = m.preferences;
    const { lockedPassives: _locked, ...hard } = m.hard;
    expect({ ...m, preferences, hard }).toEqual(mapped(input({})));
  });

  it("accepts each older version without them, and refuses them in an older version", () => {
    for (const version of ["2b.1", "2g.1", "3b.1", "4.1c.1"]) {
      expect(errors({}, version), version).toEqual([]);
      expect(errors({ defences: { main: null, second: null } }, version), version).toEqual([["schemaVersion", "schema_version"]]);
      expect(errors({ lockedPassives: [] }, version), version).toEqual([["schemaVersion", "schema_version"]]);
    }
  });

  it("refuses the same defence two times, a wrong main defence, a double lock and a wrong ID", () => {
    expect(errors({ defences: { main: "Evasion", second: "Evasion" } })).toEqual([["defences.second", "duplicate_defence"]]);
    expect(errors({ defences: { main: null, second: "Evasion" } })).toEqual([]);
    expect(errors({ defences: { main: "Block", second: null } })).toEqual([["defences.main", "invalid_value"]]);
    expect(errors({ lockedPassives: [5, 7, 5] })).toEqual([["lockedPassives[2]", "duplicate_passive"]]);
    expect(errors({ lockedPassives: [-1] }).map(([path]) => path)).toEqual(["lockedPassives[0]"]);
  });

  it("stops if a lock is lost on the way", () => {
    const parsed = parseBuildIntent(input({ lockedPassives: [30, 10] }));
    if (!parsed.ok) throw new Error("not valid");
    const out = mapIntent(parsed.intent, objects);
    expect(() => assertHardPreserved(parsed.intent, { ...out, hard: { ...out.hard, lockedPassives: [30] } })).toThrow("lockedPassives");
  });
});

describe("intent schema and mapper: off-hand equipment", () => {
  const equipped = (offHand: string, mainHand = "Dagger"): Record<string, any> => {
    const input = base();
    input["schemaVersion"] = INTENT_SCHEMA_VERSION;
    input["weapon"] = { mode: "must_use", requestedName: mainHand };
    input["offHand"] = { mode: "must_use", requestedName: offHand };
    return input;
  };

  it("accepts a legacy file without an off-hand choice and versions the mapped output", () => {
    const m = mapped(base());
    expect(m.schemaVersion).toBe(INTENT_SCHEMA_VERSION);
    expect(m.hard.offHand).toBeUndefined();
    expect(m.hard.equipmentPair).toBeNull();
  });

  it("requires the current version for an off-hand choice", () => {
    const input = equipped("Buckler");
    input["schemaVersion"] = "2b.1";
    expect(parseBuildIntent(input)).toMatchObject({ ok: false, errors: [{ path: "schemaVersion", code: "schema_version" }] });
  });

  it("checks off-hand mode and name", () => {
    const input = equipped("Buckler");
    input["offHand"].mode = "must_not_use";
    expect(parseBuildIntent(input)).toMatchObject({ ok: false, errors: [{ path: "offHand.mode", code: "invalid_value" }] });
    input["offHand"].mode = "engine_select";
    expect(parseBuildIntent(input)).toMatchObject({ ok: false, errors: [{ path: "offHand.requestedName", code: "name_not_allowed" }] });
    input["offHand"].requestedName = null;
    expect(mapped(input).hard.offHand).toMatchObject({ mode: "engine_select", status: "not-requested" });
  });

  it("resolves the appropriate equipment and retains a confirmed invalid pair", () => {
    const buckler = mapped(equipped("Bucklers"));
    expect(buckler.hard.offHand).toMatchObject({ resolvedId: "Buckler", weaponClass: null, mode: "must_use" });
    expect(buckler.report).toContainEqual(expect.objectContaining({ path: "offHand.requestedName", resolvedType: "offHandItem" }));
    expect(buckler.hard.equipmentPair?.state).toBe("allowed");
    const wand = mapped(equipped("Wand"));
    expect(wand.hard.offHand).toMatchObject({ resolvedId: "Wand", weaponClass: "caster", mode: "must_use" });
    expect(wand.hard.equipmentPair?.state).toBe("conflict");
    expect(wand.report).toContainEqual(expect.objectContaining({ path: "offHand.requestedName", status: "conflict", blocking: true }));
  });

  it("shows a nonblocking warning for a passive-dependent pair", () => {
    const m = mapped(equipped("Wand", "Bow"));
    expect(m.hard.equipmentPair?.state).toBe("warning");
    expect(m.summary.blocking).toBe(0);
    expect(formatIntentReport(m)).toContain("Off-hand warning");
  });

  it("checks Unarmed against a required off-hand weapon even when the main hand is open", () => {
    const input = equipped("Sceptre");
    input["unarmed"].mode = "must_use";
    input["weapon"] = { mode: "engine_select", requestedName: null };
    const m = mapped(input);
    expect(m.hard.equipmentPair).toBeNull();
    expect(m.report).toContainEqual(expect.objectContaining({ path: "offHand.requestedName", status: "conflict", blocking: true, resolvedId: "Sceptre" }));
    input["offHand"].requestedName = "Buckler";
    expect(mapped(input).report.find((e) => e.path === "offHand.requestedName" && e.status === "conflict")).toBeUndefined();
  });
});

describe("intent schema: one test for each error type", () => {
  const cases: [string, (b: Record<string, any>) => void, string, IntentErrorCode][] = [
    ["a missing field", (b) => delete b["acquisitionMode"], "acquisitionMode", "missing_field"],
    ["a missing nested field", (b) => delete b["playstyle"].bossFocus, "playstyle.bossFocus", "missing_field"],
    ["an unknown key", (b) => (b["extra"] = 1), "extra", "unknown_key"],
    ["an unknown nested key", (b) => (b["character"].class.colour = "red"), "character.class.colour", "unknown_key"],
    ["a wrong type", (b) => (b["playerDescription"] = 5), "playerDescription", "invalid_type"],
    ["a wrong type in a list", (b) => (b["preferences"][0].weight = 3), "preferences[0].weight", "invalid_value"],
    ["a bad mode", (b) => (b["weapon"].mode = "prefer"), "weapon.mode", "invalid_value"],
    ["a numeric weight", (b) => (b["preferences"][0].weight = "7"), "preferences[0].weight", "invalid_value"],
    ["a bad weight word", (b) => (b["playstyle"].clearFocus = "very_high"), "playstyle.clearFocus", "invalid_value"],
    ["a bad source type", (b) => (b["target"].mainSkill.sourceType = "vendor"), "target.mainSkill.sourceType", "invalid_value"],
    ["a main skill with mode must_not_use", (b) => (b["target"].mainSkill.mode = "must_not_use"), "target.mainSkill.mode", "invalid_value"],
    ["a bad scope", (b) => (b["exclusions"][0].scope = ["maps"]), "exclusions[0].scope[0]", "invalid_value"],
    ["an empty scope", (b) => (b["exclusions"][0].scope = []), "exclusions[0].scope", "out_of_range"],
    ["a negative manual limit", (b) => (b["playstyle"].manualCombatActionLimit = -1), "playstyle.manualCombatActionLimit", "out_of_range"],
    ["a fractional manual limit", (b) => (b["playstyle"].manualCombatActionLimit = 2.5), "playstyle.manualCombatActionLimit", "invalid_type"],
    ["a blank name", (b) => (b["character"].class.requestedName = "   "), "character.class.requestedName", "invalid_format"],
    ["a wrong schema version", (b) => (b["schemaVersion"] = "draft-0.1"), "schemaVersion", "schema_version"],
    ["a resolved ID in the input", (b) => (b["weapon"].resolvedId = "Bow"), "weapon.resolvedId", "invalid_type"],
    ["must_use without a name", (b) => (b["weapon"].requestedName = null), "weapon.requestedName", "missing_name"],
    ["must_not_use without a name", (b) => ((b["weapon"].mode = "must_not_use"), (b["weapon"].requestedName = null)), "weapon.requestedName", "missing_name"],
    ["engine_select with a name", (b) => (b["character"].ascendancy.requestedName = "Deadeye"), "character.ascendancy.requestedName", "name_not_allowed"],
    [
      "a mechanic in the exclusions and in the preferences",
      (b) => b["preferences"].push({ mechanic: " minions ", weight: "low", resolvedMechanicId: null }),
      "preferences[1].mechanic",
      "mechanic_conflict",
    ],
    [
      "the same mechanic twice in one list",
      (b) => b["preferences"].push({ mechanic: "projectile", weight: "low", resolvedMechanicId: null }),
      "preferences[1].mechanic",
      "duplicate_mechanic",
    ],
  ];
  for (const [label, change, path, code] of cases) {
    it(`rejects ${label}`, () => {
      const b = base();
      change(b);
      const p = parseBuildIntent(b);
      expect(p.ok).toBe(false);
      if (!p.ok) expect(p.errors).toContainEqual(expect.objectContaining({ path, code }));
    });
  }
  it("rejects a value that is not an object", () => {
    const p = parseBuildIntent("text");
    expect(p.ok).toBe(false);
  });
  it("gives the same errors in the same order on each run", () => {
    const b = base();
    b["extra"] = 1;
    delete b["acquisitionMode"];
    expect(JSON.stringify(parseBuildIntent(b))).toBe(JSON.stringify(parseBuildIntent(b)));
  });
});

describe("intent mapper: rules", () => {
  it("resolves exact names to 2A IDs", () => {
    const m = mapped(base());
    expect(m.hard.class.resolvedId).toBe("Metadata/Characters/Dex/DexFour");
    expect(m.hard.class.rule).toBe("exact");
    expect(m.hard.weapon.resolvedId).toBe("Bow");
    expect(m.hard.excludedMechanics[0]).toMatchObject({ resolvedId: "Minion", rule: "exact", mode: "must_not_use" });
    expect(m.preferences.mechanics[0]).toMatchObject({ resolvedId: "Projectile", weight: "high" });
  });
  it("resolves a case-insensitive unique match and names the rule", () => {
    const b = base();
    b["character"].class.requestedName = "ranger";
    const m = mapped(b);
    expect(m.hard.class).toMatchObject({ status: "resolved", rule: "case-insensitive", resolvedId: "Metadata/Characters/Dex/DexFour" });
    expect(m.report.find((e) => e.path === "character.class.requestedName")?.rule).toBe("case-insensitive");
  });
  it("uses the link-mark plural rule and the alias rule for mechanics", () => {
    const b = base();
    b["preferences"] = [
      { mechanic: "Projectiles", weight: "low", resolvedMechanicId: null },
      { mechanic: "Blinded", weight: "medium", resolvedMechanicId: null },
    ];
    const m = mapped(b);
    expect(m.preferences.mechanics[0]).toMatchObject({ resolvedId: "Projectile", rule: "link-mark:plural-s" });
    expect(m.preferences.mechanics[1]).toMatchObject({ resolvedId: "Blind", rule: "link-mark:alias" });
    expect(m.summary.byRule).toMatchObject({ "link-mark:plural-s": 1, "link-mark:alias": 1 });
  });
  it("does not use link-mark rules for a class", () => {
    const b = base();
    b["character"].class.requestedName = "Rangers";
    expect(mapped(b).hard.class.status).toBe("unresolved");
  });
  it("reports an ambiguous name with its candidates and picks none", () => {
    // Two mechanic keywords with one term (ignoring case) make an ambiguous name. The fixture copies a keyword under a new key.
    const kw = objects.keywords.find((k) => k.id === "Projectile")!;
    const fixture: ObjectSet = { ...objects, keywords: [...objects.keywords, { ...kw, id: "ProjectileTwin", term: "projectile" }] };
    const b = base();
    b["preferences"] = [{ mechanic: "PROJECTILE", weight: "high", resolvedMechanicId: null }];
    b["exclusions"] = [];
    const parsed = parseBuildIntent(b);
    if (!parsed.ok) throw new Error("bad fixture");
    const m = mapIntent(parsed.intent, fixture);
    const p = m.preferences.mechanics[0]!;
    expect(p.status).toBe("ambiguous");
    expect(p.resolvedId).toBeNull();
    expect(p.candidates).toEqual(["Projectile", "ProjectileTwin"]);
    const e = m.report.find((x) => x.path === "preferences[0].mechanic")!;
    expect(e).toMatchObject({ status: "ambiguous", blocking: false });
    expect(e.reason).toContain("does not pick one");
  });
  it("reports an unresolved name with the field path and the reason", () => {
    const b = base();
    b["inspirationSkills"] = [{ requestedName: "Not A Real Skill", resolvedId: null }];
    const m = mapped(b);
    const e = m.report.find((x) => x.path === "inspirationSkills[0].requestedName")!;
    expect(e).toMatchObject({ status: "unresolved", section: "inspiration", resolvedId: null, blocking: false });
    expect(e.reason).toContain("Rules tried");
    // The build tags are names of mechanics only.
    expect(e.reason).not.toContain("build tag names");
  });
  it("names the build tag rule for a mechanic that does not resolve", () => {
    const b = base();
    b["preferences"] = [{ mechanic: "Not A Real Mechanic", weight: "high", resolvedMechanicId: null }];
    expect(mapped(b).report.find((x) => x.path === "preferences[0].mechanic")!.reason).toContain("link-mark rules, build tag names, synonym table");
  });
  it("resolves an inspiration skill by exact name", () => {
    const b = base();
    b["inspirationSkills"] = [{ requestedName: "Ice Strike", resolvedId: null }];
    expect(mapped(b).inspiration.skills[0]).toMatchObject({ status: "resolved", resolvedId: "Metadata/Items/Gems/SkillGemIceStrike" });
  });
  it("reports an ascendancy that belongs to another class as a conflict", () => {
    const b = base();
    b["character"].ascendancy = { mode: "must_use", requestedName: "Amazon", resolvedId: null };
    const m = mapped(b);
    expect(m.report).toContainEqual(expect.objectContaining({ path: "character.ascendancy", status: "conflict", blocking: true }));
  });
  it("keeps the player description as written", () => {
    expect(mapped(base()).playerDescription).toBe(base()["playerDescription"]);
  });
});

describe("intent mapper: synonym table", () => {
  const syn: Synonym = { from: "Quarterstaff", toType: "weaponType", toId: "Warstaff", evidence: "Test entry only.", evidenceLevel: "owner-statement" };
  it("ships entries that point at real objects", () => {
    expect(checkSynonyms(SYNONYMS, objects)).toEqual([]);
  });
  it("ships Quarterstaff to Warstaff with main-source evidence, and no synonym for Chaining, Attack speed or Area damage", () => {
    const q = SYNONYMS.find((x) => x.from === "Quarterstaff")!;
    expect(q).toMatchObject({ toType: "weaponType", toId: "Warstaff", evidenceLevel: "main-source" });
    expect(q.evidence).toContain("item_classes.json");
    for (const w of ["chaining", "attack speed", "area damage"]) expect(SYNONYMS.some((x) => x.from.toLowerCase() === w)).toBe(false);
  });
  it("resolves Quarterstaff to Warstaff by the shipped synonym", () => {
    const b = base();
    b["weapon"].requestedName = "Quarterstaff";
    const m = mapped(b);
    expect(m.hard.weapon).toMatchObject({ status: "resolved", resolvedId: "Warstaff", rule: "synonym", weaponClass: "martial" });
    expect(m.report.find((e) => e.path === "weapon.requestedName")).toMatchObject({ evidenceLevel: "main-source" });
  });
  it("finds the problems of a bad table", () => {
    const bad: Synonym[] = [
      { ...syn, toId: "NoSuchWeapon" },
      { ...syn, from: "x", evidence: " " },
    ];
    const p = checkSynonyms(bad, objects);
    expect(p.some((x) => x.includes("no weaponType object"))).toBe(true);
    expect(p.some((x) => x.includes("evidence text is blank"))).toBe(true);
  });
  it("is the last rule: a name with no other match uses the synonym and shows its evidence", () => {
    const b = base();
    b["weapon"].requestedName = "quarterstaff";
    expect(mapped(b, []).hard.weapon.status).toBe("unresolved");
    const m = mapped(b, [syn]);
    expect(m.hard.weapon).toMatchObject({ status: "resolved", resolvedId: "Warstaff", rule: "synonym" });
    const e = m.report.find((x) => x.path === "weapon.requestedName")!;
    expect(e).toMatchObject({ rule: "synonym", evidence: "Test entry only.", evidenceLevel: "owner-statement" });
    expect(formatIntentReport(m)).toContain("rule synonym");
  });
  it("does not override an exact match", () => {
    const b = base();
    const other: Synonym = { ...syn, from: "Bow", toId: "Wand" };
    expect(mapped(b, [other]).hard.weapon).toMatchObject({ resolvedId: "Bow", rule: "exact" });
  });
  it("does not use a synonym of the wrong type", () => {
    const b = base();
    b["character"].class.requestedName = "Archer";
    const m = mapped(b, [{ from: "Archer", toType: "keyword", toId: "Projectile", evidence: "Test entry only.", evidenceLevel: "owner-statement" }]);
    expect(m.hard.class).toMatchObject({ status: "unresolved", resolvedId: null });
    expect(m.hard.class.reason).toContain("target type is keyword");
  });
  it("reports a synonym with two targets as ambiguous", () => {
    const b = base();
    b["weapon"].requestedName = "stick";
    const two: Synonym[] = [
      { ...syn, from: "stick", toId: "Warstaff" },
      { ...syn, from: "Stick", toId: "Staff" },
    ];
    expect(mapped(b, two).hard.weapon).toMatchObject({ status: "ambiguous", candidates: ["Staff", "Warstaff"] });
  });
});

describe("intent mapper: mechanic index (D-041)", () => {
  const pref = (name: string): ReturnType<typeof mapped> => {
    const b = base();
    b["exclusions"] = [];
    b["preferences"] = [{ mechanic: name, weight: "low", resolvedMechanicId: null }];
    return mapped(b);
  };
  for (const [name, id] of [["Lightning damage", "Lightning"], ["Fire damage", "Fire"], ["Cold damage", "Cold"]] as const) {
    it(`resolves "${name}" to the keyword ${id} by the case-insensitive rule`, () => {
      expect(pref(name).preferences.mechanics[0]).toMatchObject({ status: "resolved", resolvedId: id, rule: "case-insensitive" });
    });
  }
  it("holds only keywords of class mechanic in the index", () => {
    const m = pref("Lightning damage");
    expect(m.preferences.mechanics[0]!.candidates).toEqual([]);
    // The class values of the 2A data decide. A non-mechanic keyword never resolves.
    for (const k of objects.keywords.filter((x) => x.class !== "mechanic" && x.term !== "").slice(0, 50)) {
      const r = pref(k.term).preferences.mechanics[0]!;
      if (r.status === "resolved") expect(objects.keywords.find((x) => x.id === r.resolvedId)!.class).toBe("mechanic");
    }
  });
  it("reports a name that fits only non-mechanic keywords as Not a mechanic, and does not drop it", () => {
    const m = pref("Cold Rune");
    expect(m.preferences.mechanics[0]).toMatchObject({ status: "unresolved", resolvedId: null });
    const e = m.report.find((x) => x.path === "preferences[0].mechanic")!;
    expect(e.reason).toContain("Not a mechanic");
    expect(e.reason).toContain("ColdRune (class non-mechanic)");
    expect(m.report.some((x) => x.requestedName === "Cold Rune")).toBe(true);
  });
  it("keeps a required non-mechanic name as a blocking hard requirement", () => {
    const b = base();
    b["hardRequirements"] = [{ requestedMechanic: "Cold Rune", resolvedMechanicId: null, scope: ["skills"], semanticMatchRequired: true }];
    const m = mapped(b);
    expect(m.hard.requiredMechanics[0]).toMatchObject({ mode: "must_use", status: "unresolved" });
    expect(m.report.find((x) => x.path === "hardRequirements[0].requestedMechanic")).toMatchObject({ blocking: true });
  });
});

describe("intent mapper: tag display names (D-041)", () => {
  const pref = (name: string): ReturnType<typeof mapped> => {
    const b = base();
    b["exclusions"] = [];
    b["preferences"] = [{ mechanic: name, weight: "low", resolvedMechanicId: null }];
    return mapped(b);
  };
  const names = (): Map<string, Set<string>> => {
    const n = new Map<string, Set<string>>();
    for (const k of objects.keywords) {
      if (k.class !== "mechanic") continue;
      for (const x of [k.id, k.term]) if (x !== "") n.set(x.toLowerCase(), (n.get(x.toLowerCase()) ?? new Set<string>()).add(k.id));
    }
    return n;
  };
  it("resolves Chaining to Chain by the rule tag-display (gem_tags.json key chaining = [Chain|Chaining])", () => {
    const t = objects.tags.find((x) => x.id === "chaining")!;
    expect(t).toMatchObject({ display: "Chaining", keywordId: "Chain" });
    const m = pref("Chaining");
    expect(m.preferences.mechanics[0]).toMatchObject({ status: "resolved", resolvedId: "Chain", rule: "tag-display" });
    expect(m.summary.byRule).toMatchObject({ "tag-display": 1 });
    expect(pref("chaining").preferences.mechanics[0]).toMatchObject({ resolvedId: "Chain", rule: "tag-display" });
  });
  it("adds the display names that no mechanic keyword has, and finds no twin among the tags", () => {
    const i = tagDisplayInfo(objects, names());
    expect(i.added).toContain("Chaining");
    expect(i.added.length).toBeGreaterThan(0);
    expect(i.twins.filter((x) => x.kind === "same-display")).toEqual([]);
  });
  it("reports a twin: a display name that two keywords can reach", () => {
    const i = tagDisplayInfo(objects, names());
    expect(i.twins).toContainEqual({ display: "Pack", keywordIds: ["Pack", "PackCompanion"], kind: "other-keyword-name" });
  });
  it("keeps two tags with one display name and two keywords ambiguous", () => {
    const t = objects.tags.find((x) => x.id === "chaining")!;
    const fixture: ObjectSet = { ...objects, tags: [...objects.tags, { ...t, id: "chaining2", keywordId: "Projectile" }] };
    const b = base();
    b["exclusions"] = [];
    b["preferences"] = [{ mechanic: "Chaining", weight: "low", resolvedMechanicId: null }];
    const p = parseBuildIntent(b);
    if (!p.ok) throw new Error("bad fixture");
    const m = mapIntent(p.intent, fixture);
    expect(m.preferences.mechanics[0]).toMatchObject({ status: "ambiguous", candidates: ["Chain", "Projectile"] });
  });
  it("leaves Attack speed and Area damage unresolved and says there is no stat layer", () => {
    for (const n of ["Attack speed", "Area damage"]) {
      const m = pref(n);
      expect(m.preferences.mechanics[0]).toMatchObject({ status: "unresolved" });
      expect(m.preferences.mechanics[0]!.reason).toContain("No stat layer in 2A");
    }
  });
});

describe("intent mapper: weapon and Unarmed check (D-041)", () => {
  const withWeapon = (weapon: string | null, weaponMode: string, unarmedMode: string): Record<string, any> => {
    const b = base();
    b["weapon"] = { mode: weaponMode, requestedName: weapon, resolvedId: null };
    b["unarmed"] = { mode: unarmedMode };
    return b;
  };
  const conflicts = (m: MappedIntent) => m.report.filter((e) => e.status === "conflict");
  it("guards the weapon names in the text of the two keywords", () => {
    const t = weaponClassTable(objects);
    expect(t.problems).toEqual([]);
    expect(t.casterNames).toEqual(["Sceptres", "Staves", "Wands"]);
    expect(t.casterNamesWithoutType).toEqual([]);
    for (const n of t.casterNames) expect(objects.weaponTypes.some((w) => w.name === n)).toBe(true);
    expect(t.martialKeys).toEqual(["Axe", "Bow", "Claw", "Crossbow", "Dagger", "Flail", "Mace", "Quarterstaff", "Spear", "Sword", "Talisman", "Trap"]);
  });
  it("joins Trap to the weapon type TrapTool, which is Martial", () => {
    const t = weaponClassTable(objects);
    expect(t.martialKeysWithoutType).toEqual([]);
    expect(t.byId.get("TrapTool")).toBe("martial");
    for (const n of ["Traps", "Trap"]) {
      const b = base();
      b["weapon"].requestedName = n;
      const m = mapped(b);
      expect(m.hard.weapon).toMatchObject({ status: "resolved", resolvedId: "TrapTool", weaponClass: "martial" });
    }
  });
  it("reports a blocking conflict for Trap with Unarmed must_use (Trap is Martial by the keyword)", () => {
    const m = mapped(withWeapon("Trap", "must_use", "must_use"));
    expect(conflicts(m)).toEqual([expect.objectContaining({ blocking: true, resolvedId: "TrapTool" })]);
    expect(conflicts(m)[0]!.reason).toContain("Martial");
  });
  it("gives a family name more than one candidate and never picks one", () => {
    for (const [n, cands] of [["Sword", ["One Hand Sword", "Two Hand Sword"]], ["Swords", ["One Hand Sword", "Two Hand Sword"]], ["mace", ["One Hand Mace", "Two Hand Mace"]], ["Axe", ["One Hand Axe", "Two Hand Axe"]]] as const) {
      const m = mapped(withWeapon(n, "must_use", "engine_select"));
      expect(m.hard.weapon).toMatchObject({ status: "ambiguous", resolvedId: null, candidates: cands, familyMatch: true, weaponClass: null });
      expect(m.hard.weapon.reason).toContain("Family name: all references in the game data use the family, not the hand");
      const e = m.report.find((x) => x.path === "weapon.requestedName")!;
      expect(e).toMatchObject({ status: "ambiguous", rule: "weapon-family", familyMatch: true, blocking: true });
      expect(m.summary.blocking).toBe(1);
      expect(serializeMappedIntent(m)).toContain('"familyMatch": true');
    }
    expect(mapped(withWeapon("Axe", "must_use", "engine_select")).hard.weapon.reason).toContain("One Hand Axe not-in-game, Two Hand Axe not-in-game");
  });
  it("keeps an exact hand name exact, and a must_not_use family name blocks like any hard ambiguous name", () => {
    expect(mapped(withWeapon("One Hand Sword", "must_use", "engine_select")).hard.weapon).toMatchObject({ status: "resolved", resolvedId: "One Hand Sword", rule: "exact" });
    const m = mapped(withWeapon("Sword", "must_not_use", "engine_select"));
    expect(m.hard.weapon.status).toBe("ambiguous");
    expect(m.summary.blocking).toBe(1);
  });
  it("reports a blocking conflict for the family name Sword with Unarmed must_use, with every candidate in conflict", () => {
    const m = mapped(withWeapon("Sword", "must_use", "must_use"));
    const c = conflicts(m);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ blocking: true, candidates: ["One Hand Sword", "Two Hand Sword"], resolvedId: null });
    expect(c[0]!.reason).toContain("every candidate conflicts");
    expect(m.summary.blocking).toBe(2);
  });
  it("blocks a must_use weapon that is not in the game, and keeps the resolved ID", () => {
    for (const n of ["Claw", "One Hand Axe"]) {
      const m = mapped(withWeapon(n, "must_use", "engine_select"));
      const e = m.report.find((x) => x.path === "weapon.requestedName")!;
      expect(e).toMatchObject({ status: "resolved", blocking: true, notInGame: true, resolvedId: n });
      expect(e.note).toContain(`weapon type ${n} is not in the game (owner-verified in game (2026-12-16))`);
      expect(m.hard.weapon).toMatchObject({ status: "resolved", resolvedId: n });
      expect(m.summary).toMatchObject({ blocking: 1, hardNotInGame: 1 });
      expect(formatIntentReport(m)).toContain("not in the game");
    }
  });
  it("counts a family match with every candidate not in the game (Axe), and not a mixed family (Sword)", () => {
    const a = mapped(withWeapon("Axe", "must_use", "engine_select"));
    expect(a.hard.weapon.status).toBe("ambiguous");
    expect(a.summary).toMatchObject({ blocking: 1, hardNotInGame: 1 });
    expect(a.report.find((x) => x.path === "weapon.requestedName")).toMatchObject({ status: "ambiguous", notInGame: true, blocking: true });
    expect(a.report.find((x) => x.path === "weapon.requestedName")!.note).toContain("every candidate is not in the game");
    const s = mapped(withWeapon("Sword", "must_use", "engine_select"));
    expect(s.summary).toMatchObject({ blocking: 1, hardNotInGame: 0 });
    expect(s.report.find((x) => x.path === "weapon.requestedName")!.notInGame).toBeUndefined();
    const n = mapped(withWeapon("Axe", "must_not_use", "engine_select"));
    expect(n.summary.hardNotInGame).toBe(0);
    expect(n.notes.some((x) => x.includes("every candidate is not in the game"))).toBe(true);
  });
  it("accepts Crossbow must_use and gives only a note for Flail must_not_use", () => {
    const c = mapped(withWeapon("Crossbow", "must_use", "engine_select"));
    expect(c.summary).toMatchObject({ blocking: 0, hardNotInGame: 0 });
    const f = mapped(withWeapon("Flail", "must_not_use", "engine_select"));
    expect(f.summary).toMatchObject({ blocking: 0, hardNotInGame: 0 });
    expect(f.hard.weapon).toMatchObject({ status: "resolved", resolvedId: "Flail" });
    expect(f.notes.some((n) => n.includes("weapon type Flail is not in the game"))).toBe(true);
    expect(f.report.find((x) => x.path === "weapon.requestedName")).toMatchObject({ notInGame: true, blocking: false });
  });
  it("joins the Martial keys to the one-hand and two-hand types, and Quarterstaff to Warstaff", () => {
    const c = weaponClassTable(objects).byId;
    for (const id of ["One Hand Sword", "Two Hand Sword", "One Hand Axe", "Two Hand Axe", "One Hand Mace", "Two Hand Mace", "Warstaff", "Bow"]) expect(c.get(id)).toBe("martial");
    for (const id of ["Sceptre", "Staff", "Wand"]) expect(c.get(id)).toBe("caster");
    expect(c.get("Unarmed")).toBe("unarmed");
  });
  it("reports a blocking conflict for Bow with Unarmed must_use", () => {
    const m = mapped(withWeapon("Bow", "must_use", "must_use"));
    expect(conflicts(m)).toEqual([expect.objectContaining({ path: "weapon.requestedName", section: "hard", blocking: true, resolvedId: "Bow" })]);
    expect(conflicts(m)[0]!.reason).toContain("unarmed.mode");
    expect(conflicts(m)[0]!.reason).toContain("Martial");
    expect(m.hard.weapon.weaponClass).toBe("martial");
    expect(m.hard.weapon.mode).toBe("must_use");
    expect(m.hard.unarmed.mode).toBe("must_use");
    expect(m.summary.blocking).toBe(1);
  });
  it("reports a blocking conflict for Wand with Unarmed must_use", () => {
    const m = mapped(withWeapon("Wand", "must_use", "must_use"));
    expect(conflicts(m)).toHaveLength(1);
    expect(conflicts(m)[0]!.reason).toContain("Caster");
    expect(m.hard.weapon.weaponClass).toBe("caster");
  });
  it("reports no conflict for the weapon Unarmed with Unarmed must_use", () => {
    const m = mapped(withWeapon("Unarmed", "must_use", "must_use"));
    expect(conflicts(m)).toEqual([]);
    expect(m.hard.weapon).toMatchObject({ resolvedId: "Unarmed", weaponClass: "unarmed" });
    expect(m.notes).toEqual([expect.stringContaining("gamePatch")]);
  });
  it("reports no conflict when the engine selects the weapon or the Unarmed state", () => {
    expect(conflicts(mapped(withWeapon(null, "engine_select", "must_use")))).toEqual([]);
    expect(conflicts(mapped(withWeapon("Bow", "must_use", "engine_select")))).toEqual([]);
    expect(conflicts(mapped(withWeapon("Bow", "must_use", "must_not_use")))).toEqual([]);
  });
  it("reports no conflict for a weapon must_not_use with Unarmed must_use", () => {
    const m = mapped(withWeapon("Bow", "must_not_use", "must_use"));
    expect(conflicts(m)).toEqual([]);
    expect(m.summary.blocking).toBe(0);
  });
  it("gives a note, not a conflict, for a weapon type in neither list", () => {
    // The fixture changes the keyword of Bow, so Bow is no Martial type and no Caster type.
    const fixture: ObjectSet = { ...objects, weaponTypes: objects.weaponTypes.map((w) => (w.id === "Bow" ? { ...w, keywordId: "NoSuchKeyword" } : w)) };
    const p = parseBuildIntent(withWeapon("Bow", "must_use", "must_use"));
    if (!p.ok) throw new Error("bad fixture");
    const m = mapIntent(p.intent, fixture);
    expect(m.hard.weapon.weaponClass).toBe("unknown");
    expect(m.report.filter((e) => e.status === "conflict")).toEqual([]);
    expect(m.summary.blocking).toBe(0);
    expect(m.notes.some((n) => n.includes("neither the Martial list nor the Caster list"))).toBe(true);
    expect(formatIntentReport(m)).toContain("Note: Weapon and Unarmed not checked");
  });
  it("keeps the check working when the weapon resolves by a synonym", () => {
    const m = mapped(withWeapon("quarterstaff", "must_use", "must_use"));
    expect(conflicts(m)).toHaveLength(1);
  });
});

describe("intent schema: campaign scope (D-041)", () => {
  for (const scope of ["start_to_endgame", "endgame_only"]) {
    it(`accepts ${scope}`, () => {
      const b = base();
      b["campaign"].scope = scope;
      expect(parseBuildIntent(b).ok).toBe(true);
      expect(mapped(b).campaign.scope).toBe(scope);
    });
  }
  it("rejects another scope", () => {
    const b = base();
    b["campaign"].scope = "act_1_only";
    const p = parseBuildIntent(b);
    expect(p.ok).toBe(false);
    if (!p.ok) expect(p.errors).toContainEqual(expect.objectContaining({ path: "campaign.scope", code: "invalid_value" }));
  });
});

describe("intent mapper: hard requirement guard", () => {
  it("keeps an unresolved must_use name as a hard requirement and never moves it to a preference", () => {
    const b = base();
    b["character"].class.requestedName = "Archer";
    const m = mapped(b);
    expect(m.hard.class).toMatchObject({ mode: "must_use", status: "unresolved", resolvedId: null });
    expect(m.report.find((e) => e.path === "character.class.requestedName")).toMatchObject({ section: "hard", blocking: true });
    expect(m.summary.blocking).toBe(1);
    // The preferences are the same as in a run with a good class name.
    expect(m.preferences).toEqual(mapped(base()).preferences);
    expect(JSON.stringify(m.preferences)).not.toContain("Archer");
    expect(JSON.stringify(m.inspiration)).not.toContain("Archer");
  });
  it("keeps an unresolved must_not_use mechanic hard and blocking", () => {
    const b = base();
    b["exclusions"] = [{ requestedMechanic: "Zombies of doom", resolvedMechanicId: null, scope: ["skills"], semanticMatchRequired: true }];
    const m = mapped(b);
    expect(m.hard.excludedMechanics[0]).toMatchObject({ mode: "must_not_use", status: "unresolved" });
    expect(m.report.find((e) => e.path === "exclusions[0].requestedMechanic")).toMatchObject({ blocking: true, section: "hard" });
    expect(m.preferences.mechanics.map((x) => x.requestedName)).toEqual(["Projectile"]);
  });
  it("keeps the manual combat action limit as a hard constraint", () => {
    const m = mapped(base());
    expect(m.hard.manualCombatActionLimit).toBe(3);
    expect(Object.keys(m.preferences.playstyle)).not.toContain("manualCombatActionLimit");
  });
  it("keeps a resolved must_use name out of the preferences", () => {
    const m = mapped(base());
    expect(m.preferences.mechanics.map((x) => x.requestedName)).toEqual(["Projectile"]);
    expect(m.hard.requiredMechanics).toEqual([]);
  });
  it("keeps a must_use mechanic hard", () => {
    const b = base();
    b["hardRequirements"] = [{ requestedMechanic: "Projectile", resolvedMechanicId: null, scope: ["skills"], semanticMatchRequired: true }];
    b["preferences"] = [];
    const m = mapped(b);
    expect(m.hard.requiredMechanics[0]).toMatchObject({ mode: "must_use", resolvedId: "Projectile" });
    expect(m.preferences.mechanics).toEqual([]);
  });
  it("throws when a mapped result lost a hard mode", () => {
    const p = parseBuildIntent(base());
    if (!p.ok) throw new Error("bad fixture");
    const m = mapIntent(p.intent, objects);
    const broken: MappedIntent = { ...m, hard: { ...m.hard, weapon: { ...m.hard.weapon, mode: "engine_select" } } };
    expect(() => assertHardPreserved(p.intent, broken)).toThrow(/hard requirement changed/);
    const moved: MappedIntent = { ...m, preferences: { ...m.preferences, mechanics: [] } };
    expect(() => assertHardPreserved(p.intent, moved)).toThrow(/preferences/);
  });
});

describe("intent mapper: conflicts after resolution", () => {
  it("reports a required mechanic and an exclusion that resolve to one ID", () => {
    const b = base();
    b["hardRequirements"] = [{ requestedMechanic: "Projectile", resolvedMechanicId: null, scope: ["skills"], semanticMatchRequired: true }];
    b["exclusions"] = [{ requestedMechanic: "Projectiles", resolvedMechanicId: null, scope: ["skills"], semanticMatchRequired: true }];
    b["preferences"] = [];
    expect(parseBuildIntent(b).ok).toBe(true);
    const m = mapped(b);
    const c = m.report.find((e) => e.status === "conflict")!;
    expect(c).toMatchObject({ path: "exclusions[0].requestedMechanic", section: "hard", resolvedId: "Projectile", blocking: true });
    expect(c.reason).toContain("hardRequirements[0].requestedMechanic");
    expect(m.summary.blocking).toBe(1);
    expect(m.hard.requiredMechanics[0]!.mode).toBe("must_use");
    expect(m.hard.excludedMechanics[0]!.mode).toBe("must_not_use");
  });
  it("reports a preference and an exclusion that resolve to one ID", () => {
    const b = base();
    b["preferences"] = [{ mechanic: "Minion", weight: "low", resolvedMechanicId: null }];
    const m = mapped(b);
    expect(m.report.find((e) => e.status === "conflict")).toMatchObject({ path: "preferences[0].mechanic", section: "preference", resolvedId: "Minion", blocking: true });
    expect(m.summary.byStatus.conflict).toBe(1);
  });
  it("reports no conflict for different IDs", () => {
    expect(mapped(base()).report.some((e) => e.status === "conflict")).toBe(false);
  });
});

describe("intent mapper: twin name note", () => {
  it("notes that Pack resolves to the keyword Pack while a tag display points to PackCompanion, and exact wins", () => {
    const b = base();
    b["preferences"] = [{ mechanic: "Pack", weight: "low", resolvedMechanicId: null }];
    const m = mapped(b);
    expect(m.preferences.mechanics[0]).toMatchObject({ resolvedId: "Pack", rule: "exact" });
    const n = m.notes.find((x) => x.startsWith("Twin name at preferences[0].mechanic"))!;
    expect(n).toContain("PackCompanion");
    expect(n).toContain("exact rule wins");
    expect(formatIntentReport(m)).toContain("Note: Twin name");
    expect(m.summary.blocking).toBe(0);
  });
  it("gives no twin note for a name without a twin", () => {
    expect(mapped(base()).notes.some((x) => x.startsWith("Twin name"))).toBe(false);
  });
});

describe("intent mapper: game patch note", () => {
  const withPatch = (v: string | null): MappedIntent => mapped({ ...base(), gamePatch: v });
  it("notes a missing patch, a placeholder and a different patch, and no note for the same patch", () => {
    expect(withPatch(null).notes).toEqual([expect.stringContaining("gamePatch not checked")]);
    expect(withPatch("<resolve-current-patch-before-use>").notes).toEqual([expect.stringContaining("placeholder")]);
    expect(withPatch("0.0.1").notes).toEqual([expect.stringContaining("gamePatch differs")]);
    expect(withPatch(objects.patch).notes).toEqual([]);
  });
  it("is not an error, is in the text report, and is deterministic", () => {
    const m = withPatch("0.0.1");
    expect(m.summary.blocking).toBe(0);
    expect(formatIntentReport(m)).toContain("Note: gamePatch differs");
    expect(serializeMappedIntent(withPatch("0.0.1"))).toBe(serializeMappedIntent(m));
  });
});

describe("intent mapper: Unarmed state (D-038)", () => {
  for (const mode of ["must_use", "must_not_use", "engine_select"] as const) {
    it(`holds Unarmed with mode ${mode} and the rule text of the keyword`, () => {
      const b = base();
      b["unarmed"] = { mode };
      const m = mapped(b);
      expect(m.hard.unarmed).toMatchObject({ mode, status: "resolved", keywordId: "Unarmed" });
      expect(m.hard.unarmed.definition).toContain("no equipped");
      expect(m.hard.unarmed.definition).toContain("Martial");
      expect(m.hard.unarmed.definition).toContain("Caster Weapon");
    });
  }
  it("rejects an Unarmed state with a bad mode or a name", () => {
    const b = base();
    b["unarmed"] = { mode: "maybe" };
    expect(parseBuildIntent(b).ok).toBe(false);
    b["unarmed"] = { mode: "must_use", requestedName: "Unarmed" };
    const p = parseBuildIntent(b);
    expect(p.ok).toBe(false);
    if (!p.ok) expect(p.errors).toContainEqual(expect.objectContaining({ path: "unarmed.requestedName", code: "unknown_key" }));
  });
  it("needs the Unarmed field", () => {
    const b = base();
    delete b["unarmed"];
    const p = parseBuildIntent(b);
    expect(p.ok).toBe(false);
    if (!p.ok) expect(p.errors).toContainEqual(expect.objectContaining({ path: "unarmed", code: "missing_field" }));
  });
});

describe("intent mapper: main skill source (D-036)", () => {
  const withSkill = (name: string, sourceType?: string): Record<string, any> => {
    const b = base();
    b["target"].mainSkill = { mode: "must_use", requestedName: name, resolvedId: null, ...(sourceType === undefined ? {} : { sourceType }) };
    return b;
  };
  it("finds Lightning Arrow as a gem", () => {
    const m = mapped(withSkill("Lightning Arrow", "gem"));
    expect(m.hard.mainSkill).toMatchObject({ status: "resolved", resolvedId: "Metadata/Items/Gems/SkillGemLightningArrow", sourceType: "gem", sourceCheck: "gem-found" });
  });
  it("finds Ice Strike with source type unspecified", () => {
    const m = mapped(withSkill("Ice Strike"));
    expect(m.hard.mainSkill).toMatchObject({ status: "resolved", resolvedId: "Metadata/Items/Gems/SkillGemIceStrike", sourceType: "unspecified", sourceCheck: "gem-found" });
  });
  it("says the gem is not found for a name that is no gem", () => {
    const m = mapped(withSkill("Crackling Palm of Nothing", "gem"));
    expect(m.hard.mainSkill).toMatchObject({ status: "unresolved", sourceCheck: "gem-not-found", resolvedId: null });
    expect(m.summary.blocking).toBe(1);
  });
  it("says that the source is open when the source type is unspecified and no gem fits", () => {
    const m = mapped(withSkill("Crackling Palm of Nothing"));
    expect(m.hard.mainSkill.reason).toContain("source other than a gem");
  });
  it("does not use a support name as a main skill", () => {
    // The fixture removes each skill that has the name of the first support. The name then exists as a support only.
    const clash = objects.supports[0]!.displayName;
    const fixture: ObjectSet = { ...objects, skills: objects.skills.filter((s) => s.displayName !== clash) };
    expect(fixture.supports.some((s) => s.displayName === clash)).toBe(true);
    const p = parseBuildIntent(withSkill(clash, "gem"));
    if (!p.ok) throw new Error("bad fixture");
    const m = mapIntent(p.intent, fixture);
    expect(m.hard.mainSkill).toMatchObject({ status: "unresolved", resolvedId: null, sourceCheck: "gem-not-found" });
  });
  it("counts a hard requirement that is not checked yet, apart from blocking", () => {
    const m = mapped(withSkill("Lightning Arrow", "unique"));
    expect(m.summary.blocking).toBe(0);
    expect(m.summary.hardNotCheckedYet).toBe(1);
    expect(formatIntentReport(m)).toContain("Hard requirements not checked yet: 1.");
    expect(JSON.parse(serializeMappedIntent(m)).summary.hardNotCheckedYet).toBe(1);
    expect(mapped(withSkill("Lightning Arrow", "gem")).summary.hardNotCheckedYet).toBe(0);
  });
  for (const t of ["unique", "ascendancy", "weapon", "passive_tree", "quest"]) {
    it(`accepts source type ${t} and reports "source not checkable yet"`, () => {
      const m = mapped(withSkill("Lightning Arrow", t));
      expect(m.hard.mainSkill).toMatchObject({ status: "not-checkable", sourceCheck: "not-checkable-yet", resolvedId: null, sourceType: t, mode: "must_use" });
      const e = m.report.find((x) => x.path === "target.mainSkill.requestedName")!;
      expect(e.status).toBe("not-checkable");
      expect(e.reason?.toLowerCase()).toContain("source not checkable yet");
      expect(e.blocking).toBe(false);
    });
  }
  it("does not check a main skill that the engine selects", () => {
    const b = base();
    b["target"].mainSkill = { mode: "engine_select", requestedName: null, resolvedId: null };
    expect(mapped(b).hard.mainSkill).toMatchObject({ status: "not-requested", sourceCheck: "not-requested" });
  });
});

describe("intent mapper: the example file", () => {
  const examplePath = resolve(packageRoot, "..", "..", "examples", "build-intent.example.json");
  // The examples folder is not in git. Run the test only when the file exists.
  it.skipIf(!existsSync(examplePath))("maps, and reports each unresolved word", () => {
    const m = mapped(JSON.parse(readFileSync(examplePath, "utf8")));
    const unresolved = m.report.filter((e) => e.status === "unresolved" || e.status === "ambiguous").map((e) => e.requestedName).sort();
    expect(unresolved).toEqual(["Area damage", "Attack speed"]);
    expect(m.hard.mainSkill).toMatchObject({ mode: "engine_select", status: "not-requested" });
    expect(m.hard.requiredMechanics[0]).toMatchObject({ requestedName: "Lightning damage", resolvedId: "Lightning", rule: "case-insensitive" });
    expect(m.preferences.mechanics.find((x) => x.requestedName === "Chaining")).toMatchObject({ resolvedId: "Chain", rule: "tag-display" });
    expect(m.hard.class.resolvedId).toBe("Metadata/Characters/Dex/DexFour");
    expect(m.hard.weapon.resolvedId).toBe("Bow");
    expect(m.hard.excludedMechanics[0]?.resolvedId).toBe("Minion");
    expect(m.preferences.mechanics.find((x) => x.requestedName === "Projectile")?.resolvedId).toBe("Projectile");
    expect(m.summary.blocking).toBe(0);
    for (const e of m.report) if (e.status !== "resolved") expect(e.reason).toBeTruthy();
  });
});

describe("intent output: determinism", () => {
  it("has the snapshot ID and the schema version", () => {
    const m = mapped(base());
    expect(m.schemaVersion).toBe(INTENT_SCHEMA_VERSION);
    expect(m.snapshot.snapshotId).toContain(objects.patch);
    for (const s of objects.sources) expect(m.snapshot.snapshotId).toContain(`${s.sourceId}@${s.commit}`);
  });
  it("gives the same bytes for the same input, and no timestamp", () => {
    const a = serializeMappedIntent(mapped(base()));
    const b = serializeMappedIntent(mapped(base()));
    expect(b).toBe(a);
    expect(a).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:/);
  });
  it("gives the same bytes in two separate processes", () => {
    const dir = mkdtempSync(join(tmpdir(), "intent-test-"));
    try {
      const file = join(dir, "intent.json");
      writeFileSync(file, JSON.stringify(base()));
      const run = (): string =>
        execFileSync(process.execPath, ["--import", "tsx", cliPath, "--file", file, "--allow-unverified", "--json"], { cwd: packageRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      const a = run();
      const b = run();
      expect(b).toBe(a);
      expect(a).toBe(serializeMappedIntent(mapped(base())));
      expect(JSON.parse(a).schemaVersion).toBe(INTENT_SCHEMA_VERSION);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);
  it("exits with 1 and lists the errors for a bad file", () => {
    const dir = mkdtempSync(join(tmpdir(), "intent-test-"));
    try {
      const file = join(dir, "bad.json");
      writeFileSync(file, JSON.stringify({ ...base(), extra: 1 }));
      let status = 0;
      let stderr = "";
      try {
        execFileSync(process.execPath, ["--import", "tsx", cliPath, "--file", file, "--allow-unverified"], { cwd: packageRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      } catch (e) {
        status = (e as { status: number }).status;
        stderr = String((e as { stderr: unknown }).stderr);
      }
      expect(status).toBe(1);
      expect(stderr).toContain("extra: unknown_key");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});

describe("intent mapper: modifier rule (phase 2C)", () => {
  let modifiers: ModifierSet;
  beforeAll(() => {
    modifiers = loadModifiers({ allowUnverified: true });
  }, 120_000);

  const withMods = (input: Record<string, any>): MappedIntent => {
    const p = parseBuildIntent(input);
    if (!p.ok) throw new Error(JSON.stringify(p.errors));
    return mapIntent(p.intent, objects, undefined, modifiers);
  };
  const prefs = (...words: string[]): Record<string, any> => {
    const b = base();
    b["preferences"] = words.map((w) => ({ mechanic: w, weight: "medium", resolvedMechanicId: null }));
    return b;
  };
  const slot = (list: "hardRequirements" | "exclusions", word: string): Record<string, any> => {
    const b = base();
    b["preferences"] = [];
    b["exclusions"] = [];
    b["hardRequirements"] = [];
    b[list] = [{ requestedMechanic: word, resolvedMechanicId: null, scope: ["skills"], semanticMatchRequired: true }];
    return b;
  };

  it("uses the current output version when modifiers are resolved from a legacy input", () => {
    expect(withMods(base()).schemaVersion).toBe(INTENT_SCHEMA_VERSION);
  });

  it("resolves Attack speed and Area damage to modifier objects, with kind and direction counts", () => {
    const m = withMods(prefs("Attack speed", "Area damage"));
    expect(m.preferences.mechanics[0]).toMatchObject({ status: "resolved", resolvedId: "modifier:attack speed", resolvedName: "Attack Speed", rule: "modifier" });
    expect(m.preferences.mechanics[1]).toMatchObject({ status: "resolved", resolvedId: "modifier:area damage", rule: "modifier" });
    const e = m.report.find((x) => x.requestedName === "Attack speed")!;
    expect(e).toMatchObject({ resolvedType: "modifier", modifierName: "Attack Speed", blocking: false });
    expect(e.modifier).not.toHaveProperty("match");
    expect(e.modifier!.unscopedStats).toBeGreaterThan(0);
    expect(e.modifier!.unscopedKinds.every((k) => ["INC", "MORE", "FLAT", "CHANCE"].includes(k.kind) && ["increase", "decrease"].includes(k.direction))).toBe(true);
    expect(e.modifier!.unscopedKinds.reduce((a, b) => a + b.count, 0)).toBe(e.modifier!.unscopedStats);
    expect(m.summary.byRule["modifier"]).toBe(2);
    expect(m.snapshot.modifiers).toMatchObject({ schemaVersion: modifiers.schemaVersion });
    const text = formatIntentReport(m);
    expect(text).toContain('resolved -> modifier modifier:attack speed (rule modifier)');
    expect(text).not.toContain("match exact");
    expect(text).toContain("Unscoped stats");
    expect(text).toMatch(/\(INC increase \d+/);
    expect(text).toContain("Note: Unscoped means no extra words in the text, not that the stat applies to all skills.");
  });

  it("does not resolve the words speed, cast and charge by prefix", () => {
    const m = withMods(prefs("speed", "cast", "charge"));
    for (const x of m.preferences.mechanics) {
      expect(x.status, x.requestedName ?? "").toBe("unresolved");
      expect(x.resolvedId).toBeNull();
      expect(x.candidates).toEqual([]);
    }
    const why = (i: number): string => m.preferences.mechanics[i]!.reason ?? "";
    expect(why(0)).toContain("Modifier lookup: only-scoped");
    expect(why(0)).toContain("Did you mean: speed of recoup effects");
    expect(why(1)).toContain("Modifier lookup: no-match");
    expect(why(1)).toContain("Did you mean: cast speed");
    expect(why(2)).toContain("Did you mean: charge duration");
    expect(m.report.every((e) => e.resolvedType !== "modifier")).toBe(true);
    expect(m.summary.byRule["modifier"]).toBeUndefined();
  });

  it("keeps Freeze chance and Crit chance unresolved, with the lookup reason", () => {
    const m = withMods(prefs("Freeze chance", "Crit chance", "chance to freeze"));
    expect(m.preferences.mechanics.map((x) => x.status)).toEqual(["unresolved", "unresolved", "unresolved"]);
    expect(m.preferences.mechanics[0]!.reason).toContain("Modifier lookup: no-match");
    expect(m.preferences.mechanics[1]!.reason).toContain("Modifier lookup: no-match");
    expect(m.preferences.mechanics[2]!.reason).toContain("Modifier lookup: only-scoped");
  });

it("resolves the old wording 'Critical strike chance' to critical hit chance and shows the alias evidence (D-046)", () => {
    const m = withMods(prefs("Critical strike chance", "Critical hit chance"));
    expect(m.preferences.mechanics[0]).toMatchObject({ status: "resolved", resolvedId: "modifier:critical hit chance", resolvedName: "Critical Hit Chance", rule: "modifier" });
    expect(m.preferences.mechanics[1]).toMatchObject({ status: "resolved", resolvedId: "modifier:critical hit chance" });
    const old = m.report.find((x) => x.requestedName === "Critical strike chance")!;
    expect(old.modifier!.alias).toMatchObject({ from: "critical strike chance", to: "critical hit chance", evidenceLevel: "owner-direction", verifiedInGame: false, decision: "D-046" });
    expect(m.preferences.mechanics[0]!.modifier!.alias).toBeDefined();
    // The word with the new wording has no alias field. The entry keeps its shape.
    const fresh = m.report.find((x) => x.requestedName === "Critical hit chance")!;
    expect(fresh.modifier).not.toHaveProperty("alias");
    expect(m.preferences.mechanics[1]!.modifier).not.toHaveProperty("alias");
    const text = formatIntentReport(m);
    expect(text).toContain('Alias: "critical strike chance" is read as "critical hit chance" (evidence owner-direction, D-046, not verified in game).');
    expect(text.split("\n").filter((l) => l.includes("Critical hit chance") && l.includes("Alias:"))).toEqual([]);
  });

  it("keeps the old wording in a hard slot as a modifier word, with the mode, the note and the alias", () => {
    const req = withMods(slot("hardRequirements", "Critical strike chance"));
    expect(req.hard.requiredMechanics[0]).toMatchObject({ mode: "must_use", status: "resolved", resolvedId: "modifier:critical hit chance" });
    const e = req.report.find((x) => x.path === "hardRequirements[0].requestedMechanic")!;
    expect(e).toMatchObject({ section: "hard", mode: "must_use", resolvedType: "modifier", blocking: false, note: MODIFIER_HARD_NOTE });
    expect(e.modifier!.alias).toMatchObject({ decision: "D-046" });
    expect(req.preferences.mechanics).toEqual([]);
    const ex = withMods(slot("exclusions", "Critical strike chance"));
    expect(ex.hard.excludedMechanics[0]).toMatchObject({ mode: "must_not_use", status: "resolved", resolvedId: "modifier:critical hit chance" });
  });

  it("does not use the alias for the other critical strike words", () => {
    const m = withMods(prefs("Critical strike multiplier", "Crit chance"));
    // "critical strike multiplier" has scoped stats only, so it stays unresolved. It is not read as "critical hit multiplier".
    expect(m.preferences.mechanics[0]).toMatchObject({ status: "unresolved", resolvedId: null });
    expect(m.preferences.mechanics[0]!.reason).toContain("Modifier lookup: only-scoped");
    expect(m.preferences.mechanics[0]!.reason).not.toContain("Alias:");
    expect(m.preferences.mechanics[1]).toMatchObject({ status: "unresolved" });
  });


  it("without a modifier set, Attack speed stays unresolved as in 2B", () => {
    const p = parseBuildIntent(prefs("Attack speed"));
    if (!p.ok) throw new Error("bad fixture");
    const m = mapIntent(p.intent, objects);
    expect(m.preferences.mechanics[0]).toMatchObject({ status: "unresolved" });
    expect(m.preferences.mechanics[0]!.reason).toContain("No stat layer in 2A");
    expect(m.snapshot.modifiers).toBeUndefined();
  });

  it("gives the same bytes as 2B for an intent with no modifier word, also with the modifier set loaded", () => {
    const p = parseBuildIntent(base());
    if (!p.ok) throw new Error("bad fixture");
    expect(serializeMappedIntent(mapIntent(p.intent, objects, undefined, modifiers))).toBe(serializeMappedIntent(mapIntent(p.intent, objects)));
  });

  it("does not change a name that a mechanic rule resolves", () => {
    const words = ["Projectile", "Chaining", "Minions", "Lightning damage"];
    const input = prefs(...words);
    input["exclusions"] = [];
    const without = mapped(input);
    const withM = withMods(input);
    expect(withM.preferences.mechanics.map(({ modifier: _m, ...x }) => x)).toEqual(without.preferences.mechanics);
    expect(withM.report).toEqual(without.report);
    expect(withM.summary).toEqual(without.summary);
  });

  it("keeps a modifier word in a hard requirement hard, resolved, with a note and no preference", () => {
    const m = withMods(slot("hardRequirements", "Attack speed"));
    expect(m.hard.requiredMechanics[0]).toMatchObject({ mode: "must_use", status: "resolved", resolvedId: "modifier:attack speed" });
    expect(m.preferences.mechanics).toEqual([]);
    const e = m.report.find((x) => x.path === "hardRequirements[0].requestedMechanic")!;
    expect(e).toMatchObject({ section: "hard", mode: "must_use", resolvedType: "modifier", blocking: false, note: MODIFIER_HARD_NOTE });
    expect(m.notes.some((n) => n.includes("hardRequirements[0].requestedMechanic") && n.includes(MODIFIER_HARD_NOTE))).toBe(true);
    expect(m.summary.blocking).toBe(0);
  });

  it("keeps a modifier word in an exclusion as must_not_use with a note", () => {
    const m = withMods(slot("exclusions", "Area damage"));
    expect(m.hard.excludedMechanics[0]).toMatchObject({ mode: "must_not_use", status: "resolved", resolvedId: "modifier:area damage" });
    expect(m.preferences.mechanics).toEqual([]);
    expect(m.report.find((x) => x.path === "exclusions[0].requestedMechanic")).toMatchObject({ section: "hard", mode: "must_not_use", note: MODIFIER_HARD_NOTE });
  });

  it("keeps a prefix word in a hard slot unresolved and blocking (speed, cast, charge)", () => {
    for (const list of ["hardRequirements", "exclusions"] as const) {
      for (const w of ["speed", "cast", "charge"]) {
        const m = withMods(slot(list, w));
        const slotName = list === "hardRequirements" ? m.hard.requiredMechanics[0]! : m.hard.excludedMechanics[0]!;
        expect(slotName, w).toMatchObject({ status: "unresolved", resolvedId: null });
        expect(m.report.find((x) => x.path === `${list}[0].requestedMechanic`), w).toMatchObject({ section: "hard", status: "unresolved", blocking: true });
        expect(m.summary.blocking, w).toBe(1);
      }
    }
  });

  it("reports a conflict when two names resolve to one modifier ID", () => {
    const b = slot("exclusions", "Attack speed");
    b["preferences"] = [{ mechanic: "attack speed", weight: "low", resolvedMechanicId: null }];
    // The schema blocks the same name in two lists. A different case is the same name too.
    const p = parseBuildIntent(b);
    expect(p.ok).toBe(false);
    // A prefix word does not resolve, so it gives no conflict.
    b["preferences"] = [{ mechanic: "attack", weight: "low", resolvedMechanicId: null }];
    expect(withMods(b).report.some((e) => e.status === "conflict")).toBe(false);
    // The lookup folds the spaces. The schema does not. So two spaces give a second name for the same modifier.
    b["preferences"] = [{ mechanic: "attack  speed", weight: "low", resolvedMechanicId: null }];
    const m = withMods(b);
    expect(m.report.some((e) => e.status === "conflict")).toBe(true);
  });

  it("gives the same bytes in two separate processes for the example words", () => {
    const dir = mkdtempSync(join(tmpdir(), "intent-mod-"));
    try {
      const file = join(dir, "intent.json");
      writeFileSync(file, JSON.stringify(prefs("Attack speed", "Area damage", "area", "Freeze chance")));
      const run = (): string =>
        execFileSync(process.execPath, ["--import", "tsx", cliPath, "--file", file, "--allow-unverified", "--report"], { cwd: packageRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      const a = run();
      expect(run()).toBe(a);
      expect(a).toContain("modifier:attack speed");
      expect(a).toContain("modifier:area damage");
      const j = execFileSync(process.execPath, ["--import", "tsx", cliPath, "--file", file, "--allow-unverified", "--json"], { cwd: packageRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      expect(j).toBe(serializeMappedIntent(withMods(prefs("Attack speed", "Area damage", "area", "Freeze chance"))));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 180_000);

  const examplePath = resolve(packageRoot, "..", "..", "examples", "build-intent.example.json");
  it.skipIf(!existsSync(examplePath))("resolves every word of the example file", () => {
    const m = withMods(JSON.parse(readFileSync(examplePath, "utf8")));
    expect(m.summary.byStatus).toMatchObject({ resolved: 8, unresolved: 0, ambiguous: 0 });
    expect(m.summary.blocking).toBe(0);
    expect(m.preferences.mechanics.find((x) => x.requestedName === "Attack speed")?.resolvedId).toBe("modifier:attack speed");
    expect(m.preferences.mechanics.find((x) => x.requestedName === "Area damage")?.resolvedId).toBe("modifier:area damage");
  });
});
