import { useEffect, useRef, useState } from "react";
import { effectText, type Ranking, type RankRow } from "../../data/src/rank/rank.js";
import { WEAPON_SOURCE_LABEL } from "../../data/src/rank/weapons.js";
import type { SkillPreviewLabels } from "../../data/src/preview/browser.js";
import { isTextMatch, preferenceMatchLabels, TEXT_MATCH_NOTE } from "./additional-skills.js";
import {
  blockingMessages,
  otherWarnings,
  ruleProblemText,
  ruleWarningLabel,
  type PreviewResult,
} from "./feedback.js";
import {
  evidenceLabel,
  moreSuggestionsText,
  reviewedReason,
  ruleEffects,
  skillsWithMust,
  suggestionList,
  SUGGESTION_STEP,
  unmatchedText,
} from "./suggestions.js";
import { Alert, AlertDescription, AlertTitle, Button, Card, Disclosure } from "./ui.js";
import { ChevronDown, Check, Minus, TriangleAlert } from "lucide-react";

const disclosureHeader =
  "flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-sm py-3 font-semibold text-foreground [&::-webkit-details-marker]:hidden";

function SkillBadges({ labels }: { labels: readonly string[] }) {
  return (
    labels.length > 0 && (
      <div className="flex flex-wrap gap-2">
        {labels.map((label, index) => (
          <span key={index} className="rounded-sm bg-accent px-2 py-0.5 text-[13px] text-accent-foreground">
            {label}
          </span>
        ))}
      </div>
    )
  );
}

type RuleProblem = PreviewResult["ruleProblems"][number];

/** The warnings of the "Must" and "Never use" rules for one skill. */
function RuleWarnings({ problems }: { problems: readonly RuleProblem[] }) {
  return problems.map((problem) => (
    <p key={`${problem.kind}-${problem.mechanic}`} className="mt-1 flex items-start gap-2 text-warning">
      <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0">Warning: {ruleProblemText(problem)}</span>
    </p>
  ));
}

/** One line for each "Must" and "Never use" of the preview. */
function RuleEffects({ effects }: { effects: ReturnType<typeof ruleEffects> }) {
  if (effects.length === 0) return null;
  return (
    <div className="space-y-1 text-sm">
      <h3 className="font-semibold">Must and Never use</h3>
      <ul aria-label="Effect of Must and Never use" className="space-y-1 text-[13px] text-muted-foreground">
        {effects.map(({ rule, active, text, withoutTag }) => {
          const count = withoutTag.reduce((sum, item) => sum + item.count, 0);
          return (
            <li key={rule} className="flex items-start gap-2">
              {active ? (
                <Check className="size-4 shrink-0 text-success" aria-hidden="true" />
              ) : (
                <Minus className="size-4 shrink-0" aria-hidden="true" />
              )}
              <div className="min-w-0">
                <strong className="font-semibold text-foreground">{rule}</strong>: {text}
                {count > 0 && (
                  <details>
                    <summary className="cursor-pointer">
                      {count} of them {count === 1 ? "has" : "have"} no skill tag for it. The skill text shows it.
                    </summary>
                    <p>{withoutTag.map((item) => (item.count === 1 ? item.name : `${item.name} (${item.count})`)).join(", ")}</p>
                  </details>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Candidate({
  row,
  name,
  labels,
  hasUniqueVariant,
  ranking,
  problems = [],
}: {
  row: RankRow;
  name: string;
  labels?: SkillPreviewLabels;
  hasUniqueVariant: boolean;
  ranking: Pick<Ranking, "preferences" | "snapshot" | "exclusions">;
  problems?: readonly RuleProblem[];
}) {
  return (
    <li className="min-w-0">
      <Disclosure>
        <summary className={disclosureHeader}>
          <ChevronDown
            className="size-4 shrink-0 -rotate-90 text-muted-foreground group-open:rotate-0"
            aria-hidden="true"
          />
          <span className="inline-flex flex-1 flex-wrap items-center gap-2 align-top">
            <span className="font-semibold [overflow-wrap:anywhere]">{name}</span>
            <span className="group-open:hidden">
              <span className="sr-only">Matched preferences: </span>
              <span className="inline-flex flex-wrap gap-2">
                {preferenceMatchLabels(row.matches).map((match) => (
                  <span
                    key={match.label}
                    className="rounded-sm bg-card px-2 py-0.5 text-[13px] font-normal text-foreground-soft"
                  >
                    {match.shortLabel}
                  </span>
                ))}
              </span>
            </span>
            {(labels?.showUnknownWeapon ?? row.weapon === "unknown") && (
              <span className="text-sm text-warning">Weapon compatibility unknown</span>
            )}
            {problems.map((problem) => (
              <span
                key={problem.mechanic}
                className="inline-flex items-center gap-1 text-[13px] font-normal text-warning"
              >
                <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
                {ruleWarningLabel(problem)}
              </span>
            ))}
            {row.score !== null && (
              <span className="ml-auto rounded-md bg-secondary px-2 py-1 text-[13px] font-semibold tabular-nums text-secondary-foreground">
                Score {row.score}
              </span>
            )}
          </span>
        </summary>
        <div className="space-y-2 pb-4 pl-7 text-[13px] text-foreground-soft [overflow-wrap:anywhere]">
          {hasUniqueVariant && <p>The snapshot records a unique-item source. Its availability is unverified.</p>}
          <ul className="list-disc space-y-1 pl-4">
            {row.matches.map((match) => {
              const reason = reviewedReason(match, row.id, ranking);
              return (
                <li key={match.preference}>
                  <strong className="font-semibold text-foreground">{match.preference}</strong>{" "}
                  {evidenceLabel(match.evidence)}{" "}
                  <span className="tabular-nums text-secondary-foreground">(+{match.points})</span>
                  {reason ? (
                    <>. {reason}</>
                  ) : (
                    isTextMatch(match) && <>. The preview cannot confirm the conditions for this match.</>
                  )}
                  {match.lines && (
                    <ul aria-label={`Game text for ${match.preference}`} className="space-y-1 whitespace-pre-line">
                      {match.lines.map((line) => (
                        <li key={effectText(line)}>{effectText(line)}</li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="space-y-1">
            <p>Skill description</p>
            {labels?.descriptions && labels.descriptions.length > 0 ? (
              labels.descriptions.map((description, index) => <p key={index}>{description}</p>)
            ) : (
              <p>No description is available in this snapshot.</p>
            )}
            <p>
              Matches can have conditions. The preview does not check them, and the description may not show them all.
            </p>
          </div>
          {row.weaponSource !== null && <p>Weapon evidence {WEAPON_SOURCE_LABEL[row.weaponSource]}</p>}
          <SkillBadges labels={labels?.needs ?? row.needs} />
          {labels && labels.sources.length > 0 && (
            <div className="space-y-1">
              <p>Sources</p>
              <SkillBadges labels={labels.sources} />
            </div>
          )}
          <RuleWarnings problems={problems} />
          {otherWarnings(row.warnings, ranking.exclusions).map((warning, index) => (
            <p key={index} className="text-warning">
              {warning}
            </p>
          ))}
        </div>
      </Disclosure>
    </li>
  );
}

function OffHandStatus({ weapon }: { weapon: Ranking["weapon"] }) {
  const { equipmentPair, offHand } = weapon;
  if (offHand?.requestedName == null || equipmentPair?.state === "conflict") return null;
  return (
    <p className={`text-sm ${equipmentPair?.state === "warning" ? "text-warning" : "text-muted-foreground"}`}>
      {"Off-hand "}
      {equipmentPair?.state === "allowed"
        ? "applied."
        : equipmentPair?.state === "warning"
          ? "warning."
          : "not applied."}{" "}
      {equipmentPair?.message ?? offHand.reason}
    </p>
  );
}

export function Preview({
  result,
  requestedMainSkill,
  mainSkillMessage,
  variantNames,
  skillLabels,
}: {
  result: PreviewResult;
  requestedMainSkill: string;
  mainSkillMessage?: string;
  variantNames: ReadonlySet<string>;
  skillLabels: ReadonlyMap<string, string>;
}) {
  const { blueprint, ranking } = result;
  const issues = blockingMessages(result, mainSkillMessage);
  const blocked = issues.length > 0;
  const { equipmentPair } = ranking.weapon;
  const equipmentConflict = equipmentPair?.state === "conflict" ? equipmentPair.message : null;
  const requested = requestedMainSkill.trim();
  const lockedLabels = ranking.locked === null ? undefined : result.labelsById.get(ranking.locked.id);
  /** The rule problems of a selected skill that do not block the preview. */
  const warningsOf = (role: RuleProblem["role"], id: string | null) =>
    result.ruleProblems.filter((problem) => problem.role === role && problem.skillId === id && !problem.blocking);
  const ruleConflicts = result.ruleProblems.filter(({ blocking }) => blocking);
  const additionalSkills = [
    ...result.mapped.hard.requiredSkills.map((skill, index) => ({
      skill,
      label: "Must use",
      requirement: result.characterSources.required[index],
      warnings: warningsOf("required", skill.resolvedId),
    })),
    ...result.mapped.inspiration.skills.map((skill, index) => ({
      skill,
      label: "Interested in",
      requirement: result.characterSources.interested[index],
      warnings: warningsOf("interested", skill.resolvedId),
    })),
  ];
  // A limit belongs to one result. A new result starts at the first step.
  const [extended, setExtended] = useState<{ result: PreviewResult; from: number } | null>(null);
  const effects = ruleEffects(result);
  const limit = extended?.result === result ? extended.from + SUGGESTION_STEP : SUGGESTION_STEP;
  const list = suggestionList(ranking, limit, effects);
  const moreText = moreSuggestionsText(list);
  const restText = unmatchedText(list);
  const listRef = useRef<HTMLOListElement>(null);
  // "Show more" goes away after the last step. The focus moves to the first added skill.
  useEffect(() => {
    if (extended !== null) listRef.current?.children[extended.from]?.querySelector("summary")?.focus();
  }, [extended]);
  return (
    <div className="grid gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] [overflow-wrap:anywhere]">
      <Card className="self-start space-y-5">
        <h2 className="font-display text-[22px] leading-7">Your choices</h2>
        {requested !== "" && (
          <div className="rounded-md bg-muted px-4 py-3">
            <h3 className="text-[13px] text-muted-foreground">Required main skill</h3>
            <p className="mt-1 font-semibold">
              {ranking.locked === null ? requested : (skillLabels.get(ranking.locked.id) ?? ranking.locked.name)}
            </p>
            {ranking.locked && variantNames.has(ranking.locked.name) && (
              <p className="text-[13px] text-muted-foreground">
                The snapshot records a unique-item source. Its availability is unverified.
              </p>
            )}
            {(lockedLabels?.showUnknownWeapon ?? ranking.locked?.weapon === "unknown") && (
              <p className="text-sm text-warning">Weapon compatibility unknown.</p>
            )}
            {lockedLabels && lockedLabels.sources.length > 0 && (
              <div className="mt-2 space-y-1 text-[13px] text-muted-foreground">
                <p>Sources</p>
                <SkillBadges labels={lockedLabels.sources} />
              </div>
            )}
            <div className="text-sm">
              <RuleWarnings problems={warningsOf("main", ranking.locked?.id ?? null)} />
            </div>
            {otherWarnings(ranking.locked?.warnings ?? [], ranking.exclusions).map((warning, index) => (
              <p key={index} className="text-sm text-warning">
                {warning}
              </p>
            ))}
          </div>
        )}
        {blocked && (
          <Alert variant="destructive">
            <AlertTitle>
              {ranking.lockedProblem === null ? "Blocking conflict" : "Main Skill needs attention"}
            </AlertTitle>
            <AlertDescription>
              {equipmentConflict && <p>{equipmentConflict}</p>}
              {mainSkillMessage && <p>{mainSkillMessage}</p>}
              {result.characterSources.blocking.map((message) => (
                <p key={message}>{message}</p>
              ))}
              {ruleConflicts.map((problem) => (
                <p key={`${problem.role}-${problem.skillId}-${problem.mechanic}`}>{ruleProblemText(problem)}</p>
              ))}
              {!equipmentConflict &&
                !mainSkillMessage &&
                result.characterSources.blocking.length === 0 &&
                ruleConflicts.length === 0 && (
                  <p>Check the highlighted choices and the conflict details below.</p>
                )}
            </AlertDescription>
          </Alert>
        )}
        {additionalSkills.length > 0 && (
          <div className="space-y-2 text-sm">
            <h3 className="font-semibold">Additional skills</h3>
            <p className="text-[13px] text-muted-foreground">
              The preview checks recorded ascendancy sources. Full skill compatibility is part of build validation.
            </p>
            <ul className="space-y-1">
              {additionalSkills.map(({ skill, label, requirement, warnings }, index) => (
                <li key={index} className="py-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">
                      {skill.resolvedId
                        ? (skillLabels.get(skill.resolvedId) ?? skill.resolvedName ?? skill.requestedName)
                        : skill.requestedName}
                    </span>
                    <span className="rounded-full bg-accent px-2 py-0.5 text-[13px] text-accent-foreground">
                      {label}
                    </span>
                  </div>
                  {skill.status !== "resolved" && (
                    <p className="mt-1 text-warning">{skill.reason ?? `Skill ${skill.status}.`}</p>
                  )}
                  {requirement && (
                    <p className={`mt-1 ${requirement.conflict ? "text-warning" : "text-muted-foreground"}`}>
                      {requirement.message}
                    </p>
                  )}
                  <RuleWarnings problems={warnings} />
                </li>
              ))}
            </ul>
          </div>
        )}
        <OffHandStatus weapon={ranking.weapon} />
        {!blocked && <RuleEffects effects={effects} />}
        {!blocked && ranking.preferences.length > 0 && (
          <div className="space-y-1 text-sm">
            <h3 className="font-semibold">Preference results</h3>
            <ul aria-label="Preference results" className="space-y-1 text-[13px] text-muted-foreground">
              {ranking.preferences.map((preference, index) => (
                <li key={index} className="flex items-start gap-2">
                  {preference.used && list.matched.has(preference.requestedName) ? (
                    <Check className="size-4 shrink-0 text-success" aria-hidden="true" />
                  ) : (
                    <Minus className="size-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    <strong className="font-semibold text-foreground">{preference.requestedName}</strong>
                    {": "}{" "}
                    {!preference.used
                      ? `The preview cannot score this preference. ${blueprint.preferences.items[index]?.reason ?? preference.reason ?? ""}`
                      : list.matched.has(preference.requestedName)
                        ? "Matches suggested skills."
                        : "No suggested skill matches."}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <Disclosure>
          <summary className={disclosureHeader}>
            <ChevronDown className="size-4 -rotate-90 text-muted-foreground group-open:rotate-0" aria-hidden="true" />
            Preview details
          </summary>
          <div className="space-y-3 px-5 pb-3 text-[13px] tabular-nums text-muted-foreground">
            {blocked ? (
              <ul aria-label="Conflict details" className="list-disc space-y-1 pl-4">
                {[...new Set(issues)].map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            ) : (
              <div className="space-y-1">
                {list.total > 0 && (
                  <p>
                    Showing {list.rows.length} of {list.total} matching skills.
                  </p>
                )}
                {ranking.weapon.applied && (
                  <p>
                    Weapon compatibility: {ranking.weapon.usable} usable, {ranking.weapon.notUsable}
                    {" not usable, "}
                    {ranking.weapon.unknown} unknown.
                  </p>
                )}
                {equipmentPair?.source && <p>Off-hand evidence: {equipmentPair.source}.</p>}
              </div>
            )}
            <div className="space-y-1">
              <p>
                Character source checks apply to selected skills. Ranked suggestions use equipment rules and weighted
                preferences.
              </p>
              <p>
                Data patch {ranking.snapshot.patch}
                {ranking.snapshot.hasUnverifiedPatch && <strong className="ml-2 text-warning">UNVERIFIED PATCH</strong>}
              </p>
              <p>Snapshot {ranking.snapshot.snapshotId}</p>
            </div>
          </div>
        </Disclosure>
      </Card>
      {!blocked && (
        <div>
          <h3 className="font-display text-[22px] leading-7">Skills to consider</h3>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {list.message ??
              (list.scored
                ? "Preferences score these suggestions. Skills with the same score are in alphabetical order. Open a skill to see its matches and points."
                : `${skillsWithMust(list.total, list.must)}. They are in alphabetical order and have no score. Add a preference to score them.`)}
            {list.hasTextMatch && ` ${TEXT_MATCH_NOTE}`}
          </p>
          {list.message === undefined && (
            <ol ref={listRef} className="mt-2 space-y-2">
              {list.rows.map((row) => (
                <Candidate
                  key={row.id}
                  row={row}
                  name={skillLabels.get(row.id) ?? row.name}
                  labels={result.labelsById.get(row.id)}
                  ranking={ranking}
                  problems={result.rowProblems.get(row.id)}
                  hasUniqueVariant={variantNames.has(row.name)}
                />
              ))}
            </ol>
          )}
          {moreText && (
            <div className="mt-3 space-y-2">
              <p className="text-[13px] text-muted-foreground">{moreText}</p>
              <Button type="button" variant="outline" onClick={() => setExtended({ result, from: list.rows.length })}>
                Show more
              </Button>
            </div>
          )}
          {restText && <p className="mt-3 text-[13px] text-muted-foreground">{restText}</p>}
        </div>
      )}
    </div>
  );
}
