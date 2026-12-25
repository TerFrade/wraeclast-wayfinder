// Tests of the phase 2A object layer. They read the real snapshot set in data/ (all three sources have patchVerified false).
import { beforeAll, describe, expect, it } from "vitest";
import { loadSnapshotSet, readSnapshotJson, readSnapshotSetFile, SnapshotSetError } from "../set.js";
import { buildObjects, loadObjects, serializeObjects, WEAPON_TYPE_IDS } from "./build.js";
import { formatReport } from "./report.js";
import { WEAPON_FLAGS } from "./weapon-flags.js";
import { objectSet, OBJECTS_SCHEMA_VERSION, type ObjectSet } from "./schemas.js";

let loaded: ReturnType<typeof loadSnapshotSet>;
let objs: ObjectSet;

beforeAll(() => {
  loaded = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
  objs = buildObjects(loaded);
}, 120_000);

describe("objects: loading", () => {
  it("refuses unverified patches by default (D-035)", () => {
    expect(() => loadObjects()).toThrow(SnapshotSetError);
  }, 30_000);
  it("carries the schema version, the patch label and the source commits", () => {
    expect(objs.schemaVersion).toBe(OBJECTS_SCHEMA_VERSION);
    expect(objs.patch).toBe("1.0.1");
    expect(objs.hasUnverifiedPatch).toBe(true);
    expect(objs.sources.map((s) => s.sourceId)).toEqual(["ggg-skilltree", "pob-data-poe2", "repoe-poe2"]);
    for (const s of objs.sources) expect(s.commit).toMatch(/^[0-9a-f]{40}$/);
  });
});

describe("objects: schema and counts", () => {
  it("is valid against the schema", () => {
    expect(objectSet.safeParse(objs).success).toBe(true);
  });
  it("matches the source counts after the documented exclusions", () => {
    const c = objs.summary.counts;
    const s = objs.summary.sourceCounts;
    const excludedGems = objs.excluded.filter((e) => e.type === "skill" || e.type === "support").length;
    const excludedAsc = objs.excluded.filter((e) => e.type === "ascendancy").length;
    expect(c.classes).toBe(s.classes);
    expect(c.classes).toBe(12);
    expect(c.ascendancies + excludedAsc).toBe(s.ascendanciesRepoe);
    expect(c.ascendancies).toBe(27);
    expect(excludedAsc).toBe(10);
    expect(c.skills + c.supports + excludedGems).toBe(s.gems);
    expect(s.gems).toBe(1494);
    expect(s.gemsActive).toBe(697);
    expect(s.gemsSupport).toBe(741);
    expect(s.gemsSpirit).toBe(56);
    expect(c.skillsSpirit).toBe(49);
    expect(c.skillsActive).toBe(596);
    expect(c.supports).toBe(710);
    // 45 Coming Soon gems and 94 DNT gems (72 skills, 22 supports).
    expect(excludedGems).toBe(139);
    expect(objs.excluded.filter((e) => e.reason.startsWith("Coming Soon"))).toHaveLength(45);
    expect(c.weaponTypes).toBe(WEAPON_TYPE_IDS.length);
  });
  it("lists the 9 ReservationSkillGemUnknown gems (9 of the 45 Coming Soon gems) as excluded", () => {
    const r = objs.excluded.filter((e) => e.id.includes("ReservationSkillGemUnknown"));
    expect(r).toHaveLength(9);
    for (const e of r) expect(e.reason).toContain("Coming Soon");
    expect(objs.skills.some((x) => x.displayName === "Coming Soon")).toBe(false);
    expect(objs.supports.some((x) => x.displayName === "Coming Soon")).toBe(false);
  });
  it("flags the unique gems", () => {
    const flagged = [...objs.skills, ...objs.supports].filter((g) => g.isUnique).map((g) => g.id);
    expect(flagged.sort()).toEqual([...objs.summary.uniqueGemIds].sort());
    expect(flagged).toContain("Metadata/Items/Gems/UniqueSkillGemHeraldOfAsh");
    expect(objs.skills.find((g) => g.id === "Metadata/Items/Gems/SkillGemHeraldOfAsh")?.isUnique).toBe(false);
  });
  it("sorts every list by id", () => {
    for (const list of [objs.classes, objs.ascendancies, objs.weaponTypes, objs.skills, objs.supports]) {
      const ids = list.map((o) => o.id);
      expect(ids).toEqual([...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
    }
  });
  it("gives every object a source reference", () => {
    for (const list of [objs.classes, objs.ascendancies, objs.weaponTypes, objs.skills, objs.supports]) {
      for (const o of list) {
        expect(o.sources.length).toBeGreaterThan(0);
        for (const r of o.sources) expect(r.commit).toMatch(/^[0-9a-f]{40}$/);
      }
    }
  });
});

describe("objects: classes, ascendancies, weapon types", () => {
  it("drops the DNT entries and keeps 27 ascendancies", () => {
    expect(objs.ascendancies).toHaveLength(27);
    expect(objs.ascendancies.some((a) => a.name.startsWith("[DNT-UNUSED]"))).toBe(false);
    expect(objs.ascendancies.find((a) => a.id === "Marauder1")).toBeUndefined();
  });
  it("excludes the DNT gems (display name starts with [DNT) with a reason", () => {
    const dnt = objs.excluded.filter((e) => (e.type === "skill" || e.type === "support") && e.reason.includes("starts with [DNT"));
    expect(dnt).toHaveLength(94);
    expect(dnt.filter((e) => e.type === "skill")).toHaveLength(72);
    expect(dnt.filter((e) => e.type === "support")).toHaveLength(22);
    expect([...objs.skills, ...objs.supports].some((g) => g.displayName.startsWith("[DNT"))).toBe(false);
  });
  it("reports each kept skill that recommends a DNT gem", () => {
    const g = objs.gaps.filter((x) => x.kind === "recommended-support-is-dnt");
    expect(g.map((x) => x.id)).toEqual(["Metadata/Items/Gem/SkillGemMountedCharge", "Metadata/Items/Gems/SkillGemEternalScreams"]);
    for (const [index, id] of ["Metadata/Items/Gem/SupportGemSurpriseAttack", "Metadata/Items/Gems/SkillGemExecute"].entries()) {
      expect(g[index]!.reason).toContain(id);
      expect(objs.excluded.some((e) => e.id === id), id).toBe(true);
    }
  });
  it("reports the classes without an ascendancy, with no playable flag", () => {
    const g = objs.gaps.filter((x) => x.kind === "class-without-ascendancy");
    expect(g.map((x) => x.reason.match(/"(\w+)"/)![1]).sort()).toEqual(["Marauder", "Templar"]);
    for (const x of g) expect(x.reason).toContain("no release field for classes");
    expect(objs.classes.filter((c) => c.ascendancyIds.length === 0).map((c) => c.name).sort()).toEqual(["Marauder", "Templar"]);
    for (const c of objs.classes) expect(Object.keys(c)).not.toContain("playable");
  });
  it("gives the Unarmed weapon type the term of its category keyword", () => {
    const u = objs.weaponTypes.find((w) => w.id === "Unarmed")!;
    expect(u.rawName).toBe("");
    expect(u.category).toBe("[Unarmed]");
    expect(u.keywordId).toBe("Unarmed");
    expect(u.name).toBe(objs.keywords.find((k) => k.id === "Unarmed")!.term);
    expect(u.name).toBe("Unarmed");
    expect(objs.gaps.some((x) => x.kind === "weapon-type-name-missing")).toBe(false);
    expect(objs.weaponTypes.filter((w) => w.name === "" || w.name === null)).toEqual([]);
    expect(objs.weaponTypes.find((w) => w.id === "Bow")!.rawName).toBe("Bows");
  });
  it("links Witch3b (Abyssal Lich) to Witch3 and to the Witch class", () => {
    const lich = objs.ascendancies.find((a) => a.id === "Witch3b")!;
    expect(lich.name).toBe("Abyssal Lich");
    expect(lich.overridesAscendancyId).toBe("Witch3");
    expect(lich.classId).toBe("Metadata/Characters/Int/IntFour");
    expect(lich.className).toBe("Witch");
    expect(objs.ascendancies.find((a) => a.id === "Witch3")?.overridesAscendancyId).toBeNull();
    const witch = objs.classes.find((c) => c.name === "Witch")!;
    expect(witch.ascendancyIds).toContain("Witch3b");
    expect(witch.ascendancyIds).toContain("Witch3");
  });
  it("has no ascendancy or class disagreement between the two sources", () => {
    expect(objs.summary.gapCounts["ascendancy-source-disagreement"]).toBe(0);
    expect(objs.summary.gapCounts["class-source-disagreement"]).toBe(0);
  });
  it("makes the hand-picked weapon types and reports the missing ones", () => {
    const missing = objs.gaps.filter((g) => g.kind === "weapon-type-missing").map((g) => g.id);
    expect(objs.weaponTypes.map((w) => w.id).sort()).toEqual(WEAPON_TYPE_IDS.filter((i) => !missing.includes(i)).sort());
    expect(objs.weaponTypes.find((w) => w.id === "Warstaff")?.name).toBe("Quarterstaves");
    expect(objs.weaponTypes.find((w) => w.id === "Bow")?.name).toBe("Bows");
  });
  it("has 19 weapon types and no weapon-type gap", () => {
    expect(objs.weaponTypes).toHaveLength(19);
    expect(WEAPON_TYPE_IDS).toHaveLength(19);
    expect(objs.gaps.filter((g) => g.kind === "weapon-type-missing")).toEqual([]);
  });
  it("builds TrapTool from item_classes.json: name Traps, category [Trap], keyword Trap", () => {
    const t = objs.weaponTypes.find((w) => w.id === "TrapTool")!;
    expect(t.name).toBe("Traps");
    expect(t.rawName).toBe("Traps");
    expect(t.category).toBe("[Trap]");
    expect(t.categoryId).toBe("TrapTool");
    expect(t.keywordId).toBe("Trap");
    const kw = objs.keywords.find((k) => k.id === "Trap")!;
    expect(kw.definition).toContain("Traps cannot be used to [Attack] directly");
    expect(kw.definition).toContain("[Two-Handed] ranged weapons");
    expect(objs.keywords.find((k) => k.id === "MartialWeapon")!.definition).toContain("[Trap|Traps]");
  });
  it("has 22 TrapTool base items with a real drop level", () => {
    const bi = readSnapshotJson(loaded, "repoe-poe2", "data/base_items.json") as Record<string, { item_class: string; drop_level: number }>;
    const traps = Object.values(bi).filter((b) => b.item_class === "TrapTool");
    expect(traps).toHaveLength(22);
    expect(traps.every((b) => b.drop_level > 0)).toBe(true);
  });
});

describe("objects: weapon type in-game flag (D-043)", () => {
  it("gives every weapon type exactly one flag, and the flag table has no extra id", () => {
    expect(Object.keys(WEAPON_FLAGS).sort()).toEqual([...WEAPON_TYPE_IDS].sort());
    for (const w of objs.weaponTypes) {
      expect(["in-game", "not-in-game", "unknown"]).toContain(w.inGame.state);
      expect(w.inGame.evidence.length).toBeGreaterThan(0);
      expect(w.inGame.source.length).toBeGreaterThan(0);
    }
  });
  it("rejects a weapon type with no flag or a bad state", () => {
    const noFlag = structuredClone(objs) as unknown as { weaponTypes: Record<string, unknown>[] };
    delete noFlag.weaponTypes[0]!["inGame"];
    expect(objectSet.safeParse(noFlag).success).toBe(false);
    const bad = structuredClone(objs);
    (bad.weaponTypes[0]!.inGame as { state: string }).state = "maybe";
    expect(objectSet.safeParse(bad).success).toBe(false);
  });
  it("marks Axe (both), Claw and Flail not-in-game (owner-verified), Crossbow in-game (owner-verified), and keeps them in the objects", () => {
    for (const id of ["One Hand Axe", "Two Hand Axe", "Claw", "Flail"]) {
      const w = objs.weaponTypes.find((x) => x.id === id)!;
      expect(w.inGame.state).toBe("not-in-game");
      expect(w.inGame.evidence.split("\n")[0]).toBe("owner-verified in game (2026-12-16)");
      expect(w.inGame.evidence).toContain("local data marks every base item released");
    }
    const c = objs.weaponTypes.find((x) => x.id === "Crossbow")!;
    expect(c.inGame.state).toBe("in-game");
    expect(c.inGame.evidence.split("\n")[0]).toContain("owner-verified in game (2026-12-16)");
  });
  it("marks the other types in-game only with evidence, and Unarmed unknown", () => {
    const states = Object.fromEntries(objs.weaponTypes.map((w) => [w.id, w.inGame.state]));
    expect(states["Crossbow"]).toBe("in-game");
    expect(states["TrapTool"]).toBe("in-game");
    expect(states["Unarmed"]).toBe("unknown");
    expect(objs.weaponTypes.filter((w) => w.inGame.state === "not-in-game").map((w) => w.id).sort()).toEqual(["Claw", "Flail", "One Hand Axe", "Two Hand Axe"]);
    for (const w of objs.weaponTypes) if (w.inGame.state === "in-game") expect(w.inGame.evidence).toMatch(/community sources/);
  });
  it("shows the flags in the report", () => {
    const text = formatReport(objs);
    expect(text).toContain("Weapon types: in-game flag");
    expect(text).toContain("Claw (");
    expect(text).toContain("TrapTool (Traps): in-game");
  });
});

describe("objects: skills and supports", () => {
  it("builds Lightning Arrow", () => {
    const la = objs.skills.find((s) => s.id === "Metadata/Items/Gems/SkillGemLightningArrow")!;
    expect(la.displayName).toBe("Lightning Arrow");
    expect(la.kind).toBe("active");
    expect(la.craftingTypes).toEqual(["Bow"]);
    expect(la.tags).toEqual(expect.arrayContaining(["lightning", "projectile", "chaining"]));
    expect(la.grantsSkills).toEqual(["LightningArrowPlayer"]);
    expect(la.grantedSkills[0]!.found).toBe(true);
    expect(la.grantedSkills[0]!.activeSkillTypes).toEqual(expect.arrayContaining(["Attack", "Projectile", "Lightning"]));
    expect(la.grantedSkills[0]!.description).toContain("Fire a charged arrow");
    expect(la.recommendedSupports.length).toBeGreaterThan(0);
    expect(new Set(la.recommendedSupports).size).toBe(la.recommendedSupports.length);
    expect(la.isUnique).toBe(false);
  });
  it("builds Ice Strike", () => {
    const is = objs.skills.find((s) => s.id === "Metadata/Items/Gems/SkillGemIceStrike")!;
    expect(is.displayName).toBe("Ice Strike");
    expect(is.grantsSkills).toEqual(["IceStrikePlayer"]);
    expect(is.grantedSkills[0]!.description?.startsWith("Perform a fast icy")).toBe(true);
    expect(is.craftingTypes).toEqual(["Quarterstaff"]);
  });
  it("keeps the exact gem key as the id, mixed folders and case", () => {
    expect(objs.skills.some((s) => s.id.startsWith("Metadata/Items/Gem/"))).toBe(true);
    expect(objs.skills.some((s) => s.id.startsWith("Metadata/Items/Gems/"))).toBe(true);
    expect(objs.skills.some((s) => s.id === "Metadata/items/Gems/SkillGemStaffUnleash")).toBe(true);
  });
  it("keeps several grants in order and marks none as main", () => {
    const multi = objs.skills.find((s) => s.grantsSkills.length > 1)!;
    expect(multi.grantedSkills.map((g) => g.id)).toEqual(multi.grantsSkills);
    expect(Object.keys(multi)).not.toContain("mainSkill");
  });
  it("builds supports with text and lineage flag", () => {
    const s = objs.supports.find((x) => x.id === "Metadata/Items/Gem/SupportGemAbidingHex")!;
    expect(s.displayName).toBe("Abiding Hex");
    expect(s.supportText).toContain("Supports [Curse] Skills");
    expect(s.isLineage).toBe(false);
  });
  it("reports every dangling link as a gap, and none is hidden", () => {
    const skillIds = new Set([...objs.skills, ...objs.supports].map((g) => g.id));
    const supportIds = new Set(objs.supports.map((g) => g.id));
    let dangling = 0;
    for (const s of objs.skills) for (const r of s.recommendedSupports) if (!supportIds.has(r)) dangling++;
    // A link to a DNT gem has its own gap kind.
    expect(dangling).toBe(objs.summary.gapCounts["dangling-recommended-support"]! + objs.summary.gapCounts["recommended-support-is-dnt"]!);
    expect(dangling).toBeGreaterThan(0); // 31 in the pinned data
    let dg = 0;
    for (const g of [...objs.skills, ...objs.supports]) for (const x of g.grantedSkills) if (!x.found) dg++;
    expect(dg).toBe(objs.summary.gapCounts["dangling-grants-skill"]);
    expect(skillIds.size).toBe(objs.skills.length + objs.supports.length);
  });
  it("reports duplicate display names", () => {
    const dup = objs.gaps.filter((g) => g.kind === "duplicate-display-name");
    expect(dup.length).toBe(objs.summary.gapCounts["duplicate-display-name"]);
    expect(dup.some((g) => g.id === "Withering Presence")).toBe(true);
  });
  it("has typed gap entries and summary counts for every gap kind", () => {
    const total = Object.values(objs.summary.gapCounts).reduce((a, b) => a + b, 0);
    expect(total).toBe(objs.gaps.length);
  });
  it("exposes raw skill types and crafting types", () => {
    const t = objs.summary.rawFacts.activeSkillTypes.map((x) => x.value);
    expect(t).toEqual(expect.arrayContaining(["Attack", "Projectile", "Lightning"]));
    expect(objs.summary.rawFacts.craftingTypes.map((x) => x.value)).toContain("Bow");
  });
});

describe("objects: determinism", () => {
  it("gives identical serialised output on two runs", () => {
    const a = serializeObjects(objs);
    const b = serializeObjects(buildObjects(loaded));
    expect(b).toBe(a);
  });
  it("has no timestamp in the output", () => {
    expect(serializeObjects(objs)).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:/);
  });
});
