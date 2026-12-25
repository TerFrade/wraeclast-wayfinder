import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { makeBlueprint } from "../blueprint/blueprint.js";
import { mapIntent } from "../intent/map.js";
import { parseBuildIntent } from "../intent/schema.js";
import { readPreviewData, type PreviewData } from "../preview/browser.js";
import { preparePreviewData } from "../preview/prepare.js";
import { RANKING_SCHEMA_VERSION, rankSkills, type Ranking } from "./rank.js";
import { RANKING_VERSION_HISTORY, rankingHistoryProblems, type RankingVersionRecord } from "./version-history.js";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));
const must = (requestedName: string) => ({ mode: "must_use", requestedName });
const rule = (requestedMechanic: string) => ({ requestedMechanic, scope: ["skills"], semanticMatchRequired: true });

/** The fixed intents. A change to this list changes the fingerprint, so it needs a new record too. */
function fixedIntents(): Record<string, unknown> {
  const free = { mode: "engine_select", requestedName: null };
  const base = { ...fixture("bleeding"), schemaVersion: "3b.1", weapon: free, target: { mainSkill: free }, inspirationSkills: [], hardRequirements: [], exclusions: [], preferences: [] };
  const preferences = [["Fire", "high"], ["Attack speed", "medium"], ["Bleeding", "low"], ["Projectile", "medium"], ["Area damage", "low"]].map(([mechanic, weight]) => ({ mechanic, weight }));
  return {
    bow: fixture("lightning-bow"),
    bleeding: fixture("bleeding"),
    noPreference: base,
    mixed: { ...base, preferences },
    rules: { ...base, preferences, hardRequirements: [rule("Attack")], exclusions: [rule("Minions"), rule("Cold")] },
    unarmed: { ...base, preferences, weapon: must("Unarmed") },
    wand: { ...base, preferences, weapon: must("Wand") },
    daggerAndBuckler: { ...base, preferences, weapon: must("Dagger"), offHand: must("Buckler") },
    oneHandSword: { ...base, preferences, weapon: must("One Hand Sword") },
    twoHandSword: { ...base, preferences, weapon: must("Two Hand Sword") },
    oneHandMace: { ...base, preferences, weapon: must("One Hand Mace") },
    spear: { ...base, preferences, weapon: must("Spear") },
    claw: { ...base, preferences, weapon: must("Claw") },
    swordAndTowerShield: { ...base, preferences, weapon: must("One Hand Sword"), offHand: must("TowerShield") },
    twoTwoHandSwords: { ...base, preferences, weapon: must("Two Hand Sword"), offHand: must("Two Hand Sword") },
    swordAndMace: { ...base, preferences, weapon: must("One Hand Sword"), offHand: must("One Hand Mace") },
    effects: { ...base, preferences: [["Fire Resistance", "high"], ["Attack speed", "medium"], ["Attack", "low"], ["Minion Movement Speed", "low"]].map(([mechanic, weight]) => ({ mechanic, weight })) },
    modifierWithTwoTags: { ...base, preferences: [{ mechanic: "Spell Lightning Damage", weight: "high" }], exclusions: [rule("Bleeding")] },
    lockedConflict: { ...base, preferences, weapon: must("Dagger"), target: { mainSkill: must("Cyclone") } },
    lockedCommunityFact: { ...base, preferences, weapon: must("Dagger"), target: { mainSkill: must("Spinning Inferno") } },
    // The names of the build tags (D-126), with a "Must", a "Never use" and a "not known" answer.
    buildTags: { ...base, preferences: [["Dash", "high"], ["Faster than your weapon", "medium"], ["Power Charge", "medium"], ["Grows with Life", "low"]].map(([mechanic, weight]) => ({ mechanic, weight })), hardRequirements: [rule("Attack")], exclusions: [rule("Teleport"), rule("Explode")] },
  };
}

function rankings(data: PreviewData): Record<string, Ranking> {
  return Object.fromEntries(Object.entries(fixedIntents()).map(([name, raw]) => {
    const parsed = parseBuildIntent(raw);
    if (!parsed.ok) throw new Error(`${name}: ${JSON.stringify(parsed.errors)}`);
    const mapped = mapIntent(parsed.intent, data.objects, undefined, data.modifiers);
    return [name, rankSkills(makeBlueprint(parsed.intent, mapped, data.objects, data.rules), data.objects, { ...data.rules, top: 10_000 })];
  }));
}

/** The version and the snapshot are separate fields of the record, so the fingerprint does not contain them. */
function fingerprintOf(results: Record<string, Ranking>): string {
  const text = JSON.stringify(Object.entries(results).map(([name, { rankingSchemaVersion: _version, snapshot: _snapshot, ...result }]) => [name, result]));
  return createHash("sha256").update(text).digest("hex");
}

describe("ranking version history", () => {
  let results: Record<string, Ranking>;
  let current: RankingVersionRecord;
  beforeAll(() => {
    const data = readPreviewData(JSON.parse(JSON.stringify(preparePreviewData({ allowUnverified: true }))));
    results = rankings(data);
    current = {
      version: RANKING_SCHEMA_VERSION,
      commits: Object.fromEntries(data.objects.sources.map((source) => [source.sourceId, source.commit])),
      fingerprint: fingerprintOf(results),
    };
  }, 120_000);

  it("describes the current results in the last record", () => {
    expect(rankingHistoryProblems(RANKING_VERSION_HISTORY, current)).toEqual([]);
  });

  it("uses intents that reach the scores, the weapon filter and the locked main skill", () => {
    expect(results.mixed!.rows.some((row) => (row.score ?? 0) > 0)).toBe(true);
    expect(results.rules!.counts.removedByExclusions).toBeGreaterThan(0);
    expect(results.rules!.counts.droppedByRequirements).toBeGreaterThan(0);
    expect(results.wand!.weapon.notUsable).toBeGreaterThan(0);
    expect(results.daggerAndBuckler!.weapon.applied).toBe(true);
    for (const name of ["oneHandSword", "twoHandSword", "oneHandMace", "spear", "claw", "swordAndTowerShield", "twoTwoHandSwords", "swordAndMace"]) {
      expect(results[name]!.weapon.applied, name).toBe(true);
      // The owner verified that Claw is not in the game, so that intent is blocked. Its answers still count here.
      expect(results[name]!.blocking, name).toEqual(name === "claw" ? [expect.stringContaining("weapon type Claw is not in the game")] : []);
    }
    expect(results.swordAndTowerShield!.weapon.equipmentPair?.state).toBe("allowed");
    expect(results.twoTwoHandSwords!.weapon.equipmentPair?.state).toBe("warning");
    expect(results.swordAndMace!.weapon.equipmentPair?.state).toBe("warning");
    expect(results.effects!.preferences.map(({ used }) => used)).toEqual([true, true, true, false]);
    expect(results.effects!.rows.some(({ matches }) => matches.some(({ lines }) => lines?.some(({ helps }) => !helps)))).toBe(true);
    // The tags in the name of a modifier give no points.
    expect(results.modifierWithTwoTags!.preferences[0]).toMatchObject({ used: false, tagIds: [], reason: "The tool found no skill that changes Spell Lightning Damage." });
    expect(results.modifierWithTwoTags!.exclusions[0]!.removed).toBeGreaterThan(0);
    expect(results.buildTags!.preferences.map(({ evidence }) => evidence)).toEqual(["build", "build", "build", "build"]);
    expect(results.buildTags!.exclusions.every(({ removed }) => removed > 0)).toBe(true);
    expect(results.buildTags!.exclusions[1]!.keptWithWarning).toBeGreaterThan(0);
    expect(results.lockedConflict!.locked).toMatchObject({ name: "Cyclone", weapon: "not-usable" });
    expect(results.lockedCommunityFact!.locked).toMatchObject({ name: "Spinning Inferno", weapon: "unknown" });
  });

  it("finds changed results, a changed version and changed commits", () => {
    const [row, ...rest] = results.mixed!.rows;
    const changed = { ...results, mixed: { ...results.mixed!, rows: [{ ...row!, score: row!.score! + 1 }, ...rest] } };
    const problems = (record: RankingVersionRecord) => rankingHistoryProblems([current], record);
    expect(problems(current)).toEqual([]);
    expect(problems({ ...current, fingerprint: fingerprintOf(changed) })).toEqual([expect.stringContaining("The ranking results changed.")]);
    expect(problems({ ...current, version: "next" })).toEqual([expect.stringContaining("The code has next.")]);
    expect(problems({ ...current, commits: { ...current.commits, "pob-data-poe2": "0" } })).toEqual([expect.stringContaining("other snapshot commits")]);
    expect(rankingHistoryProblems([], current)).toEqual(["The history has no record."]);
  });

  it("finds two records with the same version and the same commits", () => {
    const old = { ...current, fingerprint: "old" };
    const reordered = { ...old, commits: Object.fromEntries(Object.entries(old.commits).reverse()) };
    expect(rankingHistoryProblems([reordered, current], current)).toEqual([expect.stringContaining("Two records have the version")]);
    expect(rankingHistoryProblems([{ ...old, version: "before" }, current], current)).toEqual([]);
    expect(rankingHistoryProblems([{ ...old, commits: { ...old.commits, "pob-data-poe2": "0" } }, current], current)).toEqual([]);
  });
});
