// Tests of the phase 2D skill ranking. The small cases use a few made-up skills with the tags, keywords and modifiers of the real snapshot set.
import { loadAscendancyLinks, loadItemSources, loadInherentOffHandGrants, loadItemGrants, loadWeaponLists, loadWeaponRequirements } from "./load-ranking-data.js";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { makeBlueprint, type Blueprint } from "../blueprint/blueprint.js";
import { makeFilters, type GameData } from "../blueprint/filters.js";
import { makeMatcher } from "../blueprint/rules.js";
import { mapIntent } from "../intent/map.js";
import { weaponClassTable } from "../intent/weapon-check.js";
import { parseBuildIntent, type BuildIntent } from "../intent/schema.js";
import { loadObjects } from "../objects/build.js";
import type { Ailment } from "../mechanics/ailments.js";
import { loadModifiers } from "../objects/modifiers.js";
import type { ModifierSet } from "../objects/modifier-schemas.js";
import type { ObjectSet, SkillObject } from "../objects/schemas.js";
import type { EffectLine } from "../objects/skill-effects.js";
import { loadSnapshotSet, readSnapshotJson, readSnapshotSetFile } from "../set.js";
import { negatedMentions, splitMentions } from "./mentions.js";
import { grantOnlySkills, skillNeeds, weaponName } from "./needs.js";
import { POE2DB_REQUIREMENT_LINES } from "./poe2db-requirements.js";
import { PAIR_LABELS, PAIR_RULES, pairRule } from "./weapon-pairs.js";
import { loadTagDecisions } from "./tag-decisions.js";
import { formatRanking, mechanicTagIds, rankSkills, serializeRanking, type Ranking } from "./rank.js";
import { CRAFTING_TYPE_WEAPONS, isPlainAttack, inferredAnswer, isSupportPart, isTriggerMeta, loadPoe2dbRequirements, NOT_WEAPON_TEXTS, POE2DB_REQUIREMENT_TEXTS, poe2dbRequirementOf, REQUIREMENT_TEXTS, requirementOf, weaponAnswer, weaponIdOfPobName, weaponState } from "./weapons.js";

const here = fileURLToPath(new URL(".", import.meta.url));
const packageRoot = resolve(here, "..", "..");
const fixtures = join(here, "fixtures");

let real: ObjectSet;
let modifiers: ModifierSet;
beforeAll(() => {
  real = loadObjects({ allowUnverified: true });
  modifiers = loadModifiers({ allowUnverified: true });
}, 120_000);

/** A made-up skill. mentions are keywords that only the skill text names. */
function skill(name: string, tags: string[], mentions: string[] = [], id = name): SkillObject {
  return { id, displayName: name, kind: "active", tags, grantsSkills: [id], grantedSkills: [], craftingTypes: null, keywords: mentions.map((k) => ({ id: k, found: ["description"] })) } as unknown as SkillObject;
}

function blueprintOf(intent: BuildIntent, objects: ObjectSet, data: GameData = { negated: new Map() }): Blueprint {
  return makeBlueprint(intent, mapIntent(intent, objects, undefined, modifiers), objects, data);
}

interface Parts {
  wishes?: [string, "low" | "medium" | "high"][];
  exclude?: string[];
  require?: string[];
  scope?: string[];
  main?: string;
  weapon?: string;
  lists?: Record<string, string[]>;
  negated?: Record<string, string[]>;
  /** Skill ID to modifier name to its lines. */
  effects?: Record<string, Record<string, EffectLine[]>>;
  /** Skill ID to the ailments that it can cause and that it uses. */
  ailments?: Record<string, { causes?: Ailment[]; uses?: Ailment[] }>;
}

function rank(skills: SkillObject[], parts: Parts, top?: number): Ranking {
  const rule = (requestedMechanic: string) => ({ requestedMechanic, scope: parts.scope ?? ["skills"], semanticMatchRequired: true });
  const choice = { mode: "engine_select", requestedName: null };
  const parsed = parseBuildIntent({
    schemaVersion: "2b.1",
    acquisitionMode: "ssf",
    character: { class: choice, ascendancy: choice },
    weapon: parts.weapon === undefined ? choice : { mode: "must_use", requestedName: parts.weapon },
    unarmed: { mode: "engine_select" },
    target: { mainSkill: parts.main === undefined ? choice : { mode: "must_use", requestedName: parts.main } },
    inspirationSkills: [],
    hardRequirements: (parts.require ?? []).map(rule),
    exclusions: (parts.exclude ?? []).map(rule),
    preferences: (parts.wishes ?? []).map(([mechanic, weight]) => ({ mechanic, weight })),
    playstyle: { manualCombatActionLimit: null, preferSimpleRotation: false, clearFocus: "low", bossFocus: "low", defensivePreference: "balanced" },
    campaign: { scope: "start_to_endgame", generateMilestones: true, allowTemporaryBridgeSetup: true },
    playerDescription: "",
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
  const objects = { ...real, skills };
  const negated = new Map(Object.entries(parts.negated ?? {}).map(([k, v]) => [k, new Set(v)]));
  const skillEffects = new Map(Object.entries(parts.effects ?? {}).map(([id, lines]) => [id, new Map(Object.entries(lines).map(([name, value]) => [`modifier:${name}`, value]))]));
  const skillAilments = new Map(Object.entries(parts.ailments ?? {}).map(([id, { causes = [], uses = [] }]) => [id, { causes, uses }]));
  const data = { negated, skillEffects, skillAilments, weaponLists: new Map(Object.entries(parts.lists ?? {})) };
  return rankSkills(blueprintOf(parsed.intent, objects, data), objects, { ...data, ...(top === undefined ? {} : { top }) });
}

const names = (r: Ranking): string[] => r.rows.map((x) => x.name);

describe("score", () => {
  it("adds low 1, medium 2, high 4 for each matched tag and orders by score, name, ID", () => {
    const r = rank(
      [skill("Zed", ["projectile", "chaining", "fire"]), skill("Bee", ["chaining"]), skill("Ant", ["chaining"], [], "b"), skill("Ant", ["chaining"], [], "a"), skill("Cow", ["fire"])],
      { wishes: [["Projectile", "high"], ["Chaining", "medium"], ["Fire", "low"]] },
    );
    expect(r.rows.map((x) => [x.id, x.score])).toEqual([["Zed", 7], ["a", 2], ["b", 2], ["Bee", 2], ["Cow", 1]]);
    expect(r.rows[0]!.matches).toEqual([{ preference: "Projectile", points: 4, evidence: "tag" }, { preference: "Chaining", points: 2, evidence: "tag" }, { preference: "Fire", points: 1, evidence: "tag" }]);
  });

  it("puts equal scores in English alphabetical order, also in the names that a filter removed", () => {
    const skills = [skill("Blade Vortex", ["fire"]), skill("Blade of Night", ["fire"]), skill("Zed", ["chaining", "fire"])];
    const parts: Parts = { wishes: [["Chaining", "low"]] };
    expect(names(rank(skills, parts))).toEqual(["Zed", "Blade of Night", "Blade Vortex"]);
    expect(names(rank([...skills].reverse(), parts))).toEqual(["Zed", "Blade of Night", "Blade Vortex"]);
    const texts = [skill("Blade Vortex", [], ["Bleeding"]), skill("Blade of Night", [], ["Bleeding"])];
    expect(rank(texts, { exclude: ["Bleeding"] }).exclusions[0]!.removedNames).toEqual([{ name: "Blade of Night", count: 1 }, { name: "Blade Vortex", count: 1 }]);
  });

  it("gives no score for a text mention and says so", () => {
    const r = rank([skill("Talk", [], ["Projectile"])], { wishes: [["Projectile", "high"]] });
    expect(r.rows[0]!.score).toBe(0);
    expect(r.rows[0]!.warnings).toEqual(["text mention, not proof: Projectile"]);
  });

  it("counts two names of one keyword one time, with the highest level", () => {
    const r = rank([skill("A", ["chaining"])], { wishes: [["Chain", "low"], ["Chaining", "high"]] });
    expect(r.rows[0]!.score).toBe(4);
    expect(r.preferences[0]).toMatchObject({ used: false });
    expect(r.preferences[0]!.reason).toContain("counts one time");
  });

  it("scores a modifier by the lines of the skill, one time for each skill, and shows the lines", () => {
    const line = (text: string, helps = true): EffectLine => ({ texts: [{ levels: [1, 20], text }], helps });
    const r = rank(
      [skill("Banner", []), skill("Shred", ["attack"]), skill("Slow", ["attack"]), skill("Tagged", ["attack", "fire"])],
      {
        wishes: [["Attack speed", "high"], ["Attack", "low"], ["Fire Resistance", "medium"]],
        effects: {
          Banner: { "attack speed": [line("Aura grants 25% increased\nAttack Speed")] },
          Shred: { "attack speed": [line("35% more Attack Speed"), line("55% less Attack Speed", false)] },
          Slow: { "attack speed": [line("45% less Attack Speed", false)] },
        },
      },
    );
    expect(r.preferences).toMatchObject([
      { used: true, evidence: "effect", tagIds: [] },
      { used: true, evidence: "tag", tagIds: ["attack"] },
      { used: false, evidence: null, reason: "The tool found no skill that changes Fire Resistance." },
    ]);
    expect(r.rows.map((s) => [s.name, s.score])).toEqual([["Shred", 5], ["Banner", 4], ["Slow", 1], ["Tagged", 1]]);
    expect(r.rows[0]!.matches[0]!.lines).toHaveLength(2);
    const text = formatRanking(r);
    expect(text).toContain("Attack speed (high, 4): applied, skills that give or change it");
    expect(text).toContain("Attack speed: “35% more Attack Speed” (gem levels 1 and 20)\n");
    expect(text).toContain("Attack speed: “55% less Attack Speed” (gem levels 1 and 20) (gives no points)");
    // The next line of a game text is below the first one, with a larger indent.
    expect(text).toContain("\n      Attack speed: “Aura grants 25% increased\n          Attack Speed” (gem levels 1 and 20)\n");
    expect(text).not.toContain("45% less");
  });
});

describe("preferences that the list cannot use", () => {
  it("states a modifier, a keyword with no mechanic tag and an unresolved name", () => {
    const r = rank([skill("A", ["fire"])], { wishes: [["Attack speed", "high"], ["Fork", "high"], ["Bleeding", "high"], ["Zzzz", "low"]] });
    expect(r.preferences.map((w) => w.used)).toEqual([false, false, false, false]);
    expect(r.preferences[0]!.reason).toBe("The tool found no skill that changes Attack Speed.");
    expect(r.preferences[1]!.reason).toContain("No mechanic tag");
    expect(r.preferences[2]!.reason).toBe("The tool found no skill that can cause or use Bleeding.");
    expect(r.preferences[3]!.reason).toContain("unresolved");
    const text = formatRanking(r);
    expect(text.match(/not applied\./g)).toHaveLength(4);
    expect(text).toContain("THE LIST CANNOT APPLY A PREFERENCE");
    expect(text).not.toMatch(/\bused\b/);
  });
});

describe("a preference whose keyword has no mechanic tag", () => {
  it("scores by skill text and labels each match as weaker evidence", () => {
    const r = rank([skill("Cut", [], ["Fork"]), skill("Dry", []), skill("Shot", ["projectile"])], { wishes: [["Fork", "high"], ["Projectile", "medium"]] });
    expect(r.rows.map((x) => [x.name, x.score])).toEqual([["Cut", 4], ["Shot", 2], ["Dry", 0]]);
    expect(r.preferences[0]).toMatchObject({ used: true, evidence: "text", tagIds: [] });
    expect(r.rows[0]!.matches).toEqual([{ preference: "Fork", points: 4, evidence: "text" }]);
    expect(r.rows[0]!.warnings).toEqual([]);
    expect(formatRanking(r)).toContain("Fork +4 [text match (no tag exists), weaker evidence]");
  });

  it("is not used when the same keyword is excluded", () => {
    const r = rank([skill("Cut", [], ["Bleeding"])], { wishes: [["Bleedings", "high"]], exclude: ["Bleeding"], ailments: { Cut: { causes: ["Bleeding"] } } });
    expect(r.preferences[0]).toMatchObject({ used: false, evidence: null });
    expect(r.rows).toEqual([]);
  });
});

describe("a preference for one of the six ailments", () => {
  const skills = [skill("Cause", []), skill("User", [], ["Shock"]), skill("Both", []), skill("Mention", [], ["Shock"]), skill("Bolt", ["lightning"])];
  const ailments = { Cause: { causes: ["Shock", "Chill"] }, User: { uses: ["Shock"] }, Both: { causes: ["Shock"], uses: ["Shock"] }, Bolt: { causes: ["Ignite"] } } satisfies Parts["ailments"];

  it("gives the same points to a skill that can cause it, uses it or does both, and none for a mention", () => {
    for (const [weight, points] of [["low", 1], ["medium", 2], ["high", 4]] as const) {
      const r = rank(skills, { wishes: [["Shock", weight]], ailments });
      expect(r.rows.map((x) => [x.name, x.score])).toEqual([["Both", points], ["Cause", points], ["User", points], ["Bolt", 0], ["Mention", 0]]);
      expect(r.rows.map((x) => x.matches.map((m) => m.evidence))).toEqual([["causes"], ["causes"], ["uses"], [], []]);
      expect(r.rows.flatMap((x) => x.warnings)).toEqual([]);
    }
  });

  it("says in the text output which one applies", () => {
    const r = rank(skills, { wishes: [["Shock", "high"]], ailments });
    expect(r.preferences[0]).toMatchObject({ used: true, evidence: "causes", tagIds: [], reason: null });
    const text = formatRanking(r);
    expect(text).toContain("Shock (high, 4): applied, skills that can cause it or use it");
    expect(text).toContain("Cause (active) score 4: Shock +4 [can cause it]");
    expect(text).toContain("User (active) score 4: Shock +4 [uses it (from skill text)]");
  });

  it("counts two names of the same ailment one time, and two ailments separately", () => {
    expect(rank([skill("Cut", [])], { wishes: [["Bleeding", "low"], ["Bleedings", "high"]], ailments: { Cut: { causes: ["Bleeding"] } } }).rows[0]!.score).toBe(4);
    expect(rank(skills, { wishes: [["Shock", "high"], ["Chill", "low"]], ailments }).rows[0]).toMatchObject({ name: "Cause", score: 5 });
  });

  it("stops when the game data has no ailment facts", () => {
    expect(() => makeMatcher({ negated: new Map() }).matchOf(skills[0]!, "causes", { keywordId: "Shock", tagIds: [], reason: null })).toThrow(/no ailment facts/);
  });
});

describe("negative mentions", () => {
  it("finds the marks that only a negation covers", () => {
    expect(splitMentions("Cannot inflict [Bleeding|Bleeding]")).toEqual({ negated: ["Bleeding"], other: [] });
    expect(splitMentions("Cannot cause [Freeze] buildup or inflict [Chill]").negated).toEqual(["Freeze", "Chill"]);
    expect(splitMentions("Cannot inflict [Freeze], [Shock] or [Ignite]").negated).toEqual(["Freeze", "Shock", "Ignite"]);
    expect(splitMentions("Deals damage from the [Bleeding] on the target. Cannot inflict [Bleeding].")).toEqual({ negated: ["Bleeding"], other: ["Bleeding"] });
    expect(splitMentions("[Consume] [Bleeding]. This skill cannot be [AncestralBoost|Ancestrally Boosted].")).toEqual({ negated: ["AncestralBoost"], other: ["Consume", "Bleeding"] });
    expect(splitMentions("Cannot apply [Exposure] to enemies of level higher than 20").other).toEqual(["Exposure"]);
  });

  it("gives no score for a negated mention and keeps a skill with a positive mention", () => {
    const skills = [skill("Never", [], ["Fork"]), skill("Makes", [], ["Fork"])];
    const r = rank(skills, { wishes: [["Fork", "high"]], negated: { Never: ["Fork"] } });
    expect(r.rows.map((x) => [x.name, x.score])).toEqual([["Makes", 4], ["Never", 0]]);
    expect(rank([skills[0]!], { wishes: [["Fork", "high"]], negated: { Never: ["Fork"] } }).preferences[0]!.used).toBe(false);
  });

  it("reads the real data: a text that says that a skill cannot cause Bleeding is negated, a text that it consumes it is not", () => {
    const negated = negatedMentions(loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true }), real);
    const has = (name: string): boolean => negated.get(real.skills.find((s) => s.displayName === name)!.id)?.has("Bleeding") ?? false;
    expect(["Bloodhound's Mark", "Blood Hunt", "Bloodmoon Crystals"].map(has)).toEqual([true, false, false]);
  });
});

describe("only negative mentions", () => {
  it("says so in the reason and shows no row note", () => {
    const r = rank([skill("Never", ["projectile"], ["Fork"])], { wishes: [["Fork", "high"]], negated: { Never: ["Fork"] } });
    expect(r.preferences[0]).toMatchObject({ used: false });
    expect(r.preferences[0]!.reason).toContain("Each skill text that names it is a negative mention.");
    expect(r.rows[0]!.warnings).toEqual([]);
  });
});

describe("tags by name", () => {
  it("uses the tags link and pack for the words Link and Pack, in each list", () => {
    const skills = [skill("Tie", ["link"]), skill("Herd", ["pack"]), skill("Plain", [])];
    expect(rank(skills, { wishes: [["Link", "high"], ["Pack", "low"]] }).rows.map((x) => [x.name, x.score])).toEqual([["Tie", 4], ["Herd", 1], ["Plain", 0]]);
    expect(names(rank(skills, { exclude: ["Link", "Pack"] }))).toEqual(["Plain"]);
    expect(names(rank(skills, { require: ["Pack"] }))).toEqual(["Herd"]);
  });

  it("changes the tags of no other keyword", () => {
    const changed = real.keywords
      .filter((k) => k.class === "mechanic")
      .filter((k) => mechanicTagIds(k.id, real).join() !== real.tags.filter((t) => t.class === "mechanic" && t.keywordId === k.id).map((t) => t.id).sort().join())
      .map((k) => [k.id, mechanicTagIds(k.id, real)]);
    expect(changed).toEqual([["Link", ["link"]], ["Pack", ["pack"]]]);
  });
});

describe("weapon filter", () => {
  const skills = [skill("Shoot", []), skill("Smash", []), skill("Cast", []), skill("Odd", [])];
  const lists = { Shoot: ["Bow"], Smash: ["One Hand Mace"], Odd: ["Mystery"] };

  it("drops only not-usable skills, keeps and marks unknown skills, and counts them", () => {
    const r = rank(skills, { weapon: "Bow", lists });
    expect(r.rows.map((x) => [x.name, x.weapon])).toEqual([["Cast", "unknown"], ["Odd", "unknown"], ["Shoot", "usable"]]);
    expect(r.weapon).toMatchObject({ applied: true, usable: 1, notUsable: 1, unknown: 2 });
    expect(formatRanking(r)).not.toMatch(/not stated|your Bow/);
  });

  it("is not applied when the Build Intent requires no weapon", () => {
    const r = rank(skills, { lists });
    expect(r.rows).toHaveLength(4);
    expect(r.weapon.applied).toBe(false);
    expect(r.rows[0]!.weapon).toBeNull();
  });

  it("keeps a locked main skill that is not usable, with CONFLICT", () => {
    const r = rank(skills, { weapon: "Bow", lists, main: "Smash" });
    expect(r.locked).toMatchObject({ name: "Smash", weapon: "not-usable" });
    expect(r.locked!.warnings[0]).toMatch(/^CONFLICT/);
  });

  it("ignores support parts and needs a list for each remaining part before not-usable", () => {
    const ids = new Set(real.weaponTypes.map((w) => w.id));
    const l = new Map([["A", ["Spear"]], ["SupportX", ["Bow"]], ["SupportingFirePlayer", ["Bow"]], ["S", ["Staff"]], ["N", ["None"]]]);
    expect(weaponState(["A", "SupportX"], "Bow", l, ids)).toBe("not-usable");
    expect(weaponState(["A", "XSupportPlayer"], "Bow", l, ids)).toBe("not-usable");
    expect(weaponState(["A", "NoList"], "Bow", l, ids)).toBe("unknown");
    expect(weaponState(["SupportX"], "Bow", l, ids)).toBe("unknown");
    expect(weaponState(["SupportingFirePlayer"], "Bow", l, ids)).toBe("usable");
    expect(weaponState(["S"], "Warstaff", l, ids)).toBe("usable");
    expect(weaponState(["S"], "Staff", l, ids)).toBe("not-usable");
    expect(weaponState(["N"], "Unarmed", l, ids)).toBe("usable");
  });

  it("reads the real data: Lightning Arrow usable with Bow, Boneshatter not, Arc unknown", () => {
    const lists = loadWeaponLists(loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true }));
    const ids = new Set(real.weaponTypes.map((w) => w.id));
    const state = (name: string) => weaponState(real.skills.find((s) => s.displayName === name)!.grantsSkills, "Bow", lists, ids);
    expect(["Lightning Arrow", "Boneshatter", "Arc"].map(state)).toEqual(["usable", "not-usable", "unknown"]); // PoB lists only
    // Each PoB name maps to a weapon type, but one PoE1 name in glove.json. No skill object grants a glove skill.
    expect([...new Set([...lists.values()].flat())].filter((n) => weaponIdOfPobName(n, ids) === null)).toEqual(["Thrusting One Handed Sword"]);
  });
});

describe("exclusions", () => {
  const skills = [skill("Pet", ["minion", "fire"]), skill("Talker", ["fire"], ["Minion"]), skill("Plain", ["fire"])];

  it("removes a tagged skill, keeps a text mention with a warning and counts both", () => {
    const r = rank(skills, { exclude: ["Minions"], wishes: [["Fire", "high"]] });
    expect(names(r)).toEqual(["Plain", "Talker"]);
    expect(r.rows[1]!.warnings[0]).toContain('WARNING: the text mentions excluded "Minions"');
    expect(r.exclusions[0]).toMatchObject({ applied: true, removed: 1, keptWithWarning: 1 });
    expect(r.counts).toMatchObject({ removedByExclusions: 1, keptWithExclusionWarning: 1 });
  });

  it("states an exclusion that it cannot apply", () => {
    for (const name of ["Zzzz", "Attack speed"]) {
      const r = rank(skills, { exclude: [name] });
      expect(r.exclusions[0]!.applied).toBe(false);
      expect(formatRanking(r)).toContain(`${name}: NOT APPLIED.`);
    }
    expect(rank(skills, { exclude: ["Minions"], scope: ["passives"] }).exclusions[0]!.reason).toContain("does not include skills");
  });

  it("never shows an excluded skill with the real data", () => {
    const parsed = parseBuildIntent(JSON.parse(readFileSync(join(fixtures, "bleeding.json"), "utf8")));
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
    const none: GameData = { negated: new Map(), skillAilments: new Map() };
    const r = rankSkills(blueprintOf(parsed.intent, real, none), real, { ...none, top: 10_000 });
    const minions = new Set(real.skills.filter((s) => s.tags.includes("minion")).map((s) => s.id));
    expect(minions.size).toBeGreaterThan(0);
    expect(r.rows.filter((x) => minions.has(x.id))).toEqual([]);
    expect(r.rows).toHaveLength(real.skills.length - minions.size - r.counts.developerSkills);
  });
});

describe("hard requirements", () => {
  const skills = [skill("Zap", ["lightning"]), skill("Talker", ["projectile"], ["Lightning"]), skill("Other", ["projectile"])];

  it("keeps only tagged skills before ranking and counts the text mentions that it drops", () => {
    const r = rank(skills, { require: ["Lightning"], wishes: [["Projectile", "high"]] });
    expect(names(r)).toEqual(["Zap"]);
    expect(r.requirements[0]).toMatchObject({ applied: true, dropped: 2, droppedWithTextMention: 1 });
    expect(r.counts).toMatchObject({ droppedByRequirements: 2, droppedByRequirementsWithTextMention: 1 });
  });

  it("does not count a text mention of a requirement that it cannot apply", () => {
    const r = rank([skill("Zap", ["lightning"]), skill("Cut", [], ["Bleeding"])], { require: ["Lightning", "Bleeding"] });
    expect(r.counts).toMatchObject({ droppedByRequirements: 1, droppedByRequirementsWithTextMention: 0 });
  });

  it("states a requirement that it cannot apply and does not make it a preference", () => {
    const r = rank(skills, { require: ["Bleeding"] });
    expect(r.requirements[0]!.applied).toBe(false);
    expect(r.preferences).toEqual([]);
    expect(r.rows.map((x) => x.score)).toEqual([0, 0, 0]);
    expect(formatRanking(r)).toContain("Bleeding: NOT APPLIED.");
  });
});

describe("main skill", () => {
  it("shows first as locked, with no score, and is not in the ranked rows", () => {
    const r = rank([skill("Arc", ["projectile"]), skill("Other", ["projectile"])], { main: "Arc", wishes: [["Projectile", "high"]] });
    expect(r.locked).toMatchObject({ name: "Arc", score: null, matches: [] });
    expect(names(r)).toEqual(["Other"]);
    const text = formatRanking(r);
    expect(text.indexOf("LOCKED")).toBeLessThan(text.indexOf("Other"));
  });

  it("stays locked when it conflicts with an exclusion or a requirement, and says so", () => {
    const r = rank([skill("Arc", ["minion"])], { main: "Arc", exclude: ["Minions"], require: ["Fire"] });
    expect(r.locked!.warnings).toEqual([
      expect.stringMatching(/^CONFLICT: .*excluded "Minions"/),
      expect.stringMatching(/^WARNING: .*required "Fire"/),
    ]);
  });

  it("states a main skill that it cannot find", () => {
    const r = rank([skill("Arc", [])], { main: "Nope" });
    expect(r.locked).toBeNull();
    expect(r.lockedProblem).toContain("did not lock");
  });
});

describe("top and ties", () => {
  const skills = Array.from({ length: 20 }, (_, i) => skill(`S${String(i).padStart(2, "0")}`, []));

  it("shows 15 by default and counts the rest with the same score", () => {
    const r = rank(skills, {});
    expect(r.rows).toHaveLength(15);
    expect(r.counts.sameScoreNotShown).toBe(5);
    expect(rank(skills, {}, 18).counts.sameScoreNotShown).toBe(2);
    expect(rank(skills, {}, 30).counts.sameScoreNotShown).toBe(0);
  });

  it("does not depend on the order of the skills", () => {
    expect(serializeRanking(rank([...skills].reverse(), {}))).toBe(serializeRanking(rank(skills, {})));
  });
});

describe("command", () => {
  it("writes one skill in the singular", () => {
    const text = formatRanking(rank([skill("A", ["fire"]), skill("B", ["fire"], ["Minion"]), skill("C", ["minion"])], { exclude: ["Minions"] }, 1));
    expect(text).toContain("removed 1 skill (tag minion). 1 ranked skill stays");
    expect(text).toContain("1 more skill has the same score");
  });

  it("stops with code 1 for an unknown option", () => {
    expect(() => execFileSync(process.execPath, ["--import", "tsx", join(here, "rank-cli.ts"), "--file", join(fixtures, "bleeding.json"), "--tpo", "3"], { cwd: packageRoot, encoding: "utf8", stdio: "pipe" })).toThrow(/Unknown option: --tpo/);
  });

  it("gives the same bytes in two processes, for both fixture files", () => {
    for (const file of ["lightning-bow.json", "bleeding.json"]) {
      const run = (): string =>
        execFileSync(process.execPath, ["--import", "tsx", join(here, "rank-cli.ts"), "--file", join(fixtures, file), "--allow-unverified", "--json"], { cwd: packageRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      const a = run();
      expect(run()).toBe(a);
      expect((JSON.parse(a) as Ranking).rows).toHaveLength(15);
    }
  }, 120_000);
});

describe("weapon answer without a PoB list", () => {
  let set: ReturnType<typeof loadSnapshotSet>;
  let lists: ReturnType<typeof loadWeaponLists>;
  let ids: Set<string>;
  let grants: ReturnType<typeof loadItemGrants>;
  beforeAll(() => {
    set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
    lists = loadWeaponLists(set);
    ids = new Set(real.weaponTypes.map((w) => w.id));
    grants = loadItemGrants(set, ids);
  });
  const named = (name: string): SkillObject => real.skills.find((s) => s.displayName === name)!;
  const answer = (name: string, weapon: string, requirements = loadWeaponRequirements(set)) => weaponAnswer(named(name), weapon, { requirements, lists, grants, weaponTypeIds: ids, poe2db: new Map(), classes: weaponClassTable(real).byId, grantOnly: new Set() });

  it("agrees with weaponTypes for each skill that has both craftingTypes and a list", () => {
    let both = 0;
    let plain = 0;
    for (const s of real.skills) {
      const pob = new Set(s.grantsSkills.filter((id) => !isSupportPart(id)).flatMap((id) => lists.get(id) ?? []).map((n) => weaponIdOfPobName(n, ids)!));
      const groups = (s.craftingTypes ?? []).filter((c) => CRAFTING_TYPE_WEAPONS[c] !== undefined);
      if (pob.size === 0 || groups.length === 0) continue;
      both++;
      // Each weapon group of craftingTypes is in the list.
      for (const g of groups) expect(CRAFTING_TYPE_WEAPONS[g]!.some((w) => pob.has(w)), s.displayName).toBe(true);
      // For a plain Attack, the list has no other weapon. Only then can craftingTypes say "not-usable".
      if (isPlainAttack(s) && groups.length === s.craftingTypes!.length) {
        plain++;
        const allowed = new Set(groups.flatMap((g) => CRAFTING_TYPE_WEAPONS[g]!));
        expect([...pob].filter((w) => !allowed.has(w)), s.displayName).toEqual([]);
      }
    }
    expect(both).toBeGreaterThan(50);
    expect(plain).toBeGreaterThan(50);
  });

  it("makes a Spell usable with every weapon and labels the evidence", () => {
    expect(answer("Arc", "Bow")).toEqual({ state: "usable", source: "spell-inferred" });
    expect(answer("Arc", "Dagger")).toEqual({ state: "usable", source: "spell-inferred" });
    expect(answer("Spark", "Dagger")).toEqual({ state: "usable", source: "spell-inferred" });
  });

  it("takes an Attack from the skill types, then from craftingTypes, else unknown", () => {
    // Galvanic Rounds has a gem text, so the text answers before the skill type.
    expect(answer("Galvanic Rounds", "Crossbow")).toEqual({ state: "usable", source: "gem-text" });
    expect(answer("Galvanic Rounds", "Bow")).toEqual({ state: "not-usable", source: "gem-text" });
    // Fire Trap has no gem text. Its craftingTypes value "Dagger & Trap" is not a weapon group.
    expect(answer("Fire Trap", "Bow")).toEqual({ state: "unknown", source: null });
    // Cyclone has a gem text. Without the text, craftingTypes answers.
    expect(answer("Cyclone", "Bow")).toEqual({ state: "not-usable", source: "gem-text" });
    expect(answer("Cyclone", "One Hand Sword", new Map())).toEqual({ state: "usable", source: "crafting-type" });
    expect(answer("Cyclone", "Bow", new Map())).toEqual({ state: "not-usable", source: "crafting-type" });
    // No Attack and no Spell: unknown, never dropped.
    expect(answer("Sniper's Mark", "Crossbow")).toEqual({ state: "unknown", source: null });
  });

  it("makes a skill usable with the weapon type whose base item grants it", () => {
    expect(answer("Chaos Bolt", "Wand")).toEqual({ state: "usable", source: "base-item" });
    expect(answer("Discipline", "Sceptre")).toEqual({ state: "usable", source: "base-item" });
    expect(answer("Firebolt", "Staff")).toEqual({ state: "usable", source: "base-item" });
    // The grant does not make the skill not usable with another weapon.
    expect(answer("Discipline", "Bow").state).toBe("unknown");
    expect(answer("Chaos Bolt", "Bow").state).toBe("unknown");
    // Each granted gem ID is a skill object.
    expect([...grants.keys()].filter((id) => !real.skills.some((s) => s.id === id))).toEqual([]);
  });

  it("does not drop a shield attack on craftingTypes", () => {
    expect(["Shield Charge", "Shield Wall", "Resonating Shield"].map((n) => answer(n, "Bow").state)).toEqual(["unknown", "unknown", "unknown"]);
  });

  it("gives unknown for a spell that is linked to other weapons", () => {
    expect(answer("Chaos Bolt", "Wand")).toEqual({ state: "usable", source: "base-item" });
    // Echoing Strikes has a gem text. Without the text, its craftingTypes link to swords gives "unknown" for a Bow.
    expect(["Chaos Bolt", "Echoing Strikes"].map((n) => answer(n, "Bow", new Map()).state)).toEqual(["unknown", "unknown"]);
    expect(answer("Echoing Strikes", "Bow")).toEqual({ state: "not-usable", source: "gem-text" });
    // Reflection has craftingTypes null in the data. No link to a weapon group exists.
    expect(named("Reflection").craftingTypes).toBeNull();
  });

  it("gives not-usable from each skill type flag, the same for each weapon type", () => {
    const made = (types: string[]): SkillObject => ({ ...skill("Made", []), grantedSkills: [{ id: "Made", activeSkillTypes: types }] }) as unknown as SkillObject;
    const state = (types: string[], weapon: string) => inferredAnswer(made(types), weapon, new Map()).state;
    expect(state(["Attack", "Bow"], "Bow")).toBe("usable");
    expect(state(["Attack", "Bow"], "Spear")).toBe("not-usable");
    expect(state(["Attack", "ShieldSkill", "Bow"], "Bow")).toBe("unknown");
    for (const flag of ["CrossbowSkill", "CrossbowAmmoSkill", "Spear", "Grenade"]) expect(state(["Attack", flag], "Bow"), flag).toBe("not-usable");
  });

  it("shows the source in each row", () => {
    const r = rank([skill("Shoot", [])], { weapon: "Bow", lists: { Shoot: ["Bow"] } });
    expect(r.rows[0]!.weaponSource).toBe("pob");
    expect(formatRanking(r)).not.toContain("your Bow");
    expect(formatRanking(r)).not.toContain("PoB weaponTypes)");
  });
});

describe("exclusion of a keyword with no mechanic tag", () => {
  it("removes each skill whose text names it, not only negated, and lists the names", () => {
    const skills = [skill("Zed", [], ["Bleeding"]), skill("Cut", [], ["Bleeding"]), skill("Never", [], ["Bleeding"]), skill("Dry", [])];
    const r = rank(skills, { exclude: ["Bleeding"], negated: { Never: ["Bleeding"] } });
    expect(names(r)).toEqual(["Dry", "Never"]);
    expect(r.exclusions[0]).toMatchObject({ applied: true, evidence: "text", removed: 2, removedNames: [{ name: "Cut", count: 1 }, { name: "Zed", count: 1 }], reason: null });
    expect(formatRanking(r)).toContain("Bleeding: removed 2 skills by skill text (no tag exists): Cut (1), Zed (1).");
  });

  it("shows CONFLICT for a locked skill whose text names it", () => {
    const r = rank([skill("Cut", [], ["Bleeding"])], { main: "Cut", exclude: ["Bleeding"] });
    expect(r.locked!.warnings[0]).toContain('CONFLICT: the skill text names excluded "Bleeding"');
  });
});

describe("a quality text mention", () => {
  it("never removes a skill in a text exclusion and gives a warning", () => {
    const quality = { ...skill("Maybe", []), keywords: [{ id: "Bleeding", found: ["quality-text"] }] } as unknown as SkillObject;
    const r = rank([quality, skill("Cut", [], ["Bleeding"])], { exclude: ["Bleeding"] });
    expect(names(r)).toEqual(["Maybe"]);
    expect(r.rows[0]!.warnings[0]).toContain('only the quality text mentions excluded "Bleeding"');
    expect(r.exclusions[0]).toMatchObject({ removed: 1, keptWithWarning: 1 });
  });

  it("keeps the real skills", () => {
    for (const [name, word] of [["Lightning Arrow", "Shock"], ["Ice Shards", "Freeze"], ["Flicker Strike", "Critical"]] as const) {
      const r = rank([real.skills.find((s) => s.displayName === name)!], { exclude: [word] });
      expect(r.exclusions[0], name).toMatchObject({ evidence: "text", removed: 0, keptWithWarning: 1 });
    }
  });
});

describe("tag decisions", () => {
  let decisions: ReturnType<typeof loadTagDecisions>;
  beforeAll(() => {
    decisions = loadTagDecisions(loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true }), real);
  });
  const run = (name: string, extra: { preferences?: string; require?: string; exclude?: string }): Ranking => {
    const rule = (m: string | undefined) => (m === undefined ? [] : [{ requestedMechanic: m, scope: ["skills"], semanticMatchRequired: true }]);
    const parsed = parseBuildIntent({
      ...JSON.parse(readFileSync(join(fixtures, "lightning-bow.json"), "utf8")),
      weapon: { mode: "engine_select", requestedName: null },
      hardRequirements: rule(extra.require),
      exclusions: rule(extra.exclude),
      preferences: extra.preferences === undefined ? [] : [{ mechanic: extra.preferences, weight: "high" }],
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
    const objects = { ...real, skills: [real.skills.find((s) => s.displayName === name)!] };
    return rankSkills(blueprintOf(parsed.intent, objects, { negated: new Map(), tagDecisions: decisions }), objects, { negated: new Map(), tagDecisions: decisions });
  };

  it("add: scores, satisfies a requirement and removes", () => {
    const r = run("Galvanic Rounds", { preferences: "Chaining" });
    expect(r.rows[0]!.matches).toEqual([{ preference: "Chaining", points: 4, evidence: "added" }]);
    expect(formatRanking(r)).toContain("Chaining +4 [added from skill text]");
    expect(run("Galvanic Rounds", { require: "Chaining" }).rows).toHaveLength(1);
    const x = run("Galvanic Rounds", { exclude: "Chaining" });
    expect(x.rows).toEqual([]);
    expect(x.exclusions[0]).toMatchObject({ removed: 1, removedNames: [{ name: "Galvanic Rounds", count: 1 }] });
  });

  it("uses (Lightning Rod, chaining): scores, does not satisfy a requirement, stays with a warning", () => {
    const r = run("Lightning Rod", { preferences: "Chaining" });
    expect(r.rows[0]!.matches).toEqual([{ preference: "Chaining", points: 4, evidence: "uses" }]);
    expect(formatRanking(r)).toContain("Chaining +4 [uses it (from skill text)]");
    expect(run("Lightning Rod", { require: "Chaining" }).rows).toEqual([]);
    const x = run("Lightning Rod", { exclude: "Chaining" });
    expect(x.rows[0]!.warnings[0]).toContain('the skill uses excluded "Chaining"');
    expect(x.exclusions[0]).toMatchObject({ removed: 0, keptWithWarning: 1 });
  });

  it("unsure (Cluster Grenade, lightning): no score, no removal, a note", () => {
    const r = run("Cluster Grenade", { preferences: "Lightning" });
    expect(r.rows[0]).toMatchObject({ score: 0, warnings: ["unsure: Lightning"] });
    expect(run("Cluster Grenade", { exclude: "Lightning" }).rows[0]!.warnings).toEqual(["unsure: Lightning"]);
    expect(run("Cluster Grenade", { require: "Lightning" }).rows).toEqual([]);
  });

  it("no (Ice Shards, chaining): nothing, also no text mention note", () => {
    for (const extra of [{ preferences: "Chaining" }, { exclude: "Chaining" }]) {
      const r = run("Ice Shards", extra);
      expect(r.rows[0]).toMatchObject({ score: 0, matches: [], warnings: [] });
    }
    expect(run("Ice Shards", { require: "Chaining" }).requirements[0]).toMatchObject({ dropped: 1, droppedWithTextMention: 0 });
  });

  it("leaves out developer entries and counts them", () => {
    const r = rank([skill("Playtest Spell", ["fire"]), skill("Real", ["fire"])], {});
    expect(names(r)).toEqual(["Real"]);
    expect(r.counts).toMatchObject({ skills: 2, developerSkills: 1 });
    expect(formatRanking(r)).toContain("1 developer entry (Playtest) is not in the list.");
  });
});

describe("needs", () => {
  let data: Parameters<typeof skillNeeds>[1];
  let links: ReturnType<typeof loadAscendancyLinks>;
  beforeAll(() => {
    const set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
    const weaponTypeIds = new Set(real.weaponTypes.map((w) => w.id));
    links = loadAscendancyLinks(set, real);
    data = { requirements: loadWeaponRequirements(set), lists: loadWeaponLists(set), grants: loadItemGrants(set, weaponTypeIds), links, sources: loadItemSources(set, weaponTypeIds), weaponTypeIds, poe2db: loadPoe2dbRequirements(real), classes: weaponClassTable(real).byId, grantOnly: new Set() };
  });
  const needs = (name: string): string[] => skillNeeds(real.skills.find((s) => s.displayName === name)!, data);

  it("names the weapons, the ascendancy, the weapon grant and the trigger", () => {
    expect(needs("Lightning Arrow")).toEqual(["Bow"]);
    expect(needs("Arc")).toEqual(["weapon: not stated (inferred: any weapon)"]);
    expect(needs("Bleeding Concoction")).toEqual(["Unarmed", "ascendancy skill (Pathfinder)"]);
    expect(needs("Elemental Expression")).toEqual(["weapon: not stated", "ascendancy skill (Invoker)", "triggered"]);
    expect(needs("Chaos Bolt")).toEqual(["weapon skill (Wand)"]);
    expect(needs("Boneshatter")).toEqual(["One Hand Mace, Two Hand Mace"]);
  });

  it("says triggered only for the first granted skill", () => {
    for (const name of ["Infernal Cry", "Arohongui's Bloodmoon", "Blade Plunge", "Fire Trap"]) expect(needs(name), name).not.toContain("triggered");
    expect(needs("Elemental Expression")).toContain("triggered");
  });

  it("shows a shield requirement as written and an inferred weapon group as not stated", () => {
    for (const name of ["Shield Charge", "Shield Wall", "Fortifying Cry"]) expect(needs(name), name).toEqual(["Armoured Shield"]);
    expect(needs("Infernal Cry")).toEqual(["weapon: not stated (inferred: Mace)"]);
  });

  it("shows an ascendancy and a weapon grant as alternatives, in one phrase", () => {
    expect(needs("Exsanguinate")).toEqual(["granted by Blood Mage or Wand"]);
  });

  it("shows the needs for each row and the locked skill, with no required weapon too", () => {
    const r = rank([skill("Arc", []), skill("Other", [])], { main: "Arc" });
    expect(formatRanking(r)).not.toContain("not stated");
  });
});

// D-052: these tests run over each skill and each weapon type.
describe("requirements over all skills", () => {
  let data: Parameters<typeof skillNeeds>[1];
  let weaponIds: string[];
  beforeAll(() => {
    const set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
    const weaponTypeIds = new Set(real.weaponTypes.map((w) => w.id));
    weaponIds = [...weaponTypeIds].sort();
    data = { requirements: loadWeaponRequirements(set), lists: loadWeaponLists(set), grants: loadItemGrants(set, weaponTypeIds), links: loadAscendancyLinks(set, real), sources: loadItemSources(set, weaponTypeIds), weaponTypeIds, poe2db: loadPoe2dbRequirements(real), classes: weaponClassTable(real).byId, grantOnly: new Set() };
  });
  const listIds = (s: SkillObject): string[] => [...new Set(s.grantsSkills.filter((id) => !isSupportPart(id)).flatMap((id) => data.lists.get(id) ?? []).map((n) => weaponIdOfPobName(n, data.weaponTypeIds)!))].sort();

  it("has a meaning for each gem text, uses each meaning and joins each entry to a skill", () => {
    const texts = [...new Set(data.requirements.values())].sort();
    expect(texts).toEqual([...Object.keys(REQUIREMENT_TEXTS), ...NOT_WEAPON_TEXTS].sort());
    expect(() => requirementOf("Any Wand")).toThrow(/has no meaning/);
    const skills = new Set(real.skills.map((s) => s.id));
    expect([...data.requirements.keys()].filter((id) => !skills.has(id))).toEqual([]);
    // 172 texts of PoB commit 275a1631, 77 new texts in 879a078b, and Parry and Shield Throw in 5e942cdb.
    expect(data.requirements.size).toBe(251);
  });

  it("gives unknown for a text that is not a weapon, for each weapon", () => {
    const gems = real.skills.filter((s) => NOT_WEAPON_TEXTS.includes(data.requirements.get(s.id) ?? ""));
    expect(gems.map((s) => s.displayName)).toEqual(["Soul Crystal: {0}"]);
    expect(weaponIds.length).toBeGreaterThan(0);
    for (const w of weaponIds) expect(weaponAnswer(gems[0]!, w, data)).toEqual({ state: "unknown", source: null });
  });

  it("holds each conflict between the gem text and weaponTypes", () => {
    let both = 0;
    const conflicts = real.skills.flatMap((s) => {
      const text = data.requirements.get(s.id);
      const list = listIds(s);
      if (text === undefined || list.length === 0) return [];
      both++;
      const r = requirementOf(text);
      const clash =
        r.kind === "shield" || r.kind === "not-weapon" ? true
        : r.kind === "weapons" ? [...r.ids].sort().join() !== list.join()
        : list.some((w) => r.excluded.includes(w) || (w === "Unarmed" && !text.includes("Unarmed")) || (text.includes("Melee") && (w === "Bow" || w === "Crossbow")));
      return clash ? [`${s.displayName}: ${text} / ${list.join(", ")}`] : [];
    });
    expect(both).toBeGreaterThan(150);
    expect(conflicts).toEqual([]);
  });

  it("gives no inferred answer that contradicts a statement of the sources", () => {
    const inferred = ["spell-inferred", "skill-type", "crafting-type"];
    const bad: string[] = [];
    for (const s of real.skills) {
      const stated = data.requirements.has(s.id) || listIds(s).length > 0 || data.poe2db.has(s.id);
      const shield = requirementOf(data.requirements.get(s.id) ?? "Bow").kind === "shield" || s.grantedSkills.some((g) => g.activeSkillTypes?.includes("ShieldSkill"));
      for (const w of weaponIds) {
        const a = weaponAnswer(s, w, data);
        if (a.source !== null && inferred.includes(a.source) && (stated || shield || data.grants.get(s.id)?.has(w))) bad.push(`${s.displayName} ${w}`);
        if (shield && data.requirements.has(s.id) && a.state !== "unknown") bad.push(`shield ${s.displayName} ${w}`);
      }
    }
    expect(bad).toEqual([]);
  });

  // The inferred rules do not answer for these skills. This list shows where a rule would be wrong about a skill that has data.
  it("holds each skill where an inferred rule differs from the data", () => {
    const wrong = real.skills.filter((s) =>
      weaponIds.some((w) => {
        const a = weaponAnswer(s, w, data);
        const guess = inferredAnswer(s, w, data.grants);
        return (a.source === "gem-text" || a.source === "pob") && guess.state !== "unknown" && guess.state !== a.state;
      }),
    );
    // Artillery Ballista has the type Bow and needs a Crossbow. Supercharged Slam has the group Mace and needs a Two Hand Mace.
    // Blade Plunge and Worldcutter have the group Sword and need a Two Hand Sword. Eclipse and Reflection are spells with a weapon text.
    expect(wrong.map((s) => s.displayName).sort()).toEqual(["Artillery Ballista", "Blade Plunge", "Eclipse", "Reflection", "Supercharged Slam", "Worldcutter"]);
  });

  it("shows a source for each unique skill, each base item grant and each modifier grant", () => {
    const set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
    const items = readSnapshotJson(set, "repoe-poe2", "data/base_items.json") as Record<string, { item_class: string; name: string; release_state: string; skills_granted?: string[] | null }>;
    const shown = (s: SkillObject): string => skillNeeds(s, data).join(" · ");
    const unique = real.skills.filter((s) => s.isUnique);
    expect(unique.length).toBeGreaterThan(0);
    for (const s of unique) expect(shown(s), s.id).toContain("unique item skill");
    let grants = 0;
    for (const item of Object.values(items)) {
      if (item.release_state !== "released" || item.name.startsWith("[DNT")) continue;
      for (const id of item.skills_granted ?? []) {
        const s = real.skills.find((x) => x.id === id);
        if (s === undefined) continue;
        grants++;
        // A weapon class shows by its weapon name, after "weapon skill" or "granted by". Another class shows in "granted by item".
        const label = data.weaponTypeIds.has(item.item_class) ? new RegExp(`(weapon skill \\(|granted by )[^·]*${weaponName(item.item_class)}`) : new RegExp(`granted by item \\([^)]*${item.item_class}`);
        expect(shown(s), `${s.id} ${item.item_class}`).toMatch(label);
        // A gem that the player can make never shows the item as the only source.
        if ((s.craftingLevel ?? 0) > 0) expect(shown(s), s.id).toContain("skill gem or ");
      }
    }
    expect(grants).toBeGreaterThan(100);
    for (const id of data.sources.keys()) {
      const s = real.skills.find((x) => x.id === id);
      if (s !== undefined) expect(shown(s), id).toMatch(/granted by item|unique item skill|modifier with no spawn weight/);
    }
  });

  it("says granted by item modifier only for a modifier with a spawn weight above 0", () => {
    const set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
    const mods = readSnapshotJson(set, "repoe-poe2", "data/mods.json") as Record<string, { generation_type: string; spawn_weights: { weight: number }[]; grants_skill_gems?: string[] | null }>;
    const weighted = new Map<string, boolean>();
    for (const mod of Object.values(mods)) {
      for (const id of mod.grants_skill_gems ?? []) {
        if (mod.generation_type === "unique") continue;
        weighted.set(id, (weighted.get(id) ?? false) || mod.spawn_weights.some((w) => w.weight > 0));
      }
    }
    let checked = 0;
    for (const s of real.skills) {
      const has = weighted.get(s.id);
      const ways = skillNeeds(s, data).join(" · ");
      expect(ways.includes("granted by item modifier"), s.id).toBe(has === true);
      expect(ways.includes("modifier with no spawn weight"), s.id).toBe(has === false);
      if (has !== undefined) checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("names the part when only a secondary part has a weapon list", () => {
    const needs = (name: string): string => skillNeeds(real.skills.find((s) => s.displayName === name)!, data)[0]!;
    expect(needs("Summon Companion")).toContain("Crossbow (for part: Basic Bolt)");
    expect(needs("Savage Fury")).toContain("(for part: Savage Fury)");
  });

  it("never shows not stated for a skill with a data requirement, and never shows a guess as a requirement", () => {
    for (const s of real.skills) {
      const needs = skillNeeds(s, data);
      const stated = data.requirements.has(s.id) || listIds(s).length > 0;
      const first = needs[0] ?? "";
      if (stated) expect(needs.join(), s.displayName).not.toContain("not stated");
      else if (data.poe2db.has(s.id)) expect(first, s.displayName).toContain("(poe2db, unconfirmed datamine)");
      else if (!data.grants.has(s.id)) expect(first, s.displayName).toMatch(isTriggerMeta(s) ? /^any weapon \(owner statement, not checked in game\)$/ : /^weapon: not stated( \(inferred: .+\))?$/);
      const text = data.requirements.get(s.id);
      // Shield Throw is the one skill whose PoB text and poe2db line have a different meaning.
      const both = s.displayName === "Shield Throw" ? "Buckler, Targe (Path of Building); Bucklers, Thrown Shield, Targes (poe2db, unconfirmed datamine)" : undefined;
      if (text !== undefined) expect(first, s.displayName).toBe(both ?? text);
    }
  });
});

describe("the word Area", () => {
  it("resolves to the mechanic tag area", () => {
    const r = rank([skill("Wide", ["area"]), skill("Thin", [])], { wishes: [["Area", "high"]] });
    expect(r.preferences[0]).toMatchObject({ used: true, keywordId: "AoESkill", tagIds: ["area"] });
    expect(r.rows.map((x) => [x.name, x.score])).toEqual([["Wide", 4], ["Thin", 0]]);
  });
});


describe("phase 2F weapon answers", () => {
  let data: Parameters<typeof skillNeeds>[1];
  let ids: string[];
  beforeAll(() => {
    const set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
    const weaponTypeIds = new Set(real.weaponTypes.map((w) => w.id));
    ids = [...weaponTypeIds].sort();
    const grants = loadItemGrants(set, weaponTypeIds);
    const sources = loadItemSources(set, weaponTypeIds);
    const links = loadAscendancyLinks(set, real);
    data = { requirements: loadWeaponRequirements(set), lists: loadWeaponLists(set), grants, links, sources, weaponTypeIds, poe2db: loadPoe2dbRequirements(real), classes: weaponClassTable(real).byId, grantOnly: grantOnlySkills(real, grants, sources, links) };
  });
  const named = (name: string): SkillObject => real.skills.find((s) => s.displayName === name && !s.isUnique)!;
  const answer = (name: string, weapon: string) => weaponAnswer(named(name), weapon, data);
  const usable = (name: string): string[] => ids.filter((w) => answer(name, w).state === "usable");
  /** A skill with the given requirement text and no other data. */
  const stated = (text: string, weapon: string, list?: string[]) =>
    weaponAnswer(skill("Made", []), weapon, { ...data, requirements: new Map([["Made", text]]), lists: new Map(list === undefined ? [] : [["Made", list]]) }).state;

  it("has a meaning for each poe2db line and stops on a new text", () => {
    expect([...new Set(POE2DB_REQUIREMENT_LINES.map((l) => l[1]))].sort()).toEqual(Object.keys(POE2DB_REQUIREMENT_TEXTS).sort());
    for (const [name, , url] of POE2DB_REQUIREMENT_LINES) {
      expect(url, name).toMatch(/^https:\/\/poe2db\.tw\/us\//);
      expect(real.skills.some((s) => s.displayName === name), name).toBe(true);
    }
    expect(() => poe2dbRequirementOf("Gauntlets")).toThrow(/has no meaning/);
    expect(() => loadPoe2dbRequirements(real, [["Arc", "Gauntlets", ""]])).toThrow(/has no meaning/);
  });

  it("gives a shared name only to the normal gem, and no fact when two normal gems share a name", () => {
    const made = (id: string, isUnique: boolean): SkillObject => ({ ...skill("Twin", [], [], id), isUnique }) as SkillObject;
    const lines = [["Twin", "Wands", "u"]] as const;
    expect([...loadPoe2dbRequirements({ skills: [made("a", false), made("b", true)] }, lines).keys()]).toEqual(["a"]);
    expect([...loadPoe2dbRequirements({ skills: [made("b", true)] }, lines).keys()]).toEqual(["b"]);
    expect([...loadPoe2dbRequirements({ skills: [made("a", false), made("c", false)] }, lines).keys()]).toEqual([]);
  });

  it("puts poe2db over the inferred rules and labels the answer", () => {
    // The inferred rule makes this spell usable with a Bow. The poe2db fact says that it needs a Wand.
    expect(inferredAnswer(named("The Stars Answer"), "Bow", data.grants)).toEqual({ state: "usable", source: "spell-inferred" });
    expect(answer("The Stars Answer", "Bow")).toEqual({ state: "not-usable", source: "poe2db" });
    expect(usable("The Stars Answer")).toEqual(["Wand"]);
    expect(usable("Spinning Inferno")).toEqual(["One Hand Mace", "Two Hand Mace"]);
    expect(skillNeeds(named("Spinning Inferno"), data)[0]).toBe("One Hand Maces, Two Hand Maces (poe2db, unconfirmed datamine)");
  });

  it("puts the PoB text over the inferred rules", () => {
    expect(inferredAnswer(named("Reflection"), "Dagger", data.grants).state).toBe("usable");
    expect(answer("Reflection", "Dagger")).toEqual({ state: "not-usable", source: "gem-text" });
    expect(usable("Reflection")).toEqual(["One Hand Sword", "Two Hand Sword"]);
    expect(answer("Eclipse", "Wand")).toEqual({ state: "not-usable", source: "gem-text" });
    expect(skillNeeds(named("Reflection"), data)[0]).toBe("One Hand Sword, Two Hand Sword");
  });

  it("has a poe2db fact and a PoB text together only for Shield Throw", () => {
    expect([...data.poe2db.keys()].filter((id) => data.requirements.has(id))).toEqual([named("Shield Throw").id]);
    expect(data.poe2db.size).toBe(16);
    // Each other line has a record with no PoB text. A name with two or more normal gems gives no fact.
    for (const [name] of POE2DB_REQUIREMENT_LINES.filter(([line]) => line !== "Shield Throw")) expect(real.skills.some((s) => s.displayName === name && !data.requirements.has(s.id)), name).toBe(true);
  });

  it("keeps a PoB answer for a locked main skill and makes a poe2db answer unknown", () => {
    const filters = makeFilters(real, { negated: new Map(), weaponRequirements: data.requirements, weaponLists: data.lists, itemGrants: data.grants, poe2dbRequirements: data.poe2db, grantOnly: data.grantOnly });
    const locked = (name: string, weapon: string) => filters.lockedAnswerOf(named(name), weapon, null, null);
    expect(locked("Cyclone", "Dagger")).toEqual({ state: "not-usable", source: "gem-text" });
    expect(locked("Cyclone", "One Hand Sword")).toEqual({ state: "usable", source: "gem-text" });
    expect(filters.answerOf(named("The Stars Answer"), "Dagger", null, null)).toEqual({ state: "not-usable", source: "poe2db" });
    expect(locked("The Stars Answer", "Dagger")).toEqual({ state: "unknown", source: "poe2db" });
    // Redirection needs a Quarterstaff. Hollow Palm can replace it when both hands are empty, so Unarmed is unknown.
    expect(filters.answerOf(named("Redirection"), "Unarmed", null, null)).toEqual({ state: "unknown", source: null });
    expect(locked("Redirection", "Unarmed")).toEqual({ state: "unknown", source: null });
    expect(locked("Redirection", "Dagger")).toEqual({ state: "not-usable", source: "gem-text" });
  });

  it("puts the base item grant and the PoB list over poe2db, and needs both sources when PoB has a text", () => {
    const wrong = new Map(real.skills.map((s) => [s.id, "Wands"]));
    for (const s of real.skills) {
      for (const w of ids) {
        const before = weaponAnswer(s, w, { ...data, poe2db: new Map() });
        const after = weaponAnswer(s, w, { ...data, poe2db: wrong });
        // The poe2db text allows only a Wand (D-122).
        if (data.requirements.has(s.id)) expect(after, `${s.displayName} ${w}`).toEqual(before.state === (w === "Wand" ? "usable" : "not-usable") ? before : { state: "unknown", source: null });
        else if (before.source === "base-item" || before.source === "pob") expect(after, `${s.displayName} ${w}`).toEqual(before);
      }
    }
  });

  it("gives unknown for a weapon that only the PoB text or only the poe2db text allows (D-122)", () => {
    const both = (text: string, line: string, weapon: string) =>
      weaponAnswer(skill("Made", []), weapon, { ...data, lists: new Map(), requirements: new Map([["Made", text]]), poe2db: new Map([["Made", line]]) });
    expect(both("Dagger", "Claws", "Dagger")).toEqual({ state: "unknown", source: null });
    expect(both("Dagger", "Claws", "Claw")).toEqual({ state: "unknown", source: null });
    expect(both("Dagger", "Claws", "Spear")).toEqual({ state: "not-usable", source: "gem-text" });
    // The two sources agree.
    expect(both("Any Martial Weapon, Unarmed", "Any Martial Weapon, Unarmed", "Unarmed")).toEqual({ state: "usable", source: "gem-text" });
    expect(both("Any Martial Weapon, Unarmed", "Any Martial Weapon, Unarmed", "Wand")).toEqual({ state: "not-usable", source: "gem-text" });
    // One source does not decide, so the answer is unknown.
    expect(both("Buckler, Targe", "Claws", "Spear")).toEqual({ state: "unknown", source: null });
  });

  it("reads an Any Martial Weapon text with the D-041 list, when no PoB list exists", () => {
    const all = (text: string): string[] => ids.filter((w) => stated(text, w) === "usable");
    const martial = ids.filter((w) => data.classes.get(w) === "martial");
    expect(all("Any Martial Weapon")).toEqual(martial);
    expect(all("Any Martial Weapon, Unarmed")).toEqual([...martial, "Unarmed"].sort());
    expect(all("Any Melee Martial Weapon")).toEqual(martial.filter((w) => !["Bow", "Crossbow", "TrapTool"].includes(w)));
    expect(all("Any non-Talisman Martial Weapon")).toEqual(martial.filter((w) => w !== "Talisman"));
    for (const w of ["Wand", "Sceptre", "Staff", "Unarmed"]) expect(stated("Any Martial Weapon", w), w).toBe("not-usable");
    expect(stated("Any Melee Martial Weapon", "TrapTool")).toBe("unknown");
    expect(stated("Any Melee Martial Weapon", "Bow")).toBe("not-usable");
    // A PoB list keeps priority.
    expect(stated("Any Melee Martial Weapon", "Bow", ["Bow"])).toBe("usable");
    expect(stated("Any Martial Weapon", "Spear", ["Bow"])).toBe("not-usable");
  });

  it("keeps a shield requirement unknown", () => {
    for (const text of ["Bucklers, Targes", "Bucklers, Thrown Shield, Targes"]) expect(poe2dbRequirementOf(text).kind).toBe("shield");
    expect(answer("Shield Throw", "Dagger").state).toBe("unknown");
  });

  it("makes a trigger meta gem with no stated weapon usable with each weapon", () => {
    for (const name of ["Cast on Block", "Cast when Stunned", "Cast while Channelling"]) {
      expect(usable(name), name).toEqual(ids);
      expect(answer(name, "Dagger").source).toBe("owner-statement");
    }
    const made = (types: string[]): boolean => isTriggerMeta({ ...skill("Made", []), grantedSkills: [{ id: "Made", activeSkillTypes: types }] } as unknown as SkillObject);
    expect(made(["Meta", "TriggersOtherSkill"])).toBe(true);
    expect(made(["Meta", "Triggered"])).toBe(false);
    expect(made(["TriggersOtherSkill"])).toBe(false);
    // A stated weapon wins.
    expect(answer("Feral Invocation", "Dagger")).toEqual({ state: "not-usable", source: "gem-text" });
    expect(answer("Spellslinger", "Dagger").state).toBe("unknown");
  });

  it("holds each pair rule with a source", () => {
    for (const r of PAIR_RULES) expect(Object.values(PAIR_LABELS)).toContain(r.source);
    for (const r of PAIR_RULES.filter((x) => x.source === PAIR_LABELS.community)) {
      expect(r.urls?.length).toBeGreaterThan(0);
      expect(r.readDate).toBe("2026-12-16");
    }
    expect(pairRule("Dagger", "Sceptre")).toMatchObject({ state: "allowed", source: PAIR_LABELS.ownerFact });
    for (const w of ["Spear", "One Hand Mace", "One Hand Sword", "Wand"]) expect(pairRule("Sceptre", w)?.state, w).toBe("allowed");
    for (const w of ["Bow", "Crossbow", "Warstaff"]) expect(pairRule("Sceptre", w)?.state, w).toBe("not-allowed");
    for (const w of ["Crossbow", "Warstaff", "Talisman"]) expect(pairRule("Wand", w)?.state, w).toBe("not-allowed");
    for (const [a, b, passive] of [["Sceptre", "Talisman", "Lord of the Wilds"], ["Wand", "Bow", "Arcane Archery"], ["Sceptre", "Two Hand Mace", "Giant's Blood"], ["Wand", "Two Hand Sword", "Giant's Blood"], ["Sceptre", "Two Hand Axe", "Giant's Blood"], ["Wand", "Two Hand Axe", "Giant's Blood"]] as const)
      expect(pairRule(a, b)).toMatchObject({ state: "conditional", passive });
    expect(pairRule("Dagger", "Wand")).toMatchObject({ state: "not-allowed", source: PAIR_LABELS.ownerFact });
    for (const w of ["Spear", "One Hand Mace", "One Hand Sword"]) expect(pairRule(w, "Wand"), w).toMatchObject({ state: "not-allowed", source: PAIR_LABELS.community });
    for (const w of ["Claw", "Flail", "One Hand Axe"]) expect(pairRule("Wand", w), w).toBeUndefined();
    for (const w of ["Claw", "Flail", "One Hand Axe"]) expect(pairRule("Sceptre", w), w).toBeUndefined();
  });

  it("uses the pair rules only for a skill that only a weapon grants", () => {
    expect(data.grantOnly.has(named("Discipline").id)).toBe(true);
    for (const name of ["Exsanguinate", "Spellslinger", "Purity of Fire"]) expect(data.grantOnly.has(named(name).id), name).toBe(false);
    expect(answer("Discipline", "Dagger")).toMatchObject({ state: "usable", source: "weapon-pair", pair: { granting: "Sceptre" } });
    expect(answer("Discipline", "Bow").state).toBe("not-usable");
    expect(answer("Discipline", "Talisman")).toMatchObject({ state: "unknown", pair: { rule: { passive: "Lord of the Wilds" } } });
    expect(answer("Discipline", "Claw").state).toBe("unknown");
    expect(answer("Discipline", "Wand").state).toBe("usable");
    expect(answer("Chaos Bolt", "Sceptre").state).toBe("usable");
    expect(answer("Chaos Bolt", "Dagger").state).toBe("not-usable");
    expect(answer("Chaos Bolt", "Claw").state).toBe("unknown");
    expect(answer("Firebolt", "Dagger").state).toBe("not-usable");
    expect(answer("Firebolt", "Claw").state).toBe("not-usable");
    for (const id of data.grantOnly) {
      const s = real.skills.find((x) => x.id === id)!;
      expect(weaponAnswer(s, "Unarmed", data).state, s.displayName).toBe("not-usable");
    }
  });

  it("names each hidden skill with the source of the answer", () => {
    const parsed = parseBuildIntent({ ...JSON.parse(readFileSync(join(fixtures, "lightning-bow.json"), "utf8")), weapon: { mode: "must_use", requestedName: "Dagger" }, hardRequirements: [], exclusions: [], preferences: [] });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
    const game: GameData = { negated: new Map(), weaponRequirements: data.requirements, weaponLists: data.lists, itemGrants: data.grants, poe2dbRequirements: data.poe2db, grantOnly: data.grantOnly };
    const r = rankSkills(blueprintOf(parsed.intent, real, game), real, { ...game, top: 10_000 });
    const total = r.weapon.hidden.reduce((n, h) => n + h.removed, 0);
    expect(total).toBe(r.weapon.notUsable);
    for (const h of r.weapon.hidden) expect(h.removedNames.reduce((n, x) => n + x.count, 0), h.source).toBe(h.removed);
    expect(r.weapon.hidden.find((h) => h.source === "poe2db, unconfirmed datamine")!.removedNames).toContainEqual({ name: "The Stars Answer", count: 1 });
    expect(formatRanking(r)).toContain("(poe2db, unconfirmed datamine): ");
  });

  it("shows the second weapon, the labels and each unknown row in the text", () => {
    const run = (weapon: string, names: string[]): string => {
      const parsed = parseBuildIntent({ ...JSON.parse(readFileSync(join(fixtures, "lightning-bow.json"), "utf8")), weapon: { mode: "must_use", requestedName: weapon }, hardRequirements: [], exclusions: [], preferences: [] });
      if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
      const objects = { ...real, skills: names.map(named) };
      const game: GameData = { negated: new Map(), weaponRequirements: data.requirements, weaponLists: data.lists, itemGrants: data.grants, poe2dbRequirements: data.poe2db, grantOnly: data.grantOnly };
      return formatRanking(rankSkills(blueprintOf(parsed.intent, objects, game), objects, game));
    };
    const dagger = run("Dagger", ["Discipline", "Chaos Bolt", "Viper Strike", "Cast on Block", "Firebolt"]);
    expect(dagger).toMatch(/Discipline .*needs: also needs a Sceptre \(owner fact, in game\)/);
    expect(dagger).toContain("needs a Wand, owner fact, in game): Chaos Bolt (1).");
    expect(run("Claw", ["Chaos Bolt"])).toMatch(/Chaos Bolt .*\| weapon: unknown \| needs:/);
    expect(dagger).toMatch(/Viper Strike .*needs: Dagger/);
    expect(run("Wand", ["The Stars Answer"])).toContain("Wands (poe2db, unconfirmed datamine)");
    expect(dagger).toContain("any weapon (owner statement, not checked in game)");
    expect(dagger).toContain("    Hidden, 1 skill (weapon pair rule, needs a Staff, deduced from the two-hand tag of the item data): Firebolt (1).");
    expect(dagger).not.toMatch(/\d\. Firebolt/);
    expect(dagger).toContain("2 not usable");
    expect(run("Talisman", ["Discipline"])).toMatch(/weapon: unknown \| needs: also needs a Sceptre with the passive Lord of the Wilds/);
  });

  it("uses the selected off-hand and keeps the legacy weapon answers when it is omitted", () => {
    const raw = JSON.parse(readFileSync(join(fixtures, "lightning-bow.json"), "utf8"));
    const set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
    const game: GameData = {
      negated: new Map(),
      weaponRequirements: data.requirements,
      weaponLists: data.lists,
      itemGrants: data.grants,
      poe2dbRequirements: data.poe2db,
      grantOnly: data.grantOnly,
      inherentOffHandGrants: loadInherentOffHandGrants(set),
    };
    const objects = { ...real, skills: ["Discipline", "Chaos Bolt", "Magma Barrier", "Shield Charge"].map(named) };
    const run = (main: string, offHand?: string, locked?: string): Ranking => {
      const parsed = parseBuildIntent({
        ...raw,
        schemaVersion: offHand === undefined ? "2b.1" : "2g.1",
        weapon: { mode: "must_use", requestedName: main },
        ...(offHand === undefined ? {} : { offHand: { mode: "must_use", requestedName: offHand } }),
        ...(locked === undefined ? {} : { target: { mainSkill: { mode: "must_use", requestedName: locked } } }),
        hardRequirements: [], exclusions: [], preferences: [],
      });
      if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
      return rankSkills(blueprintOf(parsed.intent, objects, game), objects, game);
    };
    const legacy = run("Dagger");
    expect(legacy.weapon.equipmentPair).toBeNull();
    expect(legacy.rows.map((s) => [s.name, s.weapon])).toEqual([["Discipline", "usable"], ["Magma Barrier", "unknown"], ["Shield Charge", "unknown"]]);
    expect(legacy.rows[0]!.needs).toContain("also needs a Sceptre (owner fact, in game)");

    const sceptre = run("Dagger", "Sceptre");
    expect(sceptre.weapon.equipmentPair?.state).toBe("allowed");
    expect(sceptre.rows.map((s) => [s.name, s.weapon])).toEqual([["Discipline", "usable"]]);
    expect(sceptre.rows[0]!.needs.some((n) => n.startsWith("also needs"))).toBe(false);

    const buckler = run("Dagger", "Buckler");
    expect(buckler.rows.map((s) => [s.name, s.weapon])).toEqual([["Magma Barrier", "usable"]]);

    const wrong = run("Dagger", "Wand", "Chaos Bolt");
    expect(wrong.weapon.equipmentPair?.state).toBe("conflict");
    expect(wrong.blocking).toHaveLength(1);
    expect(wrong.locked).toMatchObject({ name: "Chaos Bolt", weapon: "not-usable" });

    for (const main of ["Spear", "One Hand Sword", "One Hand Mace"]) {
      const uncertain = run(main, "Wand");
      expect(uncertain.blocking, main).toEqual([]);
      expect(formatRanking(uncertain), main).toContain('Off-hand "Wand": WARNING');
      expect(uncertain.rows, main).toContainEqual(expect.objectContaining({ name: "Chaos Bolt", weapon: "unknown" }));
    }
  });
});
