import { Popover } from "@base-ui/react/popover";
import { TriangleAlert } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { POE2DB_LABEL } from "../../data/src/rank/poe2db-requirements.js";
import type { View } from "./planner-actions.js";
import { causeText, NO_DEFINITION, NO_DESCRIPTION } from "./skill-info.js";
import { Badge, Chip } from "./ui.js";
import type { Planner } from "./use-planner.js";

/** For "sample", the name itself gives the content. The other two get it from the build of the player. */
type InfoTarget =
  | { kind: "skill"; id: string }
  | { kind: "mechanic"; name: string }
  | { kind: "sample"; content: ReactNode };

interface InfoPayload {
  target: InfoTarget;
  /** The button has an action of its own, so the focus stays on it. */
  hasAction: boolean;
}

/** One box for all names of the page. The list can have hundreds of names. */
const infoHandle = Popover.createHandle<InfoPayload>();

const HOVER = { openOnHover: true, delay: 300, closeDelay: 200 } as const;

const nameClass =
  "max-w-full cursor-pointer rounded-sm text-left font-semibold text-foreground underline decoration-dotted underline-offset-4 [overflow-wrap:anywhere]";

function InfoName({ target, className = "", children }: { target: InfoTarget; className?: string; children: ReactNode }) {
  return (
    <Popover.Trigger
      handle={infoHandle}
      payload={{ target, hasAction: false }}
      {...HOVER}
      className={`${nameClass} ${className}`}
    >
      {children}
    </Popover.Trigger>
  );
}

/** The name of a skill. It opens the information box. A name without a record is only text. */
export function SkillName({ id, name, className }: { id: string | null; name: string; className?: string }) {
  if (id === null) return <span className="font-semibold text-foreground [overflow-wrap:anywhere]">{name}</span>;
  return (
    <InfoName target={{ kind: "skill", id }} className={className ?? ""}>
      {name}
    </InfoName>
  );
}

/** The name of a mechanic. It opens the information box. */
export const MechanicName = ({ name }: { name: string }) => (
  <InfoName target={{ kind: "mechanic", name }}>{name}</InfoName>
);

/** A name in the sample guide. The box shows only the given content, so it does not use the choices of the player. */
export const SampleName = ({ name, content, className }: { name: string; content: ReactNode; className?: string }) => (
  <InfoName target={{ kind: "sample", content }} className={className ?? ""}>
    {name}
  </InfoName>
);

/**
 * A button that selects a mechanic. The box opens only on hover of the name. A click does the action and closes the box.
 * Only the name takes the pointer, so the icon, the count and the edge do not open the box.
 * A click there goes to the span around the button, and the span presses the button.
 */
export function MechanicChip({
  name,
  selected,
  onClick,
  icon,
  count,
}: {
  name: string;
  selected: boolean;
  onClick: () => void;
  icon?: ReactNode;
  /** The number of skills with the mechanic. */
  count?: number;
}) {
  const button = useRef<HTMLButtonElement>(null);
  return (
    <span
      className="group/chip inline-flex max-w-full cursor-pointer"
      onClick={({ target, currentTarget }) => {
        // The press of the button also comes here. Its target is the button.
        if (target !== currentTarget) return;
        button.current?.focus({ preventScroll: true });
        button.current?.click();
      }}
    >
      <Popover.Trigger
        ref={button}
        handle={infoHandle}
        payload={{ target: { kind: "mechanic", name }, hasAction: true }}
        {...HOVER}
        render={<Chip selected={selected} />}
        className={`pointer-events-none ${selected ? "" : "group-hover/chip:bg-muted-hover"}`}
        // The button does not open a dialog, so a screen reader must not say that it does.
        aria-haspopup={undefined}
        aria-expanded={undefined}
        aria-controls={undefined}
        onClick={(event) => {
          event.preventBaseUIHandler();
          // This also stops a box that waits for the hover delay. It opens again when the pointer comes back to the name.
          infoHandle.close();
          onClick();
        }}
      >
        {icon}
        <span className="pointer-events-auto cursor-pointer">{name}</span>
        {count !== undefined && <span className="tabular-nums">({count})</span>}
      </Popover.Trigger>
    </span>
  );
}

/** A part of the box with a title. */
export function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1">
      <h4 className="font-sans text-[13px] font-semibold text-foreground">{title}</h4>
      {children}
    </section>
  );
}

const CAUSED = new Intl.ListFormat("en-GB");

export const titleClass = "font-display text-base font-bold text-foreground [overflow-wrap:anywhere]";

export function SkillInfoContent({ info }: { info: NonNullable<ReturnType<Planner["info"]["skill"]>> }) {
  const alone = info.causes.filter(({ conditions }) => conditions.length === 0);
  return (
    <>
      <h3 className={titleClass}>{info.label}</h3>
      <p>
        {info.sources.join(", ")}
        {info.gemLevel !== null && ` · Gem level ${info.gemLevel}`}
      </p>
      {info.note !== null && <p className="text-foreground">{info.note}</p>}
      {info.combination !== null && (
        <Part title={info.combination.title}>
          <p className="font-semibold text-foreground">{info.combination.result}</p>
          {info.combination.reasons.length > 0 && (
            <ul className="space-y-1">
              {info.combination.reasons.map(({ text, conditions }) => (
                <li key={text}>
                  {text}
                  {conditions.map((condition) => (
                    <p key={condition}>{condition}</p>
                  ))}
                </li>
              ))}
            </ul>
          )}
          {info.combination.note !== null && <p>{info.combination.note}</p>}
        </Part>
      )}
      <Part title="Description">
        {info.descriptions.length === 0 ? (
          <p>{NO_DESCRIPTION}</p>
        ) : (
          info.descriptions.map((text) => (
            <p key={text} className="whitespace-pre-line">
              {text}
            </p>
          ))
        )}
      </Part>
      {(info.needs.length > 0 || info.weaponNotStated || info.weaponText !== null) && (
        <Part title="Needs">
          {info.weaponText !== null && (
            <p>
              {info.weaponText.isNeutral
                ? `${info.weaponText.text} in Path of Building or poe2db (${POE2DB_LABEL}). This does not prove that each weapon works.`
                : info.weaponText.text}
            </p>
          )}
          {info.weaponNotStated && <p>The data does not state a weapon need.</p>}
          {info.needs.length > 0 && <p>{info.needs.join(", ")}</p>}
        </Part>
      )}
      {info.mechanics.length + info.causes.length > 0 && (
        <Part title="Mechanics">
          <p>
            {[
              ...info.mechanics.map(({ name, fromText }) => (fromText ? `${name} (from its text)` : name)),
              ...info.causes.map(({ name }) => `${name} (can cause)`),
            ].join(", ")}
          </p>
          {alone.length > 0 && <p>{causeText(info.label, CAUSED.format(alone.map(({ name }) => name)), [])}</p>}
          {info.causes
            .filter(({ conditions }) => conditions.length > 0)
            .map(({ name, conditions }) => (
              <p key={name}>{causeText(info.label, name, conditions)}</p>
            ))}
          {info.causes.length > 0 && <p>Supports, passives and items can change this.</p>}
        </Part>
      )}
      {info.matches.length > 0 && (
        <Part title="Matches what you like">
          <ul className="space-y-1">
            {info.matches.map(({ preference, points, how, reason, lines }) => (
              <li key={preference}>
                <strong className="font-semibold text-foreground">{preference}</strong> +{points}: {how}.
                {reason !== null && ` ${reason}`}
                {lines.length > 0 && (
                  <ul aria-label={`Game text for ${preference}`} className="space-y-1 whitespace-pre-line text-foreground">
                    {lines.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          <p>Matches can have conditions. The preview does not check them, and the description may not show them all.</p>
        </Part>
      )}
      {info.misses.length > 0 && (
        <Part title="Does not match">
          <p>{info.misses.join(", ")}</p>
        </Part>
      )}
      {info.terms.length > 0 && (
        <Part title="Game terms">
          <dl className="space-y-1">
            {info.terms.map(({ term, definition }) => (
              <div key={term}>
                <dt className="inline font-semibold text-foreground">{term}: </dt>
                <dd className="inline whitespace-pre-line">{definition}</dd>
              </div>
            ))}
          </dl>
        </Part>
      )}
      {info.warnings.map((warning) => (
        <p key={warning} className="flex items-start gap-2 text-warning">
          <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0">Warning: {warning}</span>
        </p>
      ))}
      {info.notes.map((note) => (
        <p key={note}>{note}</p>
      ))}
    </>
  );
}

export function MechanicInfoContent({ info }: { info: NonNullable<ReturnType<Planner["info"]["mechanic"]>> }) {
  return (
    <>
      <h3 className={titleClass}>{info.name}</h3>
      <p className="whitespace-pre-line">{info.definition ?? NO_DEFINITION}</p>
      <p>{info.countText}</p>
      {info.mainSkill !== null && (
        <p>
          <Badge className="mr-2">Your main skill</Badge>
          {info.mainSkill.text}
        </p>
      )}
    </>
  );
}

export function InfoContent({ target, info }: { target: InfoTarget; info: Planner["info"] }) {
  if (target.kind === "sample") return target.content;
  if (target.kind === "skill") {
    const skill = info.skill(target.id);
    return skill && <SkillInfoContent info={skill} />;
  }
  const mechanic = info.mechanic(target.name);
  return mechanic && <MechanicInfoContent info={mechanic} />;
}

/** Closes the box when the shown part of the page changes. The name that opened it can go away, or stay with other content. */
export function useCloseInfoBox(shown: string) {
  useEffect(() => {
    if (infoHandle.isOpen) infoHandle.close();
  }, [shown]);
}

/** The information box. */
export function InfoBox({ info, view }: { info: Planner["info"]; view: View }) {
  useCloseInfoBox(view);
  return (
    <Popover.Root
      handle={infoHandle}
      onOpenChange={(open, details) => {
        // Only Escape, a click outside and the end of a hover close the box. A click on the name keeps it open.
        if (!open && details.reason === "trigger-press") details.cancel();
      }}
    >
      {({ payload }) => (
        <Popover.Portal>
          <Popover.Positioner side="bottom" align="start" sideOffset={6} collisionPadding={8} className="z-[60]">
            <Popover.Popup
              aria-label="Information"
              initialFocus={payload?.hasAction ? false : undefined}
              className="max-h-[min(26rem,var(--available-height))] w-[22rem] max-w-[var(--available-width)] space-y-3 overflow-y-auto rounded-lg bg-popover p-4 text-[13px] text-foreground-soft shadow-popover [overflow-wrap:anywhere]"
            >
              {payload && <InfoContent target={payload.target} info={info} />}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      )}
    </Popover.Root>
  );
}
