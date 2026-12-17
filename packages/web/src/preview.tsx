import { EVIDENCE_LABEL, type Ranking, type RankRow } from "../../data/src/rank/rank.js";
import { WEAPON_SOURCE_LABEL } from "../../data/src/rank/weapons.js";
import type { previewSkills } from "../../data/src/preview/browser.js";
import { Alert, AlertDescription, AlertTitle } from "./ui.js";

export type PreviewResult = Extract<ReturnType<typeof previewSkills>, { ok: true }>;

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

function Candidate({ row, showId, hasUniqueVariant }: { row: RankRow; showId: boolean; hasUniqueVariant: boolean }) {
  return (
    <li className="min-w-0 rounded-lg border border-border bg-background/60 px-4">
      <details className="group">
        <summary className="cursor-pointer rounded-sm py-3 marker:text-primary">
          <span className="inline-flex w-[95%] flex-wrap items-center gap-2 align-top">
            <span className="font-semibold [overflow-wrap:anywhere]">{row.name}</span>
            {row.matches.length === 0 ? <span className="text-sm text-muted-foreground">No weighted preference matched.</span> : row.matches.map((match) => <span key={match.preference} className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{match.preference}</span>)}
            {row.weapon === "unknown" && <span className="text-sm text-warning">Weapon compatibility unknown</span>}
            {row.score !== null && <span className="ml-auto rounded-md border border-[#7f693c] bg-secondary px-2 py-1 text-xs font-semibold text-secondary-foreground">Score {row.score}</span>}
          </span>
        </summary>
        <div className="space-y-2 px-5 py-2 text-sm text-muted-foreground [overflow-wrap:anywhere]">
          {hasUniqueVariant && <p>A unique-item source is recorded; its availability is unverified.</p>}
          {showId && <p>Skill ID {row.id}</p>}
          {row.score !== null && <p>Preference score {row.score}</p>}
          {row.matches.length > 0 && (
            <ul className="list-disc space-y-1 pl-4">
              {row.matches.map((match) => <li key={match.preference}>{match.preference} {evidenceLabel(match.evidence)} <span className="text-[#dc682c]">(+{match.points})</span></li>)}
            </ul>
          )}
          {row.weaponSource !== null && <p>Weapon evidence {WEAPON_SOURCE_LABEL[row.weaponSource]}</p>}
          {row.needs.map((need, index) => <p key={index}>{need}</p>)}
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

export function Preview({ result, requestedMainSkill, mainSkillMessage, variantNames }: { result: PreviewResult; requestedMainSkill: string; mainSkillMessage?: string; variantNames: ReadonlySet<string> }) {
  const { blueprint, ranking } = result;
  const issues = blockingMessages(result);
  const requested = requestedMainSkill.trim();
  return (
    <div className="space-y-5 [overflow-wrap:anywhere]">
      {requested !== "" && (
        <div className="rounded-md border border-border bg-muted px-4 py-3">
          <h3 className="text-sm text-muted-foreground">Required Main Skill</h3>
          <p className="mt-1 font-semibold">{ranking.locked?.name ?? requested}</p>
          {ranking.locked && variantNames.has(ranking.locked.name) && <p className="text-sm text-muted-foreground">A unique-item source is recorded; its availability is unverified.</p>}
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
        <details className="text-muted-foreground"><summary>Preview details</summary>
          <p>Play mode is recorded for later.</p>
          <p>{ranking.counts.ranked} ranked candidates. Showing {ranking.counts.shown}.</p>
          {ranking.weapon.applied && <p>Weapon compatibility: {ranking.weapon.usable} usable, {ranking.weapon.notUsable} not usable, {ranking.weapon.unknown} unknown.</p>}
        </details>
        <OffHandStatus weapon={ranking.weapon} />
        {issues.length === 0 && ranking.preferences.length > 0 && (
          <div>
            <h3 className="font-semibold">Preferences for ranked candidates</h3>
            <p className="mb-2 text-muted-foreground">Preferences rank the suggestions below. They do not score your required Main Skill.</p>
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
          <p className="mt-1 text-sm text-muted-foreground">These suggestions reflect your choices. Check any unknown requirements.</p>
          <ol className="mt-2 space-y-2">
            {ranking.rows.map((row) => <Candidate key={row.id} row={row} hasUniqueVariant={variantNames.has(row.name)} showId={ranking.rows.some((other) => other.name === row.name && other.id !== row.id)} />)}
          </ol>
        </div>
      )}
    </div>
  );
}
