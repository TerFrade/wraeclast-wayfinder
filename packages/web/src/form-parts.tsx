import { CircleAlert, Info } from "lucide-react";
import type { ReactNode } from "react";
import { Button, Notice } from "./ui.js";
import { VIEW_HEADING_ID, type Planner } from "./use-planner.js";

/**
 * For an action that can remove its own button. The focus goes to the field near it.
 * A closed section hides the field, and then the focus goes to the heading of the view.
 */
export function focusNear(id: string) {
  const field = document.getElementById(id);
  field?.focus();
  if (field === null || document.activeElement !== field) document.getElementById(VIEW_HEADING_ID)?.focus();
}

export const fieldsetClass = "min-w-0 space-y-4 p-0";
export const legendClass = "mb-3 font-display text-[22px] leading-7 font-bold";
export const choiceRowClass =
  "grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-1 rounded-md px-3 py-2 max-[399px]:py-2";
export const choiceSelectClass = "whitespace-nowrap";
export const choiceRemoveClass = "size-8 min-h-0 shrink-0 p-0";

/** The notices about the whole build. The form and the list view show them, never both. */
export function BuildNotices({ notices }: { notices: Planner["notices"] }) {
  return (
    <>
      {notices.live !== undefined && (
        <Notice id="live-conflict" role="alert" tone="danger" className="mb-6">
          <CircleAlert className="size-5 shrink-0" aria-hidden="true" />
          <span>{notices.live}</span>
        </Notice>
      )}
      {notices.class && (
        <Notice role="status" className="mb-6">
          <Info className="size-5 shrink-0" aria-hidden="true" />
          <span>{notices.class}</span>
        </Notice>
      )}
      {notices.character && (
        <Notice id="character-conflict" role="alert" tone="danger" className="mb-6">
          <CircleAlert className="size-5 shrink-0" aria-hidden="true" />
          <div className="space-y-2">
            <p className="text-sm font-semibold">{notices.character.message}</p>
            {notices.character.common.map((source) => (
              <Button
                key={source.ascendancy}
                type="button"
                variant="secondary"
                className="h-auto min-h-8 max-w-full border border-current px-3 py-1 whitespace-normal text-left"
                onClick={() => {
                  notices.switchTo(source);
                  focusNear(VIEW_HEADING_ID);
                }}
              >
                Switch to {source.characterClass} / {source.ascendancy}
              </Button>
            ))}
          </div>
        </Notice>
      )}
    </>
  );
}

export function ChoiceHeaders({ name, control }: { name: string; control: string }) {
  return (
    <div
      aria-hidden="true"
      className={`${choiceRowClass} text-[13px] font-medium text-muted-foreground max-[399px]:hidden`}
    >
      <span>{name}</span>
      <span className="w-[8.5rem] pr-3 text-right">{control}</span>
      <span className="size-8" />
    </div>
  );
}

export function Field({
  label,
  id,
  message,
  notice,
  children,
  compact,
}: {
  label: string;
  id: string;
  message?: string;
  notice?: string;
  children: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className="space-y-2">
      <label className={compact ? "sr-only" : "block text-sm font-medium"} htmlFor={id}>
        {label}
      </label>
      {children}
      {message && (
        <p id={`${id}-message`} role="alert" className="text-sm text-destructive [overflow-wrap:anywhere]">
          {message}
        </p>
      )}
      {notice && (
        <p id={`${id}-notice`} role="status" className="text-[13px] text-warning">
          {notice}
        </p>
      )}
    </div>
  );
}
