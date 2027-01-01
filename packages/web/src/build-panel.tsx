import { Check, CircleAlert, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { WEIGHT_LEVELS } from "../../data/src/intent/schema.js";
import { MUST } from "./form.js";
import { MechanicName, SkillName } from "./info-box.js";
import { onSingleClick } from "./press.js";
import { Button, Card } from "./ui.js";
import type { Planner } from "./use-planner.js";

const FORM_ID = "build-choices";

/** The step of the page, and the way back to a finished step. */
export function Steps({ planner }: { planner: Planner }) {
  const { view } = planner;
  const inForm = view === "form";
  const current = "inline-flex min-h-10 items-center rounded-md bg-accent px-4 text-sm font-semibold text-accent-foreground";
  return (
    <nav aria-label="Steps" className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2">
      <ol className="flex flex-wrap items-center gap-2">
        <li>
          {inForm ? (
            <span aria-current="step" className={current}>
              1. Your choices
            </span>
          ) : (
            <Button type="button" variant="ghost" onClick={onSingleClick(planner.editChoices)}>
              1. Your choices
            </Button>
          )}
        </li>
        <li>
          {inForm ? (
            <Button
              type="submit"
              form={FORM_ID}
              variant="ghost"
              onClick={onSingleClick()}
              disabled={planner.disabledReason !== undefined}
              aria-describedby={planner.disabledReason}
            >
              2. Skills
            </Button>
          ) : view === "list" ? (
            <span aria-current="step" className={current}>
              2. Skills
            </span>
          ) : (
            <Button type="button" variant="ghost" onClick={onSingleClick(planner.backToList)}>
              2. Skills
            </Button>
          )}
        </li>
        <li>
          {view === "tree" ? (
            <span aria-current="step" className={current}>
              3. Tree
            </span>
          ) : (
            <Button
              type="button"
              variant="ghost"
              onClick={onSingleClick(planner.openTree)}
              disabled={inForm && planner.disabledReason !== undefined}
              aria-describedby={inForm ? planner.disabledReason : undefined}
            >
              3. Tree
            </Button>
          )}
        </li>
      </ol>
      <p className="text-[13px] text-muted-foreground">Your own guide is not available yet.</p>
    </nav>
  );
}

/** The status of the build and the main action of the view. statusId is only for one of the two places. */
function BuildActions({ planner, statusId }: { planner: Planner; statusId?: string }) {
  const { tone, text } = planner.status;
  const Icon = tone === "ok" ? Check : tone === "problem" ? CircleAlert : Info;
  const color = tone === "ok" ? "text-success" : tone === "problem" ? "text-destructive" : "text-muted-foreground";
  return (
    <>
      <p id={statusId} role="status" className={`flex min-w-0 flex-1 basis-40 items-start gap-2 text-[13px] ${color}`}>
        <Icon className="size-4 shrink-0 translate-y-0.5" aria-hidden="true" />
        <span className="min-w-0">{text}</span>
      </p>
      {planner.view === "form" ? (
        <Button
          type="submit"
          form={FORM_ID}
          onClick={onSingleClick()}
          disabled={planner.disabledReason !== undefined}
          aria-describedby={planner.disabledReason}
        >
          Preview skills
        </Button>
      ) : planner.view === "list" ? (
        <Button type="button" onClick={onSingleClick(planner.editChoices)}>
          Edit choices
        </Button>
      ) : (
        <Button type="button" onClick={onSingleClick(planner.backToList)}>
          Back to skills
        </Button>
      )}
    </>
  );
}

function Part({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-[13px] text-muted-foreground">{name}</dt>
      <dd className="space-y-1 text-foreground">{children}</dd>
    </div>
  );
}

const Warning = ({ children }: { children: ReactNode }) => (
  <p className="flex items-start gap-2 text-[13px] text-warning">
    <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
    <span className="min-w-0">Warning: {children}</span>
  </p>
);

const WEIGHT_NAMES = new Map<string, string>(
  [...WEIGHT_LEVELS, MUST].map((level) => [level, `${level[0]!.toUpperCase()}${level.slice(1)}`]),
);

/**
 * The build of now. From 900 px it stays beside the content, and only its list scrolls.
 * The maximum height leaves 20 px above the panel (top-5) and 108 px below it for the end of the page: the margin (24 px)
 * and the line (20 px) of the footer, and the padding of the page (64 px). 8 px stay free. With less space, the end of the page moves the panel up.
 */
export function BuildPanel({ planner }: { planner: Planner }) {
  const { character, skills, preferences, neverUse, additional, mainSkill, defences, locks } = planner;
  return (
    <aside
      aria-labelledby="your-build"
      className="min-w-0 self-start min-[900px]:sticky min-[900px]:top-5 min-[900px]:max-h-[calc(100dvh-8.5rem)] min-[900px]:flex min-[900px]:flex-col"
    >
      <Card className="flex min-h-0 flex-col gap-4 p-5">
        <h2 id="your-build" className="font-display text-[22px] leading-7">
          Your build
        </h2>
        {/* Above the choices, so that a low window shows the button also at the top of the page. */}
        <div className="hidden shrink-0 flex-col gap-3 border-b border-border pb-4 min-[900px]:flex [&>p]:flex-none">
          <BuildActions planner={planner} statusId="preview-status" />
        </div>
        {/* The side padding keeps the focus outline of a name inside the part that scrolls. */}
        <dl className="-mx-2 min-h-0 space-y-4 px-2 py-1 text-sm [overflow-wrap:anywhere] min-[900px]:overflow-y-auto">
          <Part name="Main skill">
            {mainSkill === undefined ? <p>None yet</p> : <SkillName id={mainSkill.id} name={mainSkill.name} />}
          </Part>
          <Part name="Character">
            <p>
              {character.characterClass === character.ascendancy
                ? character.characterClass
                : `${character.characterClass} / ${character.ascendancy}`}
            </p>
            <p>{character.acquisitionMode === "ssf" ? "SSF" : "Trade"}</p>
          </Part>
          <Part name="Equipment">
            <p>{[skills.weapon.value, skills.offHand.value].filter((name) => name.trim() !== "").join(" and ") || "Open"}</p>
          </Part>
          {(defences.main !== null || defences.second !== null) && (
            <Part name="Defence">
              {defences.main !== null && <p>Main: {defences.main}</p>}
              {defences.second !== null && <p>Second: {defences.second}</p>}
            </Part>
          )}
          {locks.length > 0 && (
            <Part name="Your locks">
              <ul className="space-y-1">
                {locks.map((name, index) => (
                  <li key={index}>{name}</li>
                ))}
              </ul>
            </Part>
          )}
          {preferences.rows.length > 0 && (
            <Part name="What you like">
              <ul className="space-y-1">
                {preferences.rows.map(({ mechanic, weight }, index) => (
                  <li key={index} className="flex items-baseline justify-between gap-3">
                    <MechanicName name={mechanic} />
                    <span className="shrink-0 text-[13px] text-foreground-soft">{WEIGHT_NAMES.get(weight)}</span>
                  </li>
                ))}
              </ul>
            </Part>
          )}
          {neverUse.names.length > 0 && (
            <Part name="Never use">
              <ul className="space-y-1">
                {neverUse.names.map((name) => (
                  <li key={name}>
                    <MechanicName name={name} />
                  </li>
                ))}
              </ul>
            </Part>
          )}
          {additional.rows.length > 0 && (
            <Part name="Additional skills">
              <ul className="space-y-2">
                {additional.rows.map((skill, index) => (
                  <li key={index} className="space-y-1">
                    <SkillName id={skill.id} name={skill.source === null ? skill.name : `${skill.name} · ${skill.source}`} />
                    <p className="text-[13px] text-foreground-soft">
                      {skill.mode === "required" ? "Must use" : "Interested in"}
                    </p>
                    {skill.problem !== null && <Warning>{skill.problem}</Warning>}
                    {skill.requirement &&
                      (skill.requirement.conflict ? (
                        <Warning>{skill.requirement.message}</Warning>
                      ) : (
                        <p className="text-[13px] text-muted-foreground">{skill.requirement.message}</p>
                      ))}
                    {skill.weaponReason && !skill.weaponIsNeutral && <Warning>{skill.weaponReason}</Warning>}
                    {skill.warnings.map((text) => (
                      <Warning key={text}>{text}</Warning>
                    ))}
                  </li>
                ))}
              </ul>
            </Part>
          )}
        </dl>
      </Card>
    </aside>
  );
}

/** Below 900 px, the status and the button stay at the bottom of the window. At the end of the page, the bar is above the footer. */
export function BuildBar({ planner }: { planner: Planner }) {
  return (
    <div className="sticky bottom-0 z-40 -mx-5 mt-6 flex flex-wrap items-center justify-between gap-3 bg-popover px-5 py-3 shadow-popover min-[900px]:hidden">
      <BuildActions planner={planner} />
    </div>
  );
}
