import type { ReactNode } from "react";

export const fieldsetClass = "min-w-0 space-y-4 p-0";
export const legendClass = "mb-3 font-display text-[22px] leading-7 font-bold";
export const choiceRowClass =
  "grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-1 rounded-md px-3 py-2 max-[399px]:py-2";
export const choiceSelectClass = "whitespace-nowrap";
export const choiceRemoveClass = "size-8 min-h-0 shrink-0 p-0";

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
