// Tests of the quality field (phase 2B, task 3). They read the real snapshot set in data/.
import { beforeAll, describe, expect, it } from "vitest";
import { loadSnapshotSet, readSnapshotSetFile } from "../set.js";
import { buildObjects, collectStatTexts, serializeObjects } from "./build.js";
import { parseDefaultMaxQuality, qualityState, readRepoeQuality } from "./quality.js";
import { formatReport, formatSkillQuery } from "./report.js";
import { objectSet, OBJECTS_SCHEMA_VERSION, type ObjectSet } from "./schemas.js";

let loaded: ReturnType<typeof loadSnapshotSet>;
let objs: ObjectSet;

beforeAll(() => {
  loaded = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
  objs = buildObjects(loaded);
}, 120_000);

describe("quality: schema", () => {
  it("bumps the schema version for the new field", () => {
    expect(OBJECTS_SCHEMA_VERSION).toBe("2a.5");
    expect(objs.schemaVersion).toBe("2a.5");
    expect(objectSet.safeParse(objs).success).toBe(true);
  });
  it("gives every skill and support a quality field with the fixed status values", () => {
    for (const g of [...objs.skills, ...objs.supports]) {
      expect(g.quality.unitStatus).toBe("owner-verified in game for Arc only; other skills unverified");
      expect(g.quality.altMeaning).toBe("owner-confirmed for Arc; poe2db labels it Advanced Thaumaturgy for the skills it lists; unverified in game for other skills");
      expect(g.quality).not.toHaveProperty("selectable");
      expect(g.quality.sources.length).toBeGreaterThan(0);
      for (const s of g.quality.sources) expect(s.commit).toMatch(/^[0-9a-f]{40}$/);
    }
  });
  it("rejects a quality field with a wrong status value", () => {
    const bad = structuredClone(objs);
    (bad.skills[0]!.quality as { unitStatus: string }).unitStatus = "verified";
    expect(objectSet.safeParse(bad).success).toBe(false);
  });
});

describe("quality: test cases", () => {
  it("reads Arc: the key is ArcPlayer and quality_stats has number_of_chains = 100", () => {
    const arc = objs.skills.find((s) => s.displayName === "Arc")!;
    expect(arc.id).toBe("Metadata/Items/Gems/SkillGemArc");
    expect(arc.grantsSkills).toEqual(["ArcPlayer"]);
    expect(arc.quality.state).toBe("known");
    const set = arc.quality.statSets.find((x) => x.skillId === "ArcPlayer")!;
    expect(set.base![0]!.stats).toEqual({ number_of_chains: 100 });
    expect(set.base![0]!.text).toBe("Chains +{number_of_chains} times");
    expect(set.alternate!.length).toBeGreaterThan(0);
    const pob = arc.quality.pobQualityStats!.find((p) => p.skillId === "ArcPlayer")!;
    expect(pob.file).toBe("pob-data/poe2/Skills/act_int.json");
    expect(pob.qualityStats).toEqual([{ statId: "number_of_chains", value: 0.1, indexes: [0] }]);
    expect(objs.gaps.some((g) => g.kind === "quality-source-disagreement" && g.id === arc.id)).toBe(false);
  });
  it("reads Lightning Arrow", () => {
    const la = objs.skills.find((s) => s.displayName === "Lightning Arrow")!;
    expect(la.quality.state).toBe("known");
    expect(la.quality.statSets.length).toBeGreaterThan(0);
    expect(la.quality.statSets[0]!.base![0]!.stats).toEqual({ "active_skill_shock_chance_+%_final": 2000 });
  });
  it("shows Arc, Lightning Arrow and a support in the --skill output", () => {
    expect(formatSkillQuery(objs, "Arc")).toContain("number_of_chains = 100");
    expect(formatSkillQuery(objs, "Lightning Arrow")).toContain("active_skill_shock_chance_+%_final = 2000");
    const sup = formatSkillQuery(objs, "Abiding Hex");
    expect(sup).toContain("quality: unknown");
    expect(sup).not.toMatch(/quality: (0|none)/);
  });
});

describe("quality: join of a gem that grants several skills (Glacial Bolt)", () => {
  it("holds the stat sets of both granted skills; the real base entry is on GlacialBoltAmmoPlayer and the dummy is not 'no quality'", () => {
    const gb = objs.skills.find((s) => s.displayName === "Glacial Bolt")!;
    expect(gb.grantsSkills).toEqual(["GlacialBoltAmmoPlayer", "GlacialBoltPlayer"]);
    expect(gb.quality.state).toBe("known");
    const ammo = gb.quality.statSets.filter((x) => x.skillId === "GlacialBoltAmmoPlayer");
    expect(ammo).toHaveLength(1);
    expect(ammo[0]!.base).toEqual([{ text: "+{base_number_of_crossbow_bolts} Bolts loaded per clip", stats: { base_number_of_crossbow_bolts: 100 } }]);
    const main = gb.quality.statSets.filter((x) => x.skillId === "GlacialBoltPlayer");
    expect(main.length).toBeGreaterThan(0);
    for (const s of main) expect(s.base!.every((e) => Object.keys(e.stats).join() === "dummy_stat_display_nothing")).toBe(true);
    // Every stat set keeps the skillId of the skill that holds it.
    expect(new Set(gb.quality.statSets.map((x) => x.skillId))).toEqual(new Set(["GlacialBoltAmmoPlayer", "GlacialBoltPlayer"]));
  });
  it("gives state known when one granted skill has a real entry and the other has only the dummy", () => {
    const dummy = readRepoeQuality("B", { stat_sets: [{ id: "b", static: { quality_stats: [{ stat: "", stats: { dummy_stat_display_nothing: 1 } }], alt_quality_stats: [] } }] })!;
    const real = readRepoeQuality("A", { stat_sets: [{ id: "a", static: { quality_stats: [{ stat: "t {n}", stats: { n: 100 } }], alt_quality_stats: [] } }] })!;
    expect(qualityState(2, 2, [real, dummy])).toBe("known");
  });
  it("has no skill gem whose quality entries are all dummy (a dummy-only list is not none-in-source)", () => {
    const dummyOnly = (e: { stats: Record<string, number> }): boolean => Object.keys(e.stats).every((k) => k === "dummy_stat_display_nothing");
    for (const g of objs.skills) {
      const all = g.quality.statSets.flatMap((s) => [...(s.base ?? []), ...(s.alternate ?? [])]);
      if (g.quality.state === "known") expect(all.every(dummyOnly)).toBe(false);
    }
  });
});

describe("quality: maximum quality", () => {
  it("reads the default 20% from the keyword texts and keeps the gem override unknown", () => {
    for (const g of [...objs.skills, ...objs.supports]) {
      expect(g.quality.maxQuality).toEqual({ state: "known", defaultPercent: 20, source: "keywords.json MaximumQuality", gemOverride: "unknown" });
    }
  });
  it("parses the exact texts and fails to unknown when the text changes", () => {
    const max = "The default maximum [Quality] 20%.";
    const q = "Quality grants small bonuses, up to a default maximum of 20%.\r\n\r\nMore.";
    expect(parseDefaultMaxQuality(max, q)).toBe(20);
    expect(parseDefaultMaxQuality("The default maximum [Quality] 25%.", q)).toBeNull(); // the two texts disagree
    expect(parseDefaultMaxQuality("The maximum [Quality] is 20%.", q)).toBeNull();
    expect(parseDefaultMaxQuality(max, "Quality grants bonuses.")).toBeNull();
    expect(parseDefaultMaxQuality("The default maximum [Quality] 0%.", "up to a default maximum of 0%")).toBeNull();
    expect(parseDefaultMaxQuality(undefined, q)).toBeNull();
    expect(parseDefaultMaxQuality(max, undefined)).toBeNull();
  });
});

describe("quality: skills that spirit gems grant with the flag is_support", () => {
  it("has a base quality entry on exactly these 10 is_support skills, each granted by a spirit skill gem", () => {
    const found = new Map<string, string>();
    for (const g of objs.skills) {
      for (const gs of g.grantedSkills) {
        if (!gs.isSupport) continue;
        const set = g.quality.statSets.find((x) => x.skillId === gs.id);
        if ((set?.base?.length ?? 0) > 0) found.set(gs.id, g.displayName);
      }
    }
    expect(Object.fromEntries([...found].sort())).toEqual({
      SupportBarrierInvocationPlayer: "Barrier Invocation",
      SupportBlasphemyPlayer: "Blasphemy",
      SupportCulturalBannerEzomytePlayer: "Ezomyte Standard",
      SupportElementalInvocationPlayer: "Elemental Invocation",
      SupportFerociousRoarPlayer: "Ferocious Roar",
      SupportHandOfChayulaPlayer: "Hand of Chayula",
      SupportMetaCastOnMinionDeathPlayer: "Cast on Minion Death",
      SupportMetaTotemSpellTotemPlayer: "Spell Totem",
      SupportReapersInvocationPlayer: "Reaper's Invocation",
      SupportWeaverTrapPlayer: "Weaver's Trap",
    });
  });
});

describe("quality: counts", () => {
  it("counts the states of skills and supports (pinned data)", () => {
    expect(objs.summary.qualityStates).toEqual({
      skills: { known: 550, noneInSource: 0, unknown: 95 },
      supports: { known: 0, noneInSource: 0, unknown: 710 },
    });
    const q = objs.summary.qualityStates;
    expect(q.skills.known + q.skills.noneInSource + q.skills.unknown).toBe(objs.skills.length);
    expect(q.supports.known + q.supports.noneInSource + q.supports.unknown).toBe(objs.supports.length);
    for (const [list, c] of [[objs.skills, q.skills], [objs.supports, q.supports]] as const) {
      expect(list.filter((g) => g.quality.state === "known")).toHaveLength(c.known);
      expect(list.filter((g) => g.quality.state === "unknown")).toHaveLength(c.unknown);
    }
  });
  it("makes one quality-missing gap (skills) or quality-missing-support gap for each unknown gem, and shows the counts in the report", () => {
    const unknown = objs.skills.filter((g) => g.quality.state === "unknown");
    const gaps = objs.gaps.filter((g) => g.kind === "quality-missing");
    expect(gaps.map((g) => g.id).sort()).toEqual(unknown.map((g) => g.id).sort());
    const unknownSupports = objs.supports.filter((g) => g.quality.state === "unknown");
    expect(objs.gaps.filter((g) => g.kind === "quality-missing-support").map((g) => g.id).sort()).toEqual(unknownSupports.map((g) => g.id).sort());
    expect(objs.summary.gapCounts["quality-missing"]).toBe(95);
    expect(objs.summary.gapCounts["quality-missing-support"]).toBe(710);
    expect(objs.summary.gapCounts["quality-source-disagreement"]).toBe(80);
    const text = formatReport(objs);
    expect(text).toContain("quality-missing (skills) 95, quality-missing-support 710");
    expect(text).toContain("quality-source-disagreement 80");
    expect(text).toContain("quality-source-disagreement: base lists 26, alternate lists 54");
  });
});

describe("quality: sources disagree on stat IDs only", () => {
  it("reports Frozen Locus (different stat IDs) and does not flag the scale", () => {
    const g = objs.gaps.filter((x) => x.kind === "quality-source-disagreement");
    const fl = g.find((x) => x.id.endsWith("SkillGemFrozenLocus"))!;
    expect(fl.reason).toContain("active_skill_cold_damage_+%_final");
    expect(fl.reason).toContain("active_skill_chill_effect_+%_final");
    for (const x of g) expect(x.reason).toMatch(/stat IDs|non-zero/);
  });
});

describe("quality: alternate lists of the two sources", () => {
  const alt = (): { id: string; reason: string }[] => objs.gaps.filter((x) => x.kind === "quality-source-disagreement" && x.reason.includes(": alternate quality stat IDs"));
  it("reports 54 alternate-list disagreements and 26 base-list disagreements", () => {
    expect(alt()).toHaveLength(54);
    expect(objs.gaps.filter((x) => x.kind === "quality-source-disagreement")).toHaveLength(80);
  });
  it("reports Whirling Slash with the two different stat IDs", () => {
    const w = alt().find((x) => x.id.endsWith("SkillGemWhirlingSlash"))!;
    expect(w.reason).toContain("windstorm_gain_all_damage_%_as_corresponding_element_if_empowered");
    expect(w.reason).toContain("active_skill_attack_speed_+%_final");
  });
  it("does not report Arc (the sources agree on the alternate stat ID)", () => {
    const arc = objs.skills.find((s) => s.displayName === "Arc")!;
    expect(alt().some((x) => x.id === arc.id)).toBe(false);
  });
  it("treats dummy_stat_display_nothing as an empty list", () => {
    for (const x of alt()) expect(x.reason).not.toContain("dummy_stat_display_nothing");
  });
});

describe("quality: unknown is never zero", () => {
  it("turns a missing key into null, not an empty list", () => {
    expect(readRepoeQuality("X", {})).toBeNull();
    const r = readRepoeQuality("X", { stat_sets: [{ id: "a", static: {} }] })!;
    expect(r[0]!.base).toBeNull();
    expect(r[0]!.alternate).toBeNull();
    const e = readRepoeQuality("X", { stat_sets: [{ id: "a", static: { quality_stats: [], alt_quality_stats: [] } }] })!;
    expect(e[0]!.base).toEqual([]);
  });
  it("gives state unknown for a missing key and none-in-source only for empty lists", () => {
    const missing = readRepoeQuality("X", { stat_sets: [{ id: "a", static: {} }] })!;
    expect(qualityState(1, 1, [missing])).toBe("unknown");
    const half = readRepoeQuality("X", { stat_sets: [{ id: "a", static: { quality_stats: [] } }] })!;
    expect(qualityState(1, 1, [half])).toBe("unknown");
    const empty = readRepoeQuality("X", { stat_sets: [{ id: "a", static: { quality_stats: [], alt_quality_stats: [] } }] })!;
    expect(qualityState(1, 1, [empty])).toBe("none-in-source");
    expect(qualityState(1, 2, [empty])).toBe("unknown");
    expect(qualityState(0, 1, [null])).toBe("unknown");
    expect(qualityState(0, 0, [])).toBe("unknown");
    const known = readRepoeQuality("X", { stat_sets: [{ id: "a", static: { quality_stats: [{ stat: "t {n}", stats: { n: 5 } }] } }] })!;
    expect(qualityState(1, 1, [known])).toBe("known");
  });
  it("never writes an empty quality for an unknown gem", () => {
    for (const g of [...objs.skills, ...objs.supports]) {
      if (g.quality.state === "unknown") {
        const complete = g.quality.statSets.length > 0 && g.quality.statSets.every((s) => s.base !== null && s.alternate !== null);
        expect(complete && g.grantedSkills.every((s) => s.found)).toBe(false);
      }
      if (g.quality.state === "none-in-source") {
        for (const s of g.quality.statSets) {
          expect(s.base).toEqual([]);
          expect(s.alternate).toEqual([]);
        }
      }
    }
  });
  it("has no 'quality: 0' in the --skill output of any gem", () => {
    for (const g of [...objs.skills, ...objs.supports].slice(0, 200)) expect(formatSkillQuery(objs, g.id)).not.toMatch(/quality: 0\b/);
  });
});

describe("quality: keyword link marks stay the same", () => {
  it("collects the quality text as before", () => {
    const t = collectStatTexts({
      stat_sets: [{ static: { quality_stats: [{ stat: "a [Chain]", stats: { n: 1 } }], alt_quality_stats: [{ stat: "b [Hit|Hits]", stats: { m: 1 } }] } }],
    });
    expect(t.quality).toEqual(["a [Chain]", "b [Hit|Hits]"]);
    const arc = objs.skills.find((s) => s.displayName === "Arc")!;
    expect(arc.keywords.find((k) => k.id === "Chain")!.found).toContain("quality-text");
    expect(arc.keywords.find((k) => k.id === "Projectile")!.found).toContain("quality-text");
  });
});

describe("quality: determinism", () => {
  it("gives identical bytes on two builds", () => {
    expect(serializeObjects(buildObjects(loaded))).toBe(serializeObjects(objs));
  });
});

describe("quality: supports", () => {
  it("has no quality entry in either source for any support gem", () => {
    expect(objs.supports).toHaveLength(710);
    for (const g of objs.supports) {
      for (const s of g.quality.statSets) {
        expect(s.base?.length ?? 0).toBe(0);
        expect(s.alternate?.length ?? 0).toBe(0);
      }
      for (const p of g.quality.pobQualityStats ?? []) {
        expect(p.qualityStats?.length ?? 0).toBe(0);
        expect(p.altQualityStats?.length ?? 0).toBe(0);
      }
    }
    expect(objs.supports.filter((g) => g.quality.pobQualityStats !== null)).toHaveLength(563);
    expect(objs.supports.filter((g) => g.quality.pobQualityStats?.some((p) => p.qualityStats?.length === 0))).toHaveLength(45);
  });
});
