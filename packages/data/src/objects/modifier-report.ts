// Human-readable output of the phase 2C modifier set: the gap report and the word lookup.
// Both are pure functions of the modifier set. They print the same text for the same set.

import type { LookupResult } from "./modifier-lookup.js";
import type { ModifierObject, ModifierSet } from "./modifier-schemas.js";

const SHOWN = 15;

/** The caveat for the word "unscoped". The mapper report and the lookup text show it. */
export const UNSCOPED_CAVEAT = "Unscoped means no extra words in the text, not that the stat applies to all skills.";

/** The text of a core alias with its evidence. The lookup text and the mapper report show it. */
export function aliasText(a: { from: string; to: string; evidenceLevel: string; verifiedInGame: boolean; decision: string }): string {
  return `Alias: "${a.from}" is read as "${a.to}" (evidence ${a.evidenceLevel}, ${a.decision}, ${a.verifiedInGame ? "verified" : "not verified"} in game).`;
}

function pairs(list: { value: string; count: number }[]): string {
  return list.map((x) => `${x.value} ${x.count}`).join(", ");
}

function pct(n: number, d: number): string {
  return d === 0 ? "n/a" : `${((100 * n) / d).toFixed(1)}%`;
}

export function formatModifierReport(set: ModifierSet): string {
  const L: string[] = [];
  const s = set.summary;
  const c = s.counts;
  const t = s.statIds;
  L.push(`Modifier report. schemaVersion ${set.schemaVersion}, name rule ${set.nameRule}, patch ${set.patch}${set.hasUnverifiedPatch ? " (UNVERIFIED)" : ""}`);
  for (const x of set.sources) L.push(`  ${x.sourceId} ${x.commit}`);

  L.push("", "Objects");
  L.push(`  modifier objects ${c.modifiers} (defence "taken" objects ${c.modifiersTaken}, objects with scoped stats only ${c.modifiersOnlyScoped})`);
  L.push(`  stat entries ${c.statEntries}. By kind: ${pairs(c.statEntriesByKind)}. By scope: ${pairs(c.statEntriesByScope)}.`);
  L.push(`  By kind and direction (the template wording gives the direction): ${pairs(c.statEntriesByDirection)}.`);
  L.push(`  ${UNSCOPED_CAVEAT}`);
  L.push("  Evidence: the template text is main-source. The grouping under the name core is inferred.");
  L.push(`  By text source: ${pairs(c.statEntriesByTextSource)}`);

  L.push("", "Stat IDs (distinct)");
  L.push(`  mods.json ${t.mods}. skills.json ${t.skills}. PoB index: main file ${t.pobIndexMain}, all files ${t.pobIndexAllFiles}. Union of the three sources ${t.union}.`);
  L.push(`  mods.json IDs with a PoB template: ${t.modsWithPobTemplate} of ${t.mods} (${pct(t.modsWithPobTemplate, t.mods)}). In the main file only: ${t.modsWithPobMainTemplate} (${pct(t.modsWithPobMainTemplate, t.mods)}).`);
  L.push(`  skills.json IDs with a PoB template: ${t.skillsWithPobTemplate} of ${t.skills} (${pct(t.skillsWithPobTemplate, t.skills)}). In the main file only: ${t.skillsWithPobMainTemplate} (${pct(t.skillsWithPobMainTemplate, t.skills)}).`);
  L.push(`  skills.json IDs with no PoB template but a skill stat_text: ${t.skillsWithSkillTextOnly}.`);
  L.push(`  Union: with a PoB template ${t.unionWithPobTemplate}, with a skill stat_text only ${t.unionWithSkillTextOnly}, with no template (name unknown) ${t.unionWithNoTemplate}.`);
  L.push(`  No template, by source: mods only ${t.noTemplateModsOnly}, skills only ${t.noTemplateSkillsOnly}, both ${t.noTemplateBoth}. The rest (${t.unionWithNoTemplate - t.noTemplateModsOnly - t.noTemplateSkillsOnly - t.noTemplateBoth}) are only in a PoB index entry with no text.`);
  L.push(`  No template, but a single-stat mod record has a text (fallback not used): ${t.noTemplateModTextAvailable}.`);
  L.push(`  skills.json static stat entries with no ID text: ${t.skillStatEntriesWithoutId}.`);

  L.push("", "Mod stat IDs by mod domain (a stat ID counts in each domain that lists it)");
  for (const d of s.modDomains) L.push(`  ${d.domain}: ${d.statIds} IDs, with template ${d.withTemplate}, without ${d.withoutTemplate} (${pct(d.withTemplate, d.statIds)} covered)`);

  const ft = s.pobFileTotals;
  L.push("", `PoB StatDescriptions files: ${ft.files} (main ${ft.main}, other ${ft.other}, skill-specific ${ft.skillSpecific})`);
  L.push(`  The other files do not repeat the main file. ${ft.idsInOtherFilesNotInMain} stat IDs are in another file and not in the main file.`);
  L.push("  Other files (not skill-specific): file, parent, index IDs, also in main, not in main, same text as main, different text:");
  for (const f of s.pobFiles.filter((x) => x.tier === "other")) {
    L.push(`    ${f.file.replace("pob-data/poe2/StatDescriptions/", "")} | ${f.parent ?? "(none)"} | ${f.indexIds} | ${f.idsAlsoInMain} | ${f.idsNotInMain} | ${f.sameTemplateAsMain} | ${f.differentTemplateFromMain}`);
  }
  const spec = s.pobFiles.filter((x) => x.tier === "skill-specific");
  L.push(`  Skill-specific files: ${spec.length}. Index IDs ${spec.reduce((a, f) => a + f.indexIds, 0)}, also in main ${spec.reduce((a, f) => a + f.idsAlsoInMain, 0)}, not in main ${spec.reduce((a, f) => a + f.idsNotInMain, 0)}.`);
  L.push(`  Stat IDs with different name cores in two or more files: ${s.coreConflicts}. The first file in the order main, other, skill-specific wins.`);
  L.push(`  Stat IDs with different template texts in two or more files: ${s.textRead.idsWithDifferentTextsInFiles}. The first file in the order main, other, skill-specific wins. The other texts stay hidden.`);
  L.push(`  Text-read rule (the index entry has no text, so the first entry of the same file with a text gives the template): ${s.textRead.idsFixedByFirstEntryWithText} stat IDs. Before the rule: no template ${s.textRead.fixedPreviouslyNoTemplate}, skill stat_text only ${s.textRead.fixedPreviouslySkillTextOnly}. Cut to a stat entry: ${s.textRead.fixedReduced}.`);
  L.push(`  Stat IDs listed by more than one entry of one file: ${s.idsInSeveralEntries.length}. First ${Math.min(SHOWN, s.idsInSeveralEntries.length)}:`);
  for (const x of s.idsInSeveralEntries.slice(0, SHOWN)) L.push(`    ${x.statId} (${x.file.replace("pob-data/poe2/StatDescriptions/", "")}) entries ${x.entries.join(", ")}`);

  L.push("", "Name rule");
  L.push(`  templates chosen ${s.reduction.templates}, cut to a name core ${s.reduction.reduced} (${pct(s.reduction.reduced, s.reduction.templates)}).`);
  L.push(`  By rule: ${pairs(s.reduction.byRule)}. Not cut (${c.unreduced}): ${pairs(s.reduction.failures)}.`);
  const sample = set.unreduced.filter((u) => u.failure === "other-form").slice(0, SHOWN);
  L.push(`  Templates with the words "chance to" that the rule does not cut, by failure: ${pairs(s.reduction.chanceToNotReduced)}. "other-form" templates with "chance" and no "chance to" after the slot: ${s.reduction.otherFormOtherChance}.`);
  L.push(`  First ${sample.length} "other-form" templates (a slot with no increased, more, to, additional or chance to word):`);
  for (const u of sample) L.push(`    ${u.statId} | ${u.template}`);

  const a = s.ambiguity;
  L.push("", "Ambiguity");
  L.push(`  Cores with a local and a global stat: ${a.coresWithLocalAndGlobal}. Of these, the text differs: ${a.coresWithLocalAndGlobalDifferentText.length} (${a.coresWithLocalAndGlobalDifferentText.join(", ")}).`);
  L.push(`  Cores with two or more global stat IDs of one kind: ${a.coresWithSeveralUnscopedIdsOfOneKind}. Cores with more than one kind (INC, MORE, FLAT, CHANCE): ${a.coresWithSeveralKinds}. The kinds stay separate entries.`);
  L.push(`  Cores with an INC stat and a CHANCE stat (two kinds in one object, never one entry): ${a.coresWithIncAndChance.length}. First ${Math.min(SHOWN, a.coresWithIncAndChance.length)}: ${a.coresWithIncAndChance.slice(0, SHOWN).join(", ")}`);
  L.push(`  Defence "taken" objects: ${a.takenCores}. With an offence twin of the same words (kept as two objects): ${a.takenCoresWithOffenceTwin.length}. First ${Math.min(SHOWN, a.takenCoresWithOffenceTwin.length)}: ${a.takenCoresWithOffenceTwin.slice(0, SHOWN).join(", ")}`);

  L.push("", "Aliases (the name rule turns one core into another; each entry comes from an owner decision)");
  for (const x of s.aliases) {
    L.push(`  "${x.from}" -> "${x.to}". ${aliasText(x)} Stat entries changed: ${x.statEntries}.`);
    L.push(`    Stat IDs: ${x.statIds.join(", ")}`);
  }

  const tg = s.triggers;
  L.push("", "Triggers (the event in the text: on Hit, when Hit, on Kill ...)");
  L.push(`  Stat entries by trigger: ${pairs(tg.byTrigger)}.`);
  L.push(`  Trigger "unspecified" (the text has no trigger clause after the name core; never turned into on-hit by a guess), by kind: ${pairs(tg.unspecifiedByKind)}.`);
  L.push(`  CHANCE entries with no qualifier: trigger on-hit ${tg.chanceUnscopedOnHit}, unspecified ${tg.chanceUnscopedUnspecified}.`);
  L.push(`  Entries that the plain "on Hit" form leaves unscoped, by kind: ${pairs(tg.plainOnHitByKind)}.`);
  L.push(`  Cores with a CHANCE stat of trigger on-hit and another CHANCE stat of trigger unspecified (ambiguous, never merged). Any scope: ${tg.coresWithOnHitAndUnspecified.length}. Both unscoped: ${tg.coresWithOnHitAndUnspecifiedUnscoped.length}.`);
  L.push(`  Any scope: ${tg.coresWithOnHitAndUnspecified.join(", ")}`);
  L.push(`  Both unscoped: ${tg.coresWithOnHitAndUnspecifiedUnscoped.join(", ")}`);

  const k = s.skillStatMapCheck;
  L.push("", `Cross-check with ${k.file} (a check only, it never changes an object)`);
  L.push(`  SkillStatMap stat IDs ${k.statIds}. With an entry of ours ${k.statIdsWithOurEntry}. Without ${k.statIdsWithoutOurEntry}. IDs with several mods ${k.idsWithSeveralMods}.`);
  L.push(`  Comparable (type INC, MORE or BASE) ${k.comparable}; not comparable (other type) ${k.notComparable}.`);
  L.push(`  Name: agree ${k.nameAgree}, disagree ${k.nameDisagree}. Kind: agree ${k.kindAgree}, disagree ${k.kindDisagree}.`);
  L.push(`  First ${Math.min(SHOWN, k.disagreements.length)} disagreements (statId | our core | our kind | PoB name, type, flags):`);
  for (const d of k.disagreements.slice(0, SHOWN)) L.push(`    ${d.statId} | ${d.core} | ${d.kind} | ${d.ssmName} ${d.ssmType} ${d.ssmFlags}${d.kindAgree ? "" : " (kind differs)"}`);

  const tr = s.skillTreeCheck;
  L.push("", `Skill tree text (${tr.file})`);
  if (!tr.measured) L.push("  Not measured (the source is not in the set).");
  else L.push(`  Lines ${tr.lines}. Lines that match a PoB template of any file (numbers as slots): ${tr.matched} (${pct(tr.matched, tr.lines)}).`);

  L.push("", "Strict JSON check");
  for (const j of s.strictJson) L.push(`  ${j.sourceId} ${j.file}: parses ${j.parses}, entries ${j.entries}, entries with English text ${j.entriesWithEnglish}`);

  L.push("", `Stat IDs with no template (name unknown, never zero): ${set.noTemplate.length}. First ${SHOWN} of each group:`);
  const groups: [string, (n: ModifierSet["noTemplate"][number]) => boolean][] = [
    ["mods only", (n) => n.inMods && !n.inSkills],
    ["skills only", (n) => !n.inMods && n.inSkills],
    ["mods and skills", (n) => n.inMods && n.inSkills],
    ["PoB index only (entry has no text)", (n) => !n.inMods && !n.inSkills],
  ];
  for (const [name, f] of groups) {
    const list = set.noTemplate.filter(f);
    L.push(`  ${name}: ${list.length}. ${list.slice(0, SHOWN).map((n) => n.statId).join(", ")}`);
  }
  return L.join("\n") + "\n";
}

function describeObject(m: ModifierObject): string[] {
  const out = [`${m.id} "${m.name}"${m.taken ? " (defence)" : ""}: ${m.stats.length} stats`];
  for (const st of m.stats.filter((x) => x.scope !== "scoped")) {
    out.push(`    ${st.statId} ${st.kind} ${st.direction} ${st.scope} trigger ${st.trigger}${st.conditions.length > 0 ? ` (${st.conditions.join(", ")})` : ""} | ${st.template} | ${st.textSource}`);
  }
  const scoped = m.stats.filter((x) => x.scope === "scoped");
  if (scoped.length > 0) out.push(`    scoped stats: ${scoped.length} (first ${Math.min(5, scoped.length)}: ${scoped.slice(0, 5).map((x) => x.statId).join(", ")})`);
  return out;
}

export function formatLookup(r: LookupResult): string {
  const L: string[] = [];
  if (r.status === "resolved") {
    L.push(`resolved "${r.word}"`);
    if (r.alias !== null) L.push(`  ${aliasText(r.alias)}`);
    L.push(...describeObject(r.modifier).map((x) => "  " + x));
    L.push(`  ${UNSCOPED_CAVEAT}`);
    L.push(`  Evidence: the template text is ${r.modifier.evidenceLevel}. The grouping is ${r.modifier.groupingEvidence}.`);
  } else {
    L.push(`unresolved "${r.word}": ${r.reason}. ${r.detail}${r.modifierId === null ? "" : ` Object: ${r.modifierId}`}${r.alias === null ? "" : ` ${aliasText(r.alias)}`}`);
  }
  return L.join("\n") + "\n";
}
