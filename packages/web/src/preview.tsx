import { EVIDENCE_LABEL, type Ranking, type RankRow } from "../../data/src/rank/rank.js";
import { WEAPON_SOURCE_LABEL } from "../../data/src/rank/weapons.js";
import type { previewSkills } from "../../data/src/preview/browser.js";
import { Alert, AlertDescription, AlertTitle } from "./ui.js";

export type PreviewResult = Extract<ReturnType<typeof previewSkills>, { ok: true }>;

const disclosureCard = "rounded-lg border border-border bg-background/60 px-4 focus:outline-none";
const disclosureHeader = "cursor-pointer rounded-sm py-3 font-semibold text-foreground marker:text-secondary-foreground";

function evidenceLabel(evidence: RankRow["matches"][number]["evidence"]): string {
  return evidence === "tag" ? "matches a skill tag" : EVIDENCE_LABEL[evidence];
}

export function blockingMessages({ ranking }: PreviewResult): string[] {
  return [
    ...ranking.blocking,
    ...(ranking.lockedProblem === null ? [] : [ranking.lockedProblem]),
    ...ranking.locked?.warnings.filter((message) => message.startsWith("CONFLICT:")) ?? [],
  ];
}

function Candidate({ row, sourceLabel, hasUniqueVariant }: { row: RankRow; sourceLabel?: string; hasUniqueVariant: boolean }) {
  return (
    <li className="min-w-0">
      <details className={`group ${disclosureCard}`}>
        <summary className={disclosureHeader}>
          <span className="inline-flex w-[95%] flex-wrap items-center gap-2 align-top">
            <span className="font-semibold [overflow-wrap:anywhere]">{row.name}</span>
            {row.matches.length > 0 && <span className="group-open:hidden"><span className="sr-only">Matched preferences: </span><span className="inline-flex flex-wrap gap-2">{row.matches.map((match) => <span key={match.preference} className="rounded-full bg-muted px-2 py-0.5 text-xs font-normal text-muted-foreground">{match.preference}</span>)}</span></span>}
            {row.weapon === "unknown" && <span className="text-sm text-warning">Weapon compatibility unknown</span>}
            {row.score !== null && <span className="ml-auto rounded-md bg-secondary px-2 py-1 text-xs font-semibold tabular-nums text-secondary-foreground">Score {row.score}</span>}
          </span>
        </summary>
        <div className="space-y-2 px-5 py-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {hasUniqueVariant && <p>A unique-item source is recorded; its availability is unverified.</p>}
          {sourceLabel && <p><span className="rounded-full bg-accent px-2 py-0.5 text-accent-foreground">{sourceLabel}</span></p>}
          {row.matches.length === 0 && <p>No weighted preference matched.</p>}
          {row.matches.length > 0 && (
            <ul className="list-disc space-y-1 pl-4">
              {row.matches.map((match) => <li key={match.preference}><strong className="font-semibold text-foreground">{match.preference}</strong> {evidenceLabel(match.evidence)} <span className="tabular-nums text-secondary-foreground">(+{match.points})</span></li>)}
            </ul>
          )}
          {row.weaponSource !== null && <p>Weapon evidence {WEAPON_SOURCE_LABEL[row.weaponSource]}</p>}
          {row.needs.length > 0 && <div className="flex flex-wrap gap-2">{row.needs.map((need, index) => <span key={index} className="rounded-full bg-accent px-2 py-0.5 text-accent-foreground">{need}</span>)}</div>}
          {row.warnings.map((warning, index) => <p key={index} className="text-warning">{warning}</p>)}
        </div>
      </details>
    </li>
  );
}

function OffHandStatus({ weapon }: { weapon: Ranking["weapon"] }) {
  const { equipmentPair, offHand } = weapon;
  if (offHand?.requestedName == null || equipmentPair?.state === "conflict") return null;
  return (
    <p className={equipmentPair?.state === "warning" ? "text-warning" : "text-muted-foreground"}>
      Off-hand {equipmentPair?.state === "allowed" ? "applied." : equipmentPair?.state === "warning" ? "warning." : "not applied."}
      {" "}{equipmentPair?.message ?? offHand.reason}
      {equipmentPair?.source != null && <> Evidence {equipmentPair.source}.</>}
    </p>
  );
}

export function Preview({ result, requestedMainSkill, mainSkillMessage, variantNames, skillLabels }: { result: PreviewResult; requestedMainSkill: string; mainSkillMessage?: string; variantNames: ReadonlySet<string>; skillLabels: ReadonlyMap<string, string> }) {
  const { blueprint, ranking } = result;
  const issues = blockingMessages(result);
  const requested = requestedMainSkill.trim();
  return (
    <div className="space-y-5 [overflow-wrap:anywhere]">
      {requested !== "" && (
        <div className="rounded-md border border-border bg-muted px-4 py-3">
          <h3 className="text-xs text-muted-foreground">Required Main Skill Focus</h3>
          <p className="mt-1 font-semibold">{ranking.locked?.name ?? requested}</p>
          {ranking.locked && variantNames.has(ranking.locked.name) && <p className="text-xs text-muted-foreground">A unique-item source is recorded; its availability is unverified.</p>}
          {ranking.locked?.weapon === "unknown" && <p className="text-sm text-warning">Weapon compatibility unknown.</p>}
          {ranking.locked?.warnings.filter((warning) => !warning.startsWith("CONFLICT:")).map((warning, index) => (
            <p key={index} className="text-sm text-warning">{warning}</p>
          ))}
        </div>
      )}
      {issues.length > 0 && (
        <Alert variant="destructive">
          <AlertTitle>Blocking conflict</AlertTitle>
          <AlertDescription>
            {mainSkillMessage === undefined ? (
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {[...new Set(issues)].map((issue) => <li key={issue}>{issue}</li>)}
              </ul>
            ) : (
              <>
                <p>{mainSkillMessage}</p>
                <details className="mt-2">
                  <summary>Diagnostic details</summary>
                  <ul className="mt-2 list-disc space-y-1 pl-5">
                    {[...new Set(issues)].map((issue) => <li key={issue}>{issue}</li>)}
                  </ul>
                </details>
              </>
            )}
          </AlertDescription>
        </Alert>
      )}
      <div className="space-y-2 text-sm">
        {(result.mapped.hard.requiredSkills.length > 0 || result.mapped.inspiration.skills.length > 0) && <div className="space-y-2">
          <h3 className="font-semibold">Additional skills</h3>
          <p className="text-xs text-muted-foreground">Selected skills are omitted from Skills to consider. Compatibility checks for these choices are deferred.</p>
          <ul className="divide-y divide-border">{[...result.mapped.hard.requiredSkills.map((skill) => ({ skill, label: "Must use" })), ...result.mapped.inspiration.skills.map((skill) => ({ skill, label: "Interested in" }))].map(({ skill, label }, index) => <li key={index} className="py-3">
            <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{skill.resolvedId ? skillLabels.get(skill.resolvedId) ?? skill.resolvedName ?? skill.requestedName : skill.requestedName}</span><span className="rounded-full bg-accent px-2 py-0.5 text-xs text-accent-foreground">{label}</span></div>
            {skill.status !== "resolved" && <p className="mt-1 text-warning">{skill.reason ?? `Skill ${skill.status}.`}</p>}
          </li>)}</ul>
        </div>}
        <details className={disclosureCard}>
          <summary className={disclosureHeader}>Preview details</summary>
          <div className="space-y-1 px-5 pb-3 text-xs tabular-nums text-muted-foreground">
            <p>Play mode is recorded for later.</p>
            <p>{ranking.counts.ranked} ranked candidates. Showing {ranking.counts.shown}.</p>
            {ranking.weapon.applied && <p>Weapon compatibility: {ranking.weapon.usable} usable, {ranking.weapon.notUsable} not usable, {ranking.weapon.unknown} unknown.</p>}
          </div>
        </details>
        <OffHandStatus weapon={ranking.weapon} />
        {issues.length === 0 && ranking.preferences.length > 0 && (
          <div>
            <h3 className="font-semibold">Preferences for ranked candidates</h3>
            <p className="mb-2 text-xs text-muted-foreground">Preferences rank the suggestions below. They do not score your required Main Skill.</p>
            <ul aria-label="Preference results" className="space-y-1">
              {blueprint.preferences.items.map((entry, index) => {
                const ranked = ranking.preferences[index];
                const evidence = ranked?.evidence;
                return (
                  <li key={index}>
                    <strong>{entry.requestedName}</strong>{" "}
                    <span className="text-muted-foreground">
                      {entry.state === "used"
                        ? `applied to ranking${evidence == null ? "" : ` (${evidenceLabel(evidence)})`}.`
                        : `not applied. ${entry.reason ?? ranked?.reason ?? ""}`}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
      {issues.length === 0 && ranking.rows.length === 0 && <p className="text-sm text-muted-foreground">No candidates match the current choices.</p>}
      {issues.length === 0 && ranking.rows.length > 0 && (
        <div>
          <h3 className="font-semibold">Skills to consider</h3>
          <p className="mt-1 text-xs text-muted-foreground">Badges show matched preferences. Check any unknown requirements.</p>
          <ol className="mt-2 space-y-2">
            {ranking.rows.map((row) => <Candidate key={row.id} row={row} hasUniqueVariant={variantNames.has(row.name)} sourceLabel={ranking.rows.some((other) => other.name === row.name && other.id !== row.id) ? skillLabels.get(row.id) : undefined} />)}
          </ol>
        </div>
      )}
    </div>
  );
}
