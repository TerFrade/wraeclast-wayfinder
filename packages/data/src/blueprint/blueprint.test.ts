// Tests of the phase 2E build input blueprint. They use the real snapshot set.
import { loadItemGrants, loadWeaponLists, loadWeaponRequirements } from "../rank/load-ranking-data.js";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { mapIntent, snapshotIdOf } from "../intent/map.js";
import { readJsonFile } from "../intent/read-json.js";
import { SYNONYMS } from "../intent/synonyms.js";
import { buildIntentSchema, parseBuildIntent, type BuildIntent } from "../intent/schema.js";
import { buildObjects } from "../objects/build.js";
import { loadModifiers } from "../objects/modifiers.js";
import { loadSkillEffects } from "../objects/skill-effects.js";
import type { ModifierSet } from "../objects/modifier-schemas.js";
import type { ObjectSet } from "../objects/schemas.js";
import { negatedMentions } from "../rank/mentions.js";
import { rankSkills } from "../rank/rank.js";
import { loadTagDecisions } from "../rank/tag-decisions.js";
import { loadSnapshotSet, readSnapshotSetFile } from "../set.js";
import { loadSkillAilments } from "../mechanics/load.js";
import type { GameData } from "./filters.js";
import { assertComplete, ENTRY_STATES, formatBlueprint, inputPaths, listEntries, makeBlueprint, serializeBlueprint, type Blueprint } from "./blueprint.js";

const here = fileURLToPath(new URL(".", import.meta.url));
const packageRoot = resolve(here, "..", "..");
const examples = resolve(packageRoot, "..", "..", "examples");
const fixtures = join(packageRoot, "src", "rank", "fixtures");

let objects: ObjectSet;
let modifiers: ModifierSet;
let data: GameData;
beforeAll(() => {
  const set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
  objects = buildObjects(set);
  modifiers = loadModifiers({ allowUnverified: true });
  data = {
    negated: negatedMentions(set, objects),
    tagDecisions: loadTagDecisions(set, objects),
    skillEffects: loadSkillEffects(set, objects, modifiers),
    skillAilments: loadSkillAilments(set, objects.skills),
    weaponRequirements: loadWeaponRequirements(set),
    weaponLists: loadWeaponLists(set),
    itemGrants: loadItemGrants(set, new Set(objects.weaponTypes.map((w) => w.id))),
  };
}, 120_000);

const select = { mode: "engine_select", requestedName: null };
const rule = (requestedMechanic: string, scope: string[] = ["skills"]) => ({ requestedMechanic, scope, semanticMatchRequired: true });
/** A Build Intent with each optional value empty. */
const blank = {
  schemaVersion: "2b.1",
  acquisitionMode: "ssf",
  character: { class: select, ascendancy: select },
  weapon: select,
  unarmed: { mode: "engine_select" },
  target: { mainSkill: select },
  inspirationSkills: [],
  hardRequirements: [],
  exclusions: [],
  preferences: [],
  playstyle: { manualCombatActionLimit: null, preferSimpleRotation: false, clearFocus: "low", bossFocus: "low", defensivePreference: "balanced" },
  campaign: { scope: "start_to_endgame", generateMilestones: true, allowTemporaryBridgeSetup: true },
  playerDescription: "",
};

function parse(input: unknown): BuildIntent {
  const r = parseBuildIntent(input);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.intent;
}

function make(changes: Record<string, unknown> = {}): { intent: BuildIntent; bp: Blueprint } {
  const intent = parse({ ...blank, ...changes });
  return { intent, bp: makeBlueprint(intent, mapIntent(intent, objects, undefined, modifiers), objects, data) };
}

/** Each input field has a value, and each list has an item. */
const full = {
  schemaVersion: "4.2b.1",
  exampleOnly: false,
  gamePatch: "1.0.0",
  character: { class: { mode: "must_use", requestedName: "Ranger" }, ascendancy: { mode: "must_not_use", requestedName: "Deadeye" } },
  weapon: { mode: "must_use", requestedName: "Bow" },
  unarmed: { mode: "must_not_use" },
  target: { mainSkill: { mode: "must_use", requestedName: "Lightning Arrow", sourceType: "gem" } },
  inspirationSkills: [{ requestedName: "Spark" }, { requestedName: "Arc" }],
  hardRequirements: [rule("Projectile", ["skills", "passives"])],
  exclusions: [rule("Minions")],
  preferences: [{ mechanic: "Chaining", weight: "high" }],
  defences: { main: "Evasion", second: "Block" },
  lockedPassives: [4850, 17303],
  playstyle: { manualCombatActionLimit: 0, preferSimpleRotation: true, clearFocus: "high", bossFocus: "medium", defensivePreference: "defensive" },
  campaign: { scope: "endgame_only", generateMilestones: false, allowTemporaryBridgeSetup: false },
  playerDescription: "My text.",
};

describe("each input field", () => {
  /** Each field path of the schema, with one item in each list. */
  const paths = (): string[] => inputPaths(buildIntentSchema, parse({ ...blank, ...full, inspirationSkills: [{ requestedName: "Arc" }] }));

  it("has an entry with a state, also with each field empty", () => {
    for (const changes of [full, {}]) {
      const { intent, bp } = make(changes);
      const entries = listEntries(bp);
      const held = entries.flatMap((e) => e.paths);
      expect(inputPaths(buildIntentSchema, intent).filter((p) => !held.includes(p))).toEqual([]);
      expect(new Set(held).size).toBe(held.length);
      for (const e of entries) {
        expect(ENTRY_STATES, e.label).toContain(e.state);
        // Only a source type that stops the lock gives a reason to a used entry.
        if (!(e.label === "Source type" && e.state === "used")) expect(e.reason === null, `${e.label} ${e.state}`).toBe(e.state === "used");
      }
    }
  });

  it("includes each field that the schema defines", () => {
    // The list of schema fields, so that a change of the schema shows here.
    expect(Object.keys(buildIntentSchema.shape).filter((k) => !paths().some((p) => p === k || p.startsWith(`${k}.`) || p.startsWith(`${k}[`)))).toEqual([]);
    expect(paths()).toContain("target.mainSkill.sourceType");
    expect(paths()).toContain("exclusions[0].semanticMatchRequired");
  });

  it("keeps the selected record of the main skill, and has no selection when the input has none", () => {
    const selection = { recordId: "Metadata/Items/Gem/SkillGemUniqueEarthboundTriggeredSpark", snapshotId: snapshotIdOf(objects) };
    const main = (chosen?: typeof selection): Blueprint["mainSkill"] =>
      make({ schemaVersion: "4.1c.1", target: { mainSkill: { mode: "must_use", requestedName: "Spark", ...(chosen === undefined ? {} : { selection: chosen }) } } }).bp.mainSkill;
    expect(main(selection)).toMatchObject({ state: "used", resolvedId: selection.recordId, selection, notLocked: null });
    expect(main()).toMatchObject({ state: "used", resolvedId: "Metadata/Items/Gems/SkillGemSpark", notLocked: null });
    expect(main()).not.toHaveProperty("selection");
    // A record that is not in the snapshot does not lock a skill, and the blueprint keeps what the player sent.
    const missing = { ...selection, recordId: "missing" };
    expect(main(missing)).toMatchObject({ state: "not recognised", resolvedId: null, selection: missing, notLocked: expect.stringContaining("did not lock") });
  });

  it("stops when the schema gets a field that has no entry", () => {
    const { intent, bp } = make(full);
    const grown = buildIntentSchema.extend({ newField: z.string().optional() });
    expect(() => assertComplete(intent, bp, grown)).toThrow(/no entry for newField/);
    const inList = buildIntentSchema.extend({ preferences: z.array(z.strictObject({ mechanic: z.string(), weight: z.string(), resolvedMechanicId: z.null().optional(), extra: z.string().optional() })) });
    expect(() => assertComplete(intent, bp, inList)).toThrow(/preferences\[0\]\.extra/);
  });

  it("keeps each value that the player entered", () => {
    const { bp } = make(full);
    const text = formatBlueprint(bp);
    for (const v of ["1.0.0", "Ranger", "Deadeye", "Bow", "Lightning Arrow", "gem", "Spark", "Arc", "Projectile", "skills, passives", "Minions", "Chaining", "high, 4 points", "Evasion", "Block", "4850", "17303", "defensive", "endgame_only", "My text."]) expect(text, v).toContain(v);
  });
});

describe("states", () => {
  const states = (bp: Blueprint): string[] => bp.preferences.items.map((x) => x.state);

  it("says not given for each empty field", () => {
    const { bp } = make();
    for (const e of [bp.file.exampleOnly, bp.file.gamePatch, bp.character.class, bp.character.ascendancy, bp.weapon, bp.unarmed, bp.mainSkill, bp.mainSkill.sourceType, bp.likedSkills, bp.hardRequirements, bp.exclusions, bp.preferences, bp.defences.main, bp.defences.second, bp.lockedPassives, bp.playstyle.manualCombatActionLimit, bp.playerDescription]) expect(e.state).toBe("not given");
    // A value of no or 0 is a value.
    expect(bp.playstyle.preferSimpleRotation.state).toBe("not used yet");
  });

  it("says used only for what the ranking applies", () => {
    const { bp } = make(full);
    expect([bp.weapon.state, bp.mainSkill.state, bp.hardRequirements.items[0]!.state, bp.exclusions.items[0]!.state, bp.preferences.items[0]!.state]).toEqual(["used", "used", "used", "not used yet", "used"]);
    // No minion skill has the required tag and works with a Bow.
    expect(bp.exclusions.items[0]!.reason).not.toBeNull();
    expect([bp.character.class.state, bp.character.ascendancy.state, bp.unarmed.state, bp.likedSkills.state]).toEqual(["not used yet", "not used yet", "not used yet", "not used yet"]);
    expect(bp.hardRequirements.items[0]!.scope.note).toContain("Only the part");
  });

  it("shows the defences and the locked passives, and says that the skill list does not use them", () => {
    const { bp } = make(full);
    expect([bp.defences.main, bp.defences.second].map(({ value, state }) => [value, state])).toEqual([["Evasion", "not used yet"], ["Block", "not used yet"]]);
    expect(bp.lockedPassives).toMatchObject({ value: [4850, 17303], state: "not used yet" });
    // null is a choice of its own, but it gives nothing to apply.
    const open = make({ schemaVersion: "4.2b.1", defences: { main: null, second: null }, lockedPassives: [] }).bp;
    expect([open.defences.main.state, open.defences.second.state, open.lockedPassives.state]).toEqual(["not given", "not given", "not given"]);
  });

  it("does not apply an excluded weapon", () => {
    expect(make({ weapon: { mode: "must_not_use", requestedName: "Bow" } }).bp.weapon.state).toBe("not used yet");
  });

  it("does not apply a rule whose scope has no skills, a modifier or a requirement with no tag", () => {
    const { bp } = make({ exclusions: [rule("Minions", ["passives"]), rule("Attack speed")], hardRequirements: [rule("Bleeding")] });
    expect([...bp.exclusions.items, ...bp.hardRequirements.items].map((x) => x.state)).toEqual(["not used yet", "not used yet", "not used yet"]);
    expect(bp.exclusions.items[0]!.reason).toContain('only the scope "skills"');
    expect(bp.exclusions.items[0]!.scope.state).toBe("not used yet");
  });

  it("says that no skill in the list gets points for an effect when only the main skill does", () => {
    const preferences = [{ mechanic: "Accuracy Rating", weight: "high" }];
    expect(states(make({ preferences }).bp)).toEqual(["used"]);
    const { bp } = make({ preferences, target: { mainSkill: { mode: "must_use", requestedName: "War Banner" } } });
    expect(bp.mainSkill.state).toBe("used");
    expect(bp.preferences.items[0]).toMatchObject({ state: "not used yet", match: null });
    for (const text of [bp.preferences.items[0]!.reason, bp.preferences.items[0]!.matchReason])
      expect(text).toContain("Your other choices leave no skill in the list that gets points for this effect.");
  });

  it("says the same when a skill in the list only makes the effect worse", () => {
    const { bp } = make({ preferences: [{ mechanic: "Attack Speed", weight: "high" }], hardRequirements: [rule("Wyvern")] });
    expect(bp.preferences.items[0]).toMatchObject({ state: "not used yet", match: null });
    expect(bp.preferences.items[0]!.reason).toContain("Your other choices leave no skill in the list that gets points for this effect.");
    const rend = rankSkills(bp, objects, { ...data, top: 10_000 }).rows.find(({ name }) => name === "Rend")!;
    expect(rend).toMatchObject({ score: 0, matches: [] });
    const lines = [...data.skillEffects!.get(rend.id)!.values()].flat().filter(({ texts }) => texts.some(({ text }) => text.includes("less Attack Speed")));
    expect(lines.map(({ helps }) => helps)).toEqual([false]);
  });

  it("keeps the candidates of an unknown or ambiguous name", () => {
    const { bp } = make({ target: { mainSkill: { mode: "must_use", requestedName: "Spark" } }, preferences: [{ mechanic: "Zzzz", weight: "low" }] });
    expect(bp.mainSkill.state).toBe("not recognised");
    expect(bp.mainSkill.candidates.length).toBeGreaterThan(1);
    expect(states(bp)).toEqual(["not recognised"]);
  });

  it("does not lock a main skill from a source that it cannot check, and uses that source type", () => {
    const { bp } = make({ target: { mainSkill: { mode: "must_use", requestedName: "Arc", sourceType: "unique" } } });
    expect([bp.mainSkill.state, bp.mainSkill.sourceType.state]).toEqual(["not used yet", "used"]);
  });

  it("does not say that it does not know a mechanic tag of the data", () => {
    const known = "The data has a skill tag with this name, but the tool cannot use it.";
    const other = "The tool does not know this name.";
    const { bp } = make({
      target: { mainSkill: { mode: "must_use", requestedName: "Cast" } },
      preferences: ["cast", "Zzzz", "Exceptional"].map((mechanic) => ({ mechanic, weight: "low" })),
      exclusions: [rule("Vaal"), rule("Yyyy")],
    });
    const said = (list: { items: { state: string; reason: string | null }[] }) => list.items.map((x) => [x.state, x.reason]);
    // "Exceptional" is a tag of the data, but not a mechanic tag.
    expect(said(bp.preferences)).toEqual([["not recognised", known], ["not recognised", other], ["not recognised", other]]);
    expect(said(bp.exclusions)).toEqual([["not recognised", known], ["not recognised", other]]);
    // A skill name is not a mechanic name.
    expect(bp.mainSkill).toMatchObject({ state: "not recognised", reason: "The tool does not know this name as a skill gem. The skill can come from a different source." });
    const gem = make({ target: { mainSkill: { mode: "must_use", requestedName: "Cast", sourceType: "gem" } } });
    expect(gem.bp.mainSkill).toMatchObject({ state: "not recognised", reason: other });
  });

  it("counts a duplicate mechanic one time and does not use an excluded preference", () => {
    const { bp } = make({
      exclusions: [rule("Bleeding")],
      preferences: [{ mechanic: "Chain", weight: "low" }, { mechanic: "Chaining", weight: "high" }, { mechanic: "Bleedings", weight: "high" }, { mechanic: "Poison", weight: "medium" }],
    });
    expect(states(bp)).toEqual(["not used yet", "used", "not used yet", "used"]);
    expect(bp.preferences.items.map((x) => x.match)).toEqual([null, "tag", null, "causes"]);
    expect(bp.preferences.items.map((x) => x.points)).toEqual([1, 4, 4, 2]);
  });

  it("does not say used for a preference that no skill can match", () => {
    const intent = parse({ ...blank, preferences: [{ mechanic: "Bow", weight: "high" }] });
    const mapped = mapIntent(intent, objects, undefined, modifiers);
    // With no tag decisions, no skill has the tag bow.
    const p = makeBlueprint(intent, mapped, objects, { negated: data.negated }).preferences.items[0]!;
    expect([p.state, p.match]).toEqual(["not used yet", "tag"]);
    expect(p.reason).toContain("No skill has the tag bow");
  });

  // D-052: a general check over each mechanic keyword.
  it("says used for a preference and an exclusion only when the ranking changes", () => {
    const wrong: string[] = [];
    const rankOf = (bp: Blueprint) => rankSkills(bp, objects, { ...data, top: 10_000 });
    for (const k of objects.keywords.filter((x) => x.class === "mechanic")) {
      const wish = make({ preferences: [{ mechanic: k.id, weight: "high" }] }).bp;
      const scores = rankOf(wish).rows.some((r) => r.matches.length > 0);
      if ((wish.preferences.items[0]!.state === "used") !== scores) wrong.push(`preference ${k.id}`);
      const out = make({ exclusions: [rule(k.id)] }).bp;
      const r = rankOf(out);
      const changed = r.counts.removedByExclusions > 0 || r.rows.some((x) => x.warnings.length > 0);
      if ((out.exclusions.items[0]!.state === "used") !== changed) wrong.push(`exclusion ${k.id}`);
    }
    expect(wrong).toEqual([]);
  }, 300_000);
});

// A state must agree with the real ranking when the choices act together.
describe("states with other choices", () => {
  interface Combo {
    weapon?: string;
    main?: string;
    require: string[];
    exclude: string[];
    wishes: string[];
  }
  const input = (c: Combo): Record<string, unknown> => ({
    ...(c.weapon === undefined ? {} : { weapon: { mode: "must_use", requestedName: c.weapon } }),
    ...(c.main === undefined ? {} : { target: { mainSkill: { mode: "must_use", requestedName: c.main } } }),
    hardRequirements: c.require.map((m) => rule(m)),
    exclusions: c.exclude.map((m) => rule(m)),
    preferences: c.wishes.map((mechanic) => ({ mechanic, weight: "high" })),
  });
  const rankOf = (c: Combo) => rankSkills(make(input(c)).bp, objects, { ...data, top: 10_000 });
  /** What a filter changes: the skills and their warnings. A "text mention" note belongs to a preference. */
  const skillsOf = (c: Combo): string => {
    const r = rankOf(c);
    return JSON.stringify([r.rows.map((x) => [x.id, x.warnings.filter((w) => !w.startsWith("text mention"))]).sort(), r.locked?.warnings.filter((w) => !w.startsWith("text mention")) ?? null]);
  };
  const without = (list: string[], i: number): string[] => list.filter((_, j) => j !== i);

  /** Each entry whose state does not agree with the ranking. */
  function check(c: Combo): string[] {
    const bp = make(input(c)).bp;
    const wrong: string[] = [];
    const say = (what: string, state: string): void => {
      wrong.push(`${what} "${state}" in ${JSON.stringify(c)}`);
    };
    const r = rankOf(c);
    bp.preferences.items.forEach((p, i) => {
      const scores = r.rows.some((x) => x.matches.some((m) => m.preference === c.wishes[i]));
      if ((p.state === "used") !== scores) say(`preference ${c.wishes[i]}`, p.state);
    });
    const all = skillsOf(c);
    bp.hardRequirements.items.forEach((e, i) => {
      const changed = skillsOf({ ...c, require: without(c.require, i) }) !== all;
      if ((e.state === "used") !== changed) say(`requirement ${c.require[i]}`, e.state);
    });
    bp.exclusions.items.forEach((e, i) => {
      const changed = skillsOf({ ...c, exclude: without(c.exclude, i) }) !== all;
      if ((e.state === "used") !== changed) say(`exclusion ${c.exclude[i]}`, e.state);
    });
    return wrong;
  }

  it("agrees with the ranking for many combinations", () => {
    const weapons = [undefined, "Bow", "One Hand Mace", "Wand"];
    const mains = [undefined, "Lightning Arrow", "Arc", "Boneshatter"];
    const requirements = [[], ["Projectile"], ["Minion"], ["Lightning"], ["Projectile", "Fire"]];
    const exclusionSets = [[], ["Minion"], ["Bleeding"], ["Fire", "Projectile"], ["Poison", "Chaining"], ["Sword", "Attack"]];
    const wishSets = [["Projectile"], ["Minion", "Chaining"], ["Bleeding", "Fire"], ["Lightning", "Area"], ["Sword", "Poison"]];
    const wrong: string[] = [];
    for (let i = 0; i < 60; i++) {
      const require = requirements[i % requirements.length]!;
      const exclude = exclusionSets[(i + Math.floor(i / 5)) % exclusionSets.length]!;
      // A preference for an excluded mechanic changes the list through the exclusion. Other tests check it.
      const wishes = wishSets[(i + Math.floor(i / 7)) % wishSets.length]!.filter((w) => !exclude.includes(w) && !require.includes(w));
      const weapon = weapons[(i + Math.floor(i / 3)) % weapons.length];
      const main = mains[Math.floor(i / 4) % mains.length];
      wrong.push(...check({ require, exclude, wishes, ...(weapon === undefined ? {} : { weapon }), ...(main === undefined ? {} : { main }) }));
    }
    expect(wrong).toEqual([]);
  }, 300_000);

  it("does not say used when the other choices leave no skill for the entry", () => {
    const c: Combo = { weapon: "Bow", require: ["Projectile"], exclude: ["Minion"], wishes: ["Herald"] };
    expect(check(c)).toEqual([]);
    const { bp } = make(input(c));
    expect([bp.exclusions.items[0]!.state, bp.preferences.items[0]!.state]).toEqual(["not used yet", "not used yet"]);
    expect(bp.preferences.items[0]!.reason).toContain("Your other choices leave no skill that this preference matches.");
  });

  it("names the other choice that already does the same work", () => {
    // Each skill that the exclusion removes lacks the required tag.
    const { bp } = make(input({ require: ["Minion"], exclude: ["Grenade"], wishes: [] }));
    expect(bp.exclusions.items[0]!.state).toBe("not used yet");
    expect(bp.exclusions.items[0]!.reason).toContain('Other choices already do this: "Minion"');
    expect(bp.hardRequirements.items[0]!.state).toBe("used");
  });

  it("counts a second requirement or exclusion for the same mechanic one time", () => {
    const required = make(input({ require: ["Chain", "Chaining"], exclude: [], wishes: [] })).bp.hardRequirements;
    const excluded = make(input({ require: [], exclude: ["Minion", "Minions"], wishes: [] })).bp.exclusions;
    for (const list of [required, excluded]) {
      expect(list.items.map((x) => x.state)).toEqual(["used", "not used yet"]);
      expect(list.items[1]!.reason).toContain("counts one time");
    }
  });
});

describe("main skill source and texts", () => {
  const main = (requestedName: string, sourceType: string): Blueprint => make({ target: { mainSkill: { mode: "must_use", requestedName, sourceType } } }).bp;

  it("says used for a source type that stops the lock", () => {
    const stopped = main("Arc", "unique");
    expect([stopped.mainSkill.state, stopped.mainSkill.sourceType.state]).toEqual(["not used yet", "used"]);
    expect(stopped.mainSkill.sourceType.reason).toContain("stops the lock");
    expect(main("Zzzz", "unique").mainSkill.sourceType.state).toBe("not used yet");
    const text = formatBlueprint(stopped);
    expect(text).toContain('BLOCKING: The tool did not lock your main skill "Arc".');
    expect(text + serializeBlueprint(stopped)).not.toMatch(/Phase 2B|[Tt]he mapper|[Tt]he engine|[Tt]he list (does|cannot)/);
  });

  it("shows an unconfirmed match", () => {
    const intent = parse({ ...blank, preferences: [{ mechanic: "Zapword", weight: "low" }] });
    const synonym = { from: "Zapword", toType: "keyword" as const, toId: "Lightning", evidence: "test", evidenceLevel: "unconfirmed-datamine" as const };
    const bp = makeBlueprint(intent, mapIntent(intent, objects, [...SYNONYMS, synonym], modifiers), objects, data);
    expect(bp.preferences.items[0]).toMatchObject({ rule: "synonym", evidenceLevel: "unconfirmed-datamine" });
    expect(formatBlueprint(bp)).toContain("unconfirmed match");
  });

  it("reads an input file with a byte order mark", () => {
    const file = join(mkdtempSync(join(tmpdir(), "wayfinder-")), "bom.json");
    writeFileSync(file, "\uFEFF" + JSON.stringify(blank));
    expect(readJsonFile(file)).toEqual(blank);
  });
});

describe("output", () => {
  const files = (): string[] => [...readdirSync(examples).map((f) => join(examples, f)), join(fixtures, "bleeding.json"), join(fixtures, "lightning-bow.json")];

  it("gives the same bytes for the same input", () => {
    for (const file of files()) {
      const run = (): string => serializeBlueprint(make(JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>).bp);
      expect(run()).toBe(run());
    }
  });

  it("works from the command line, the same in two processes", () => {
    const run = (...args: string[]): string =>
      execFileSync(process.execPath, ["--import", "tsx", join(here, "blueprint-cli.ts"), "--file", join(fixtures, "lightning-bow.json"), "--allow-unverified", ...args], { cwd: packageRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const json = run("--json");
    expect(run("--json")).toBe(json);
    expect((JSON.parse(json) as Blueprint).blueprintSchemaVersion).toBe("4.2b.1");
    expect(run()).toContain('Weapon: "Bow" (must use) -> Bows [ID Bow] [used]');
    expect(() => run("--tpo")).toThrow(/Unknown option: --tpo/);
  }, 120_000);
});
