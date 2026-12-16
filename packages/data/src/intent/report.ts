// Text report of a mapped Build Intent. The text is a pure function of the mapped intent.

import { UNSCOPED_CAVEAT, aliasText } from "../objects/modifier-report.js";
import type { MappedIntent, ReportEntry } from "./map.js";
import type { IntentError } from "./schema.js";

export function formatIntentErrors(errors: readonly IntentError[]): string {
  const lines = [`The Build Intent is not valid. ${errors.length} error(s).`];
  for (const e of errors) lines.push(`  ${e.path}: ${e.code}: ${e.message}`);
  return lines.join("\n") + "\n";
}

/** The modifier part of a report line: name and what the word covers. */
const modifierText = (e: ReportEntry): string => {
  if (e.modifier === undefined) return "";
  const kinds = e.modifier.unscopedKinds.map((k) => `${k.kind} ${k.direction} ${k.count}`).join(", ");
  return ` Modifier "${e.modifierName}". Unscoped stats ${e.modifier.unscopedStats} (${kinds}). Scoped stats ${e.modifier.scopedStats}.${e.modifier.alias !== undefined ? ` ${aliasText(e.modifier.alias)}` : ""}`;
};

const line = (e: ReportEntry): string => {
  const mode = e.mode === null ? e.section : e.mode;
  const head = `  ${e.path} [${mode}] "${e.requestedName}": ${e.status}`;
  if (e.status === "resolved") return `${head} -> ${e.resolvedType} ${e.resolvedId} (rule ${e.rule}${e.evidenceLevel !== null ? `, evidence ${e.evidenceLevel}` : ""})${e.blocking ? " (BLOCKING)" : ""}${modifierText(e)}${e.note !== undefined ? ` Note: ${e.note}` : ""}`;
  const cand = e.candidates.length > 0 ? ` Candidates: ${e.candidates.join(", ")}.` : "";
  return `${head}${e.blocking ? " (BLOCKING)" : ""}. ${e.reason ?? ""}${cand}`;
};

export function formatIntentReport(m: MappedIntent): string {
  const out: string[] = [];
  out.push(`Build Intent schema ${m.schemaVersion}. Snapshot ${m.snapshot.snapshotId}${m.snapshot.hasUnverifiedPatch ? " (UNVERIFIED PATCH)" : ""}.`);
  out.push(`Blocking report entries (unresolved, ambiguous, conflict or not in the game): ${m.summary.blocking}.`);
  out.push(`Hard requirements not checked yet: ${m.summary.hardNotCheckedYet}.`);
  out.push(`Hard weapon requirements not in the game: ${m.summary.hardNotInGame}.`);
  for (const n of m.notes) out.push(`Note: ${n}`);
  if (m.report.some((e) => e.modifier !== undefined)) out.push(`Note: ${UNSCOPED_CAVEAT}`);
  out.push(`Status counts: ${Object.entries(m.summary.byStatus).map(([k, v]) => `${k} ${v}`).join(", ")}.`);
  out.push(`Rules used: ${Object.keys(m.summary.byRule).length === 0 ? "none" : Object.entries(m.summary.byRule).map(([k, v]) => `${k} ${v}`).join(", ")}.`);
  out.push(`Unarmed state: mode ${m.hard.unarmed.mode}. ${m.hard.unarmed.definition === null ? "The keyword Unarmed is not in the data." : `Rule text: ${m.hard.unarmed.definition}`}`);
  out.push(`Main skill: source type ${m.hard.mainSkill.sourceType}, source check ${m.hard.mainSkill.sourceCheck}.`);
  const bad = m.report.filter((e) => e.status !== "resolved" || e.notInGame === true);
  out.push("", `Report entries that are not plainly resolved (unresolved, ambiguous, conflict, not checkable, or with a weapon in-game note) (${bad.length}):`);
  for (const e of bad) out.push(line(e));
  const byRule = m.report.filter((e) => e.status === "resolved" && e.rule !== "exact" && e.notInGame !== true);
  out.push("", `Names resolved by a rule other than exact (${byRule.length}):`);
  for (const e of byRule) out.push(line(e));
  const exact = m.report.filter((e) => e.status === "resolved" && e.rule === "exact" && e.notInGame !== true);
  out.push("", `Names resolved by exact name (${exact.length}):`);
  for (const e of exact) out.push(line(e));
  return out.join("\n") + "\n";
}
