// Tests of the phase 2A tags, keywords, links and report (task T3). They read the real snapshot set in data/.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { loadSnapshotSet, readSnapshotJson, readSnapshotSetFile } from "../set.js";
import { buildObjects, collectStatTexts, serializeObjects } from "./build.js";
import { MARK_ALIASES } from "./mark-aliases.js";
import { makeMarkResolver } from "./marks.js";
import { classifyKeyword, cleanFormatting, isUncertain, parseMarks, TAG_CLASS } from "./keywords.js";
import { findGems, formatReport, formatSkillQuery, NOISE_GAP_KINDS, realGaps, uncertainKeywordIds } from "./report.js";
import { objectSet, type ObjectSet } from "./schemas.js";

let loaded: ReturnType<typeof loadSnapshotSet>;
let objs: ObjectSet;
const IS = "Metadata/Items/Gems/SkillGemIceStrike";
const LA = "Metadata/Items/Gems/SkillGemLightningArrow";

beforeAll(() => {
  loaded = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
  objs = buildObjects(loaded);
}, 120_000);

describe("mark resolver (D-038)", () => {
  const nodes = [
    { id: "passive_a", nodeId: 1, name: "A" },
    { id: "dup", nodeId: 2, name: "D1" },
    { id: "dup", nodeId: 3, name: "D2" },
  ];
  const r = makeMarkResolver(["Hit", "Blind", "Wither", "Pair", "pair", "Rain", "Rains", "Cat"], nodes, [
    { mark: "Blinded", key: "Blind", evidence: "test", status: "unconfirmed datamine" },
    { mark: "Ghost", key: "NoSuchKey", evidence: "test", status: "unconfirmed datamine" },
  ]);
  it("applies the rules in order", () => {
    expect(r.resolve("Hit")).toEqual({ rule: "exact", key: "Hit" });
    expect(r.resolve("hit")).toEqual({ rule: "case-insensitive", key: "Hit" });
    expect(r.resolve("Hits")).toEqual({ rule: "plural-s", key: "Hit" });
    expect(r.resolve("WITHERs")).toEqual({ rule: "plural-s", key: "Wither" });
    expect(r.resolve("Blinded")).toEqual({ rule: "alias", key: "Blind" });
    expect(r.resolve("passive_a")).toEqual({ rule: "passive", nodeId: 1, name: "A" });
    expect(r.resolve("Rain")).toEqual({ rule: "exact", key: "Rain" });
  });
  it("does not apply a rule that fits 0 or more than 1 key", () => {
    // Two keys fit "PAIR" ignoring case. Rule 2 does not pick one.
    expect(r.resolve("PAIR")).toBeNull();
    // Two keys fit "PAIR" after the plural rule.
    expect(r.resolve("PAIRs")).toBeNull();
    // Two nodes have the ID "dup".
    expect(r.resolve("dup")).toBeNull();
    // An alias to a key that does not exist does not apply.
    expect(r.resolve("Ghost")).toBeNull();
    expect(r.resolve("Unknown")).toBeNull();
    expect(r.resolve("s")).toBeNull();
  });
  it("keeps the alias table with an evidence note for each entry", () => {
    expect(MARK_ALIASES.map((a) => [a.mark, a.key])).toEqual([["Blinded", "Blind"], ["EngulfInDarkness", "EngulfedInDarkness"]]);
    for (const a of MARK_ALIASES) {
      expect(a.evidence.length).toBeGreaterThan(20);
      expect(a.status).toBe("unconfirmed datamine");
    }
  });
});

describe("marks and formatting", () => {
  it("parses [Key] and [Key|Display]", () => {
    expect(parseMarks("a [Strike] b [Attack|Attack] c [Critical|Critical Hit]")).toEqual([
      { key: "Strike", display: null },
      { key: "Attack", display: "Attack" },
      { key: "Critical", display: "Critical Hit" },
    ]);
  });
  it("accepts a key with a hyphen and ignores bracket text that is not a key", () => {
    expect(parseMarks("[One-Handed] [1] [ ] [a b]")).toEqual([{ key: "One-Handed", display: null }]);
  });
  it("does not change the case of a key", () => {
    expect(parseMarks("[Elementaldamage]")[0]!.key).toBe("Elementaldamage");
  });
  it("removes formatting codes and keeps link marks", () => {
    const raw = "<<ExpedRuneAdaptive>><rgb(219,217,206)>{Adaptive Rune}\r\n<font:'fontin'>{<italic>{<rgb(110,87,66)>{Monsters gain:}}}\r\n<rgb(135,134,253)>{[Adaptation]}";
    expect(cleanFormatting(raw)).toBe("Adaptive Rune\nMonsters gain:\n[Adaptation]");
  });
  it("turns both line break styles into \\n and leaves plain text alone", () => {
    expect(cleanFormatting("a\r\n\r\nb\nc")).toBe("a\n\nb\nc");
  });
  it("leaves no formatting code in any cleaned keyword definition", () => {
    for (const k of objs.keywords) {
      expect(k.definition).not.toMatch(/<<|<rgb\(|<italic>|<font:/);
      expect(k.definition).not.toContain("\r");
    }
  });
  it("keeps the raw definition as in the source", () => {
    const raw = readSnapshotJson(loaded, "repoe-poe2", "data/keywords.json") as Record<string, { definition: string }>;
    for (const k of objs.keywords) expect(k.rawDefinition).toBe(raw[k.id]!.definition);
    expect(objs.keywords.some((k) => k.rawDefinition.includes("<<"))).toBe(true);
  });
});

describe("tags", () => {
  const gemTagKeys = (): string[] => Object.keys(readSnapshotJson(loaded, "repoe-poe2", "data/gem_tags.json") as object);
  it("makes one tag object per gem_tags key", () => {
    expect(objs.tags).toHaveLength(72);
    expect(objs.tags.map((t) => t.id).sort()).toEqual(gemTagKeys().sort());
  });
  it("has unique tag ids", () => {
    expect(new Set(objs.tags.map((t) => t.id)).size).toBe(objs.tags.length);
  });
  it("has a class-map entry for every gem_tags key and for every tag in use", () => {
    for (const k of gemTagKeys()) expect(Object.keys(TAG_CLASS)).toContain(k);
    for (const g of [...objs.skills, ...objs.supports]) for (const t of g.tags) expect(Object.keys(TAG_CLASS)).toContain(t);
    expect(objs.gaps.filter((g) => g.kind === "tag-without-class")).toEqual([]);
    for (const t of objs.tags) expect(t.class).not.toBeNull();
  });
  it("has no class-map key that is not in gem_tags.json", () => {
    const keys = new Set(gemTagKeys());
    for (const k of Object.keys(TAG_CLASS)) expect(keys.has(k)).toBe(true);
  });
  it("shows a gap when the class map has no entry", () => {
    const { fire: _fire, ...smaller } = TAG_CLASS;
    const o = buildObjects(loaded, { tagClassMap: smaller });
    expect(o.tags.find((t) => t.id === "fire")!.class).toBeNull();
    expect(o.gaps.some((g) => g.kind === "tag-without-class" && g.id === "fire")).toBe(true);
    expect(o.summary.gapCounts["tag-without-class"]).toBe(1);
  });
  it("sets the classes by the hand-written map", () => {
    const cls = (id: string) => objs.tags.find((t) => t.id === id)!.class;
    expect(cls("strength")).toBe("attribute");
    expect(cls("grants_active_skill")).toBe("internal");
    expect(cls("low_max_level")).toBe("internal");
    expect(cls("awakened")).toBe("internal");
    expect(cls("support")).toBe("kind-marker");
    expect(cls("meta")).toBe("kind-marker");
    expect(cls("lightning")).toBe("mechanic");
    expect(objs.summary.tagClasses).toEqual([
      { value: "attribute", count: 3 },
      { value: "internal", count: 3 },
      { value: "kind-marker", count: 4 },
      { value: "mechanic", count: 62 },
    ]);
  });
  it("resolves the display text and the keyword id of a mark", () => {
    const t = (id: string) => objs.tags.find((x) => x.id === id)!;
    expect(t("area")).toMatchObject({ display: "AoE", keywordId: "AoESkill" });
    expect(t("chaining")).toMatchObject({ display: "Chaining", keywordId: "Chain" });
    expect(t("lightning")).toMatchObject({ display: "Lightning", keywordId: "Lightning" });
    expect(t("wolf")).toMatchObject({ display: "Werewolf", keywordId: "Werewolf" });
  });
  it("keeps plain text and null display values", () => {
    const t = (id: string) => objs.tags.find((x) => x.id === id)!;
    expect(t("cast")).toMatchObject({ display: "Cast", keywordId: null });
    expect(t("vaal")).toMatchObject({ display: "Vaal", keywordId: null });
    expect(t("strength")).toMatchObject({ display: null, keywordId: null });
  });
  it("points every tag keyword id at a keyword object", () => {
    const ids = new Set(objs.keywords.map((k) => k.id));
    for (const t of objs.tags) if (t.keywordId !== null) expect(ids.has(t.keywordId)).toBe(true);
    expect(objs.gaps.some((g) => g.kind === "unresolved-link-mark" && objs.summary.unresolvedMarks.some((u) => u.place === "tag-display" && u.key === g.id))).toBe(false);
  });
  it("does not count a tag with no gem as use of its keyword", () => {
    const crossbow = objs.tags.find((t) => t.id === "crossbow")!;
    expect(crossbow.gemCount).toBe(0);
    expect(crossbow.keywordId).toBe("Crossbow");
    // Gem text names Crossbow, but no tag gives it to a gem. The tag has no gem.
    for (const g of [...objs.skills, ...objs.supports]) {
      const k = g.keywords.find((x) => x.id === "Crossbow");
      if (k !== undefined) expect(k.found).not.toContain("tag");
    }
    expect(objs.keywords.find((k) => k.id === "Crossbow")).toBeDefined();
  });
  it("counts the gems of each tag", () => {
    const all = [...objs.skills, ...objs.supports];
    for (const t of objs.tags) expect(t.gemCount).toBe(all.filter((g) => g.tags.includes(t.id)).length);
    expect(objs.tags.find((t) => t.id === "support")!.gemCount).toBe(objs.supports.length);
  });
});

describe("keywords", () => {
  it("makes one object per key and has unique ids", () => {
    expect(objs.keywords).toHaveLength(1171);
    expect(objs.summary.sourceCounts.keywords).toBe(1171);
    expect(new Set(objs.keywords.map((k) => k.id)).size).toBe(1171);
  });
  it("keeps every keyword and counts every class", () => {
    const n = (c: string) => objs.keywords.filter((k) => k.class === c).length;
    expect(n("mechanic") + n("non-mechanic") + n("empty")).toBe(1171);
    expect(objs.summary.keywordClasses).toEqual([
      { value: "empty", count: n("empty") },
      { value: "mechanic", count: n("mechanic") },
      { value: "non-mechanic", count: n("non-mechanic") },
    ]);
    expect(n("empty")).toBe(251);
    expect(objs.keywords.filter((k) => k.class === "empty").every((k) => k.term === "" && k.definition === "")).toBe(true);
    expect(objs.gaps.filter((g) => g.kind === "keyword-empty")).toHaveLength(251);
  });
  it("uses an exact, case-sensitive id", () => {
    expect(objs.keywords.find((k) => k.id === "Strike")!.term).toBe("Strike");
    expect(objs.keywords.find((k) => k.id === "strike")).toBeUndefined();
    expect(objs.keywords.find((k) => k.id === "Critical")!.term).toBe("Critical Hits");
  });
  it("sorts the links and keeps them unique, and every target is a keyword or a gap", () => {
    const ids = new Set(objs.keywords.map((k) => k.id));
    for (const k of objs.keywords) {
      expect(k.links).toEqual([...new Set(k.links)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
      expect(k.links).not.toContain(k.id);
      for (const l of k.links) expect(ids.has(l)).toBe(true);
    }
    const crit = objs.keywords.find((k) => k.id === "Critical")!;
    expect(crit.links).toEqual(expect.arrayContaining(["CriticalDamageBonus", "Attack", "Spell"]));
    // Each mark in a cleaned definition gave a link (exact or by rule), a passive link, or is in the unresolved list.
    const unresolved = new Set(objs.summary.unresolvedMarks.filter((u) => u.place === "keyword-definition").map((u) => u.key));
    const byRule = new Map(objs.summary.resolvedMarks.filter((x) => x.place === "keyword-definition").map((x) => [x.mark, x]));
    for (const k of objs.keywords) {
      for (const m of parseMarks(k.definition)) {
        const rr = byRule.get(m.key);
        if (ids.has(m.key)) expect(m.key === k.id || k.links.includes(m.key)).toBe(true);
        else if (rr !== undefined && rr.rule === "passive") expect(k.passiveLinks.some((p) => p.mark === m.key)).toBe(true);
        else if (rr !== undefined) expect(rr.key === k.id || k.links.includes(rr.key)).toBe(true);
        else expect(unresolved.has(m.key)).toBe(true);
      }
    }
  });
  it("classifies by documented rules", () => {
    expect(classifyKeyword("X", "", "")).toEqual({ class: "empty", rule: "empty-term-and-definition" });
    expect(classifyKeyword("Dex", "Dex", "").class).toBe("non-mechanic");
    expect(classifyKeyword("EdictDeclaration", "[DNT-UNUSED] Edict Declaration", "text").class).toBe("non-mechanic");
    expect(classifyKeyword("MonsterRarity", "Monster Rarity", "text").rule).toBe("pattern:monster-modifier");
    expect(classifyKeyword("AbandonedCityMap", "Abandoned City", "text").rule).toBe("pattern:map-or-atlas");
    expect(classifyKeyword("OrbOfAlteration", "Orb of Alteration", "text").rule).toBe("pattern:currency-or-craft-item");
    expect(classifyKeyword("Orb", "Orb Skills", "text").class).toBe("mechanic");
    expect(classifyKeyword("Fragment", "Fragment", "text").class).toBe("mechanic");
    expect(classifyKeyword("KeystoneChaosIncarnate", "Chaos Incarnate", "text").class).toBe("mechanic");
    expect(classifyKeyword("ColdRune", "Cold Rune", "text").class).toBe("non-mechanic");
    expect(classifyKeyword("Ignite", "Ignite", "text")).toEqual({ class: "mechanic", rule: "default-mechanic" });
  });
  it("marks a weak class as uncertain, and shows it in the gaps", () => {
    expect(isUncertain({ class: "mechanic", rule: "default-mechanic" }, false, false)).toBe(true);
    expect(isUncertain({ class: "mechanic", rule: "default-mechanic" }, true, false)).toBe(false);
    expect(isUncertain({ class: "mechanic", rule: "default-mechanic" }, false, true)).toBe(false);
    expect(isUncertain({ class: "non-mechanic", rule: "pattern:map-or-atlas" }, true, false)).toBe(true);
    expect(isUncertain({ class: "non-mechanic", rule: "term-only" }, true, false)).toBe(false);
    const gaps = objs.gaps.filter((g) => g.kind === "keyword-class-uncertain");
    expect(gaps.length).toBe(objs.summary.gapCounts["keyword-class-uncertain"]);
    expect(gaps.length).toBeGreaterThan(0);
    expect(uncertainKeywordIds(objs)).toHaveLength(gaps.length);
  });
  it("makes no keyword object disappear when it is unused", () => {
    expect(objs.keywords.some((k) => k.id === "Test")).toBe(true);
  });
});

describe("skill and support keywords", () => {
  const skill = (id: string) => objs.skills.find((s) => s.id === id)!;
  const kwIds = (id: string) => skill(id).keywords.map((k) => k.id);
  it("links Ice Strike to Strike, Attack, Critical, Conversion, Physical and Cold", () => {
    expect(kwIds(IS)).toEqual(expect.arrayContaining(["Strike", "Attack", "Critical", "Conversion", "Physical", "Cold"]));
    expect(skill(IS).keywords.find((k) => k.id === "Critical")!.found).toEqual(["quality-text"]);
    const strike = skill(IS).keywords.find((k) => k.id === "Strike")!;
    expect(strike.found).toContain("description");
    expect(skill(IS).keywords.find((k) => k.id === "Cold")!.found).toContain("stat-text");
  });
  it("gives tag keywords with the place tag, and quality text with the place quality-text", () => {
    const f = (k: string) => skill(LA).keywords.find((x) => x.id === k)?.found;
    for (const k of ["Projectile", "Attack", "AoESkill", "Repeat"]) expect(f(k)).toContain("tag");
    for (const k of ["Shock", "Lucky"]) expect(f(k)).toEqual(["quality-text"]);
    expect(f("Lightning")).toEqual(["description", "quality-text", "stat-text", "tag"]);
    // Every tag with a keyword id gives that keyword to each gem that carries the tag.
    const tagKw = new Map(objs.tags.filter((t) => t.keywordId !== null).map((t) => [t.id, t.keywordId!]));
    for (const g of [...objs.skills, ...objs.supports]) {
      for (const t of g.tags) {
        const kid = tagKw.get(t);
        if (kid !== undefined) expect(g.keywords.find((x) => x.id === kid)?.found).toContain("tag");
      }
    }
    // No keyword has the place tag unless a tag of the gem gives it.
    for (const g of [...objs.skills, ...objs.supports]) {
      for (const k of g.keywords) if (k.found.includes("tag")) expect(g.tags.some((t) => tagKw.get(t) === k.id)).toBe(true);
    }
  });
  it("links Lightning Arrow to Chain and Lightning", () => {
    expect(kwIds(LA)).toEqual(expect.arrayContaining(["Chain", "Lightning"]));
    expect(skill(LA).keywords.find((k) => k.id === "Chain")!.found).toContain("description");
  });
  it("sorts the keywords, with no duplicate, and every id is a keyword object", () => {
    const ids = new Set(objs.keywords.map((k) => k.id));
    for (const g of [...objs.skills, ...objs.supports]) {
      const list = g.keywords.map((k) => k.id);
      expect(list).toEqual([...new Set(list)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
      for (const k of g.keywords) {
        expect(ids.has(k.id)).toBe(true);
        expect(k.found.length).toBeGreaterThan(0);
        expect([...k.found]).toEqual([...new Set(k.found)].sort());
      }
    }
  });
  it("reads support text for supports", () => {
    const s = objs.supports.find((x) => x.id === "Metadata/Items/Gem/SupportGemAbidingHex")!;
    expect(s.keywords.find((k) => k.id === "Curse")!.found).toContain("support-text");
  });
  it("reports the gems with no keyword, and counts them", () => {
    expect(objs.skills.filter((s) => s.keywords.length === 0)).toHaveLength(objs.summary.skillsWithoutKeywords);
    expect(objs.supports.filter((s) => s.keywords.length === 0)).toHaveLength(objs.summary.supportsWithoutKeywords);
    expect(objs.gaps.filter((g) => g.kind === "gem-without-keywords")).toHaveLength(objs.summary.skillsWithoutKeywords + objs.summary.supportsWithoutKeywords);
  });
  it("reads the stat text of a skill from stat_sets", () => {
    const skills = readSnapshotJson(loaded, "repoe-poe2", "data/skills.json") as Record<string, Record<string, unknown>>;
    const texts = collectStatTexts(skills["IceStrikePlayer"]!).quality;
    expect(texts.some((t) => t.includes("[Critical|Critical Hit]"))).toBe(true);
    expect(collectStatTexts({})).toEqual({ stat: [], quality: [] });
  });
});

describe("unresolved marks and the gap report", () => {
  it("lists every unresolved mark in the summary and in the gaps", () => {
    const keys = new Set(objs.keywords.map((k) => k.id));
    const u = objs.summary.unresolvedMarks;
    expect(u.length).toBeGreaterThan(0);
    for (const x of u) {
      expect(keys.has(x.key)).toBe(false);
      expect(x.count).toBeGreaterThan(0);
    }
    expect(objs.gaps.filter((g) => g.kind === "unresolved-link-mark")).toHaveLength(u.length);
    const sorted = [...u].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.place < b.place ? -1 : 1));
    expect(u).toEqual(sorted);
  });
  it("resolves marks by rule and does not count them as gaps", () => {
    const r = objs.summary.resolvedMarks;
    const row = (mark: string) => r.filter((x) => x.mark === mark);
    expect(row("Elementaldamage")).toEqual([{ rule: "case-insensitive", mark: "Elementaldamage", place: "support-text", key: "ElementalDamage", count: 3 }]);
    expect(row("Debuffs")[0]).toMatchObject({ rule: "plural-s", key: "Debuff" });
    expect(row("Triggers")[0]).toMatchObject({ rule: "plural-s", key: "Trigger" });
    expect(row("Hits")[0]).toMatchObject({ rule: "plural-s", key: "Hit", place: "keyword-definition" });
    expect(row("Blinded")[0]).toMatchObject({ rule: "alias", key: "Blind" });
    expect(row("EngulfInDarkness")[0]).toMatchObject({ rule: "alias", key: "EngulfedInDarkness" });
    expect(row("passive_keystone_mind_over_matter")[0]).toMatchObject({ rule: "passive", key: "node 45918 Mind Over Matter" });
    expect(r.reduce((a, b) => a + b.count, 0)).toBe(9);
    expect(objs.summary.resolvedByRule).toEqual([
      { value: "case-insensitive", count: 3 },
      { value: "plural-s", count: 3 },
      { value: "alias", count: 2 },
      { value: "passive", count: 1 },
    ]);
    // None of them is an unresolved link mark or a gap.
    for (const x of r) {
      expect(objs.summary.unresolvedMarks.some((u) => u.key === x.mark)).toBe(false);
      expect(objs.gaps.some((g) => g.kind === "unresolved-link-mark" && g.id === x.mark)).toBe(false);
    }
    // Every mark that is still unresolved is a DNT link mark.
    for (const u of objs.summary.unresolvedMarks) expect(u.key.startsWith("DNT")).toBe(true);
  });
  it("makes no false match: every rule 2 to 4 result is a keyword, and the mark is a close variant", () => {
    const ids = new Set(objs.keywords.map((k) => k.id));
    for (const x of objs.summary.resolvedMarks) {
      if (x.rule === "passive") continue;
      expect(ids.has(x.key)).toBe(true);
      if (x.rule === "case-insensitive") expect(x.mark.toLowerCase()).toBe(x.key.toLowerCase());
      if (x.rule === "plural-s") expect(x.mark.toLowerCase()).toBe(x.key.toLowerCase() + "s");
      if (x.rule === "alias") expect(MARK_ALIASES.some((a) => a.mark === x.mark && a.key === x.key)).toBe(true);
    }
  });
  it("has no keyword ID that collides by case or by a trailing s", () => {
    const lower = objs.keywords.map((k) => k.id.toLowerCase());
    expect(new Set(lower).size).toBe(lower.length);
    const set = new Set(lower);
    expect(lower.filter((k) => k.endsWith("s") && set.has(k.slice(0, -1)))).toEqual([]);
  });
  it("gives the passive link of a keyword, not a keyword link", () => {
    const k = objs.keywords.find((x) => x.id === "Honour")!;
    expect(k.passiveLinks).toEqual([{ nodeId: 45918, name: "Mind Over Matter", mark: "passive_keystone_mind_over_matter" }]);
    expect(k.links).not.toContain("passive_keystone_mind_over_matter");
    expect(objs.keywords.filter((x) => x.passiveLinks.length > 0)).toHaveLength(1);
  });
  it("counts the DNT marks with code, and names the real-gap count first", () => {
    const um = objs.summary.unresolvedMarks;
    const dnt = um.filter((u) => u.key.startsWith("DNT")).reduce((a, b) => a + b.count, 0);
    const all = um.reduce((a, b) => a + b.count, 0);
    expect(dnt).toBe(22);
    expect(all).toBe(22);
    const text = formatReport(objs);
    expect(text).toContain("DNT marks (developer notes, key starts with DNT): 22. Other marks: 0.");
    const real = realGaps(objs);
    expect(real.length).toBe(objs.gaps.length - 251 - 284 - 708);
    expect(real.some((g) => NOISE_GAP_KINDS.includes(g.kind))).toBe(false);
    expect(text.indexOf("Real gaps: " + real.length)).toBeGreaterThan(-1);
    expect(text.indexOf("Real gaps:")).toBeLessThan(text.indexOf("Counts per type"));
  });
  it("keeps the T2 gaps in the report", () => {
    const text = formatReport(objs);
    expect(text).toContain("Dangling recommended supports: 31 (to excluded Coming Soon gems 25, to other gem types 6, other 0)");
    expect(text).toContain("Duplicate display names: 25");
    expect(text).toContain("Tags with no class-map entry: 0");
    expect(text).toContain("Keywords per class");
    expect(text).toContain("20 most common");
  });
  it("is valid against the schema and has a gap count for every gap", () => {
    expect(objectSet.safeParse(objs).success).toBe(true);
    const total = Object.values(objs.summary.gapCounts).reduce((a, b) => a + b, 0);
    expect(total).toBe(objs.gaps.length);
    expect(Object.keys(objs.summary.gapCounts)).toEqual(expect.arrayContaining(["tag-without-class", "unresolved-link-mark", "keyword-empty", "keyword-class-uncertain", "gem-without-keywords", "recommended-support-is-dnt", "class-without-ascendancy", "weapon-type-name-missing"]));
  });
  it("gives every tag and keyword a source", () => {
    for (const o of [...objs.tags, ...objs.keywords]) {
      expect(o.sources).toHaveLength(1);
      expect(o.sources[0]!.commit).toMatch(/^[0-9a-f]{40}$/);
    }
  });
});

describe("skill view", () => {
  it("finds a skill by display name and by id", () => {
    expect(findGems(objs, "ice strike").map((g) => g.id)).toContain(IS);
    expect(findGems(objs, IS)).toHaveLength(1);
    expect(findGems(objs, "no such skill")).toEqual([]);
  });
  it("prints tags with class and display, and keywords with a short definition", () => {
    const t = formatSkillQuery(objs, "Ice Strike");
    expect(t).toContain("Ice Strike  [active]");
    expect(t).toMatch(/cold {2}class mechanic {2}display "Cold"/);
    expect(t).toMatch(/Strike {2}"Strike" {2}class mechanic {2}found in description, stat-text, tag/);
    expect(t).toMatch(/Critical {2}"Critical Hits" {2}class mechanic {2}found in quality-text/);
    expect(t).toContain("A Strike is a [Melee] attack");
    for (const line of t.split("\n")) if (line.startsWith("      ")) expect(line.trim().length).toBeLessThanOrEqual(203);
    expect(formatSkillQuery(objs, "zzz")).toContain("No skill or support matches");
  });
});

describe("determinism (tags and keywords)", () => {
  it("gives identical text on two builds", () => {
    expect(serializeObjects(buildObjects(loaded))).toBe(serializeObjects(objs));
  });
  it("gives an identical report and skill view on two builds", () => {
    const again = buildObjects(loaded);
    expect(formatReport(again)).toBe(formatReport(objs));
    expect(formatSkillQuery(again, "Lightning Arrow")).toBe(formatSkillQuery(objs, "Lightning Arrow"));
  });
  it("gives the same CLI output in two separate processes", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const run = (): string => createHash("md5").update(execFileSync(process.execPath, ["--import", "tsx", join(here, "objects-cli.ts"), "--allow-unverified", "--json"], { cwd: join(here, "..", ".."), maxBuffer: 256 * 1024 * 1024 })).digest("hex");
    const a = run();
    expect(run()).toBe(a);
    expect(createHash("md5").update(serializeObjects(objs)).digest("hex")).toBe(a);
  }, 240_000);
  it("has no timestamp", () => {
    expect(serializeObjects(objs)).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:/);
  });
});
