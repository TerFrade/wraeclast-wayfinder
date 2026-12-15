// Human-readable output of the phase 2A object set: the gap report and the one-skill view.
// Both are pure functions of the object set. They print the same text for the same set.

import type { GapEntry, KeywordObject, ObjectSet, QualityObject, QualityStat, SkillObject, SupportObject } from "./schemas.js";

/** Gap kinds that are lists of weak or empty data, not problems to fix. */
export const NOISE_GAP_KINDS: readonly string[] = ["keyword-empty", "keyword-class-uncertain", "quality-missing-support"];

/** The gaps that are not noise: every gap except the kinds in NOISE_GAP_KINDS. */
export function realGaps(set: ObjectSet): GapEntry[] {
  return set.gaps.filter((g) => !NOISE_GAP_KINDS.includes(g.kind));
}

const UNCERTAIN_SHOWN = 30;
const UNRESOLVED_SHOWN = 20;
const IDS_SHOWN = 10;

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function countsLine(list: { value: string; count: number }[]): string {
  return list.map((x) => `${x.value} ${x.count}`).join(", ");
}


/** The uncertain keyword gaps, in report order: "non-mechanic but used" first, then the rest, each by id. */
export function uncertainKeywordIds(set: ObjectSet): string[] {
  const g = set.gaps.filter((x) => x.kind === "keyword-class-uncertain");
  const rank = (reason: string): number => (reason.startsWith("Class non-mechanic") ? 0 : 1);
  return g.sort((x, y) => rank(x.reason) - rank(y.reason) || cmp(x.id, y.id)).map((x) => x.id);
}

export function formatReport(set: ObjectSet): string {
  const L: string[] = [];
  const s = set.summary;
  const gapsOf = (kind: string) => set.gaps.filter((g) => g.kind === kind);

  L.push(`Objects report. schemaVersion ${set.schemaVersion}, patch ${set.patch}${set.hasUnverifiedPatch ? " (UNVERIFIED)" : ""}`);
  for (const x of set.sources) L.push(`  ${x.sourceId} ${x.commit}`);
  const real = realGaps(set);
  L.push("", `Real gaps: ${real.length} (all ${set.gaps.length} gaps, without keyword-empty, keyword-class-uncertain and quality-missing-support)`);

  L.push("", "Counts per type");
  const c = s.counts;
  L.push(`  classes ${c.classes}, ascendancies ${c.ascendancies}, weaponTypes ${c.weaponTypes}`);
  L.push(`  skills ${c.skills} (active ${c.skillsActive}, spirit ${c.skillsSpirit}), supports ${c.supports}`);
  L.push(`  tags ${c.tags}, keywords ${c.keywords}, excluded ${c.excluded}`);

  L.push("", "Tags per class", `  ${countsLine(s.tagClasses)}`);
  const noClass = gapsOf("tag-without-class");
  L.push(`  Tags with no class-map entry: ${noClass.length}${noClass.length > 0 ? " (" + noClass.map((g) => g.id).join(", ") + ")" : ""}`);

  L.push("", "Keywords per class", `  ${countsLine(s.keywordClasses)}`);
  const empty = gapsOf("keyword-empty");
  L.push(`  Empty keywords (term and definition empty): ${empty.length}. First ${Math.min(IDS_SHOWN, empty.length)}: ${empty.slice(0, IDS_SHOWN).map((g) => g.id).join(", ")}`);
  const unc = uncertainKeywordIds(set);
  L.push(`  Class uncertain: ${unc.length}. First ${Math.min(UNCERTAIN_SHOWN, unc.length)} (use --gaps for all):`);
  L.push(`    ${unc.slice(0, UNCERTAIN_SHOWN).join(", ")}`);

  const um = s.unresolvedMarks;
  const total = um.reduce((a, b) => a + b.count, 0);
  L.push("", `Unresolved link marks: ${total} marks, ${um.length} (key, place) pairs`);
  const byPlace = new Map<string, number>();
  for (const u of um) byPlace.set(u.place, (byPlace.get(u.place) ?? 0) + u.count);
  const dnt = um.filter((u) => u.key.startsWith("DNT")).reduce((a, b) => a + b.count, 0);
  L.push(`  DNT marks (developer notes, key starts with DNT): ${dnt}. Other marks: ${total - dnt}.`);
  L.push(`  By place: ${[...byPlace].sort((a, b) => cmp(a[0], b[0])).map(([p, n]) => `${p} ${n}`).join(", ")}`);
  L.push(`  ${UNRESOLVED_SHOWN} most common:`);
  for (const u of [...um].sort((a, b) => b.count - a.count || cmp(a.key, b.key) || cmp(a.place, b.place)).slice(0, UNRESOLVED_SHOWN)) {
    L.push(`    ${u.count}  ${u.key}  (${u.place})`);
  }

  const rr = s.resolvedMarks;
  L.push("", `Link marks resolved by rule (not gaps): ${rr.reduce((a, b) => a + b.count, 0)} marks. ${countsLine(s.resolvedByRule)}`);
  for (const e of rr) L.push(`    ${e.rule}: [${e.mark}] -> ${e.key}  (${e.place}, ${e.count})`);
  L.push(`  Still unresolved: ${total} marks.`);

  L.push("", "Gems without keywords", `  skills ${s.skillsWithoutKeywords} of ${c.skills}, supports ${s.supportsWithoutKeywords} of ${c.supports}`);

  const qs = s.qualityStates;
  L.push("", "Quality (2B)");
  L.push(`  skills: known ${qs.skills.known}, none-in-source ${qs.skills.noneInSource}, unknown ${qs.skills.unknown} (of ${c.skills})`);
  L.push(`  supports: known ${qs.supports.known}, none-in-source ${qs.supports.noneInSource}, unknown ${qs.supports.unknown} (of ${c.supports})`);
  L.push(`  Gaps: quality-missing (skills) ${gapsOf("quality-missing").length}, quality-missing-support ${gapsOf("quality-missing-support").length}, quality-source-disagreement ${gapsOf("quality-source-disagreement").length}`);

  const altDis = gapsOf("quality-source-disagreement").filter((g) => g.reason.includes(": alternate quality stat IDs")).length;
  L.push(`  quality-source-disagreement: base lists ${gapsOf("quality-source-disagreement").length - altDis}, alternate lists ${altDis}`);

  L.push("", "Weapon types: in-game flag (hand-written, D-043; a flag never removes a type)");
  for (const w of set.weaponTypes) L.push(`  ${w.id} (${w.name ?? "no name"}): ${w.inGame.state}. Evidence: ${w.inGame.evidence}. Source: ${w.inGame.source}.`);

  const rec = gapsOf("dangling-recommended-support");
  const toExcluded = rec.filter((g) => g.reason.includes("excluded")).length;
  const toGem = rec.filter((g) => !g.reason.includes("excluded") && g.reason.includes("gem_type")).length;
  L.push("", "Gaps from T2");
  L.push(`  Dangling recommended supports: ${rec.length} (to excluded Coming Soon gems ${toExcluded}, to other gem types ${toGem}, other ${rec.length - toExcluded - toGem})`);
  L.push(`  Duplicate display names: ${gapsOf("duplicate-display-name").length}`);
  L.push(`  Dangling grants_skills: ${gapsOf("dangling-grants-skill").length}, gems without skill entry: ${gapsOf("gem-without-skill-entry").length}`);
  L.push(`  Source disagreements: ascendancy ${gapsOf("ascendancy-source-disagreement").length}, class ${gapsOf("class-source-disagreement").length}, weapon type missing ${gapsOf("weapon-type-missing").length}`);
  L.push("", `Gap counts: ${JSON.stringify(s.gapCounts)}`);
  return L.join("\n") + "\n";
}

function oneLine(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : flat.slice(0, max) + "...";
}

/** Find skill and support objects by exact id, then by exact display name (case-insensitive), then by id ending. */
export function findGems(set: ObjectSet, query: string): (SkillObject | SupportObject)[] {
  const all: (SkillObject | SupportObject)[] = [...set.skills, ...set.supports];
  const q = query.toLowerCase();
  let hit = all.filter((g) => g.id === query);
  if (hit.length === 0) hit = all.filter((g) => g.displayName.toLowerCase() === q);
  if (hit.length === 0) hit = all.filter((g) => g.id.toLowerCase().endsWith("/" + q) || g.id.toLowerCase().endsWith(q.replace(/\s+/g, "")));
  return hit;
}

function qualityStatLine(q: QualityStat): string {
  return `"${q.text}"  ${Object.keys(q.stats).sort(cmp).map((k) => `${k} = ${q.stats[k]}`).join(", ")}`;
}

/** The quality lines of one gem. Raw numbers, as in the source. A missing key shows "unknown", never 0. */
export function formatQuality(q: QualityObject): string[] {
  const L: string[] = [];
  if (q.state === "unknown") L.push("  quality: unknown (a key is missing in the source; this is not zero)");
  else if (q.state === "none-in-source") L.push("  quality: none in source (the lists are empty in the source)");
  else L.push("  quality: known");
  L.push("    raw numbers as in the source; unit unverified; alt meaning: owner-confirmed for Arc; poe2db labels it Advanced Thaumaturgy; unverified in game for other skills");
  for (const ss of q.statSets) {
    L.push(`    stat set ${ss.statSetId} (skill ${ss.skillId})`);
    for (const [label, list] of [["base", ss.base], ["alternate", ss.alternate]] as const) {
      if (list === null) L.push(`      ${label}: unknown (key missing)`);
      else if (list.length === 0) L.push(`      ${label}: none in source`);
      else for (const x of list) L.push(`      ${label}: ${qualityStatLine(x)}`);
    }
  }
  if (q.pobQualityStats === null) L.push("    PoB: no entry");
  else {
    for (const p of q.pobQualityStats) {
      const fmt = (l: typeof p.qualityStats): string => (l === null ? "unknown (key missing)" : l.length === 0 ? "none in source" : l.map((x) => `${x.statId} = ${x.value}`).join(", "));
      L.push(`    PoB ${p.skillId} (${p.file}): qualityStats ${fmt(p.qualityStats)}; altQualityStats ${fmt(p.altQualityStats)}`);
    }
  }
  return L;
}

export function formatGem(set: ObjectSet, g: SkillObject | SupportObject): string {
  const kw = new Map<string, KeywordObject>(set.keywords.map((k) => [k.id, k]));
  const tags = new Map(set.tags.map((t) => [t.id, t]));
  const L: string[] = [];
  const kind = "kind" in g ? g.kind : "support";
  L.push(`${g.displayName}  [${kind}]`, `  id: ${g.id}`);
  L.push(`  tags (${g.tags.length}):`);
  for (const id of g.tags) {
    const t = tags.get(id);
    L.push(t === undefined ? `    ${id}  (class: none, no tag object)` : `    ${id}  class ${t.class ?? "none"}  display ${t.display === null ? "none" : `"${t.display}"`}${t.keywordId !== null ? `  keyword ${t.keywordId}` : ""}`);
  }
  L.push(...formatQuality(g.quality));
  L.push(`  keywords (${g.keywords.length}):`);
  for (const u of g.keywords) {
    const k = kw.get(u.id);
    if (k === undefined) {
      L.push(`    ${u.id}  (no keyword object)`);
      continue;
    }
    L.push(`    ${k.id}  "${k.term}"  class ${k.class}  found in ${u.found.join(", ")}`);
    L.push(`      ${oneLine(k.definition, 200)}`);
  }
  return L.join("\n") + "\n";
}

export function formatSkillQuery(set: ObjectSet, query: string): string {
  const hits = findGems(set, query);
  if (hits.length === 0) return `No skill or support matches "${query}".\n`;
  return (hits.length > 1 ? `${hits.length} objects match "${query}".\n\n` : "") + hits.map((g) => formatGem(set, g)).join("\n");
}

