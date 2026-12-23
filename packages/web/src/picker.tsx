import { useMemo, useState } from "react";
import { Combobox } from "@base-ui/react/combobox";
import { Tooltip } from "@base-ui/react/tooltip";
import { useEffect, useRef } from "react";
import { Ban, ChevronDownIcon, Pin } from "lucide-react";
import { Input } from "./ui.js";
import { ChoiceSelect, menuItemClass, menuPopupClass } from "./select-controls.js";
import { pickerValueAfterInputEvent } from "./picker-state.js";

function DetailTooltip({
  children,
  content,
  preventMouseClick,
}: {
  children: React.ReactNode;
  content: React.ReactNode;
  preventMouseClick?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const touched = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(
    () => () => {
      if (closeTimer.current !== undefined) clearTimeout(closeTimer.current);
    },
    [],
  );
  const cancelClose = () => {
    if (closeTimer.current !== undefined) clearTimeout(closeTimer.current);
  };
  const scheduleClose = () => {
    cancelClose();
    closeTimer.current = setTimeout(() => setOpen(false), 250);
  };
  return (
    <Tooltip.Root open={open} onOpenChange={setOpen}>
      <Tooltip.Trigger
        render={<span />}
        delay={250}
        closeOnClick={false}
        className="cursor-help underline decoration-dotted underline-offset-2"
        onPointerEnter={(event) => {
          if (event.pointerType === "mouse") {
            cancelClose();
            setOpen(true);
          }
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse") scheduleClose();
        }}
        onPointerDown={(event) => {
          touched.current = event.pointerType === "touch";
          if (touched.current) {
            event.preventDefault();
            event.stopPropagation();
            setOpen(true);
          }
        }}
        onClick={(event) => {
          if (preventMouseClick || touched.current) {
            event.preventDefault();
            event.stopPropagation();
          }
          touched.current = false;
        }}
      >
        {children}
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner sideOffset={6} className="z-[60]">
          <Tooltip.Popup
            onPointerEnter={(event) => {
              if (event.pointerType === "mouse") cancelClose();
            }}
            onPointerLeave={(event) => {
              if (event.pointerType === "mouse") scheduleClose();
            }}
            onPointerDown={(event) => event.stopPropagation()}
            onMouseUp={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
            className="max-h-60 max-w-72 overflow-auto rounded-md border border-border bg-popover p-3 text-xs text-popover-foreground shadow-popover [overflow-wrap:anywhere]"
          >
            {content}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

/** The choices that the open menu shows. searchOptions are the names that only a typed text can find. */
export function pickerMatches(
  options: string[],
  searchOptions: string[] | undefined,
  text: string,
  showAll: boolean,
): string[] {
  const query = text.trim().toLowerCase();
  return showAll || !query
    ? options
    : (searchOptions ?? options).filter((option) => option.toLowerCase().includes(query));
}

export function Picker({
  id,
  value,
  options,
  searchOptions,
  onChange,
  onSelect,
  onBlur,
  disabled,
  describedBy,
  invalid,
  selectOnly,
  onEnter,
  placeholder,
  dividerBefore,
  descriptions,
  unavailable,
  matchDetails,
  emptyText = "No matching choices.",
}: {
  id: string;
  value: string;
  options: string[];
  searchOptions?: string[];
  onChange: (value: string) => void;
  disabled?: boolean;
  describedBy?: string;
  invalid?: boolean;
  selectOnly?: boolean;
  onEnter?: () => void;
  onSelect?: (value: string) => void;
  placeholder?: string;
  dividerBefore?: string;
  onBlur?: () => void;
  descriptions?: ReadonlyMap<string, string>;
  unavailable?: ReadonlySet<string>;
  /** The open list shows this text when no choice matches. */
  emptyText?: string;
  matchDetails?: ReadonlyMap<
    string,
    {
      score: number | null;
      matches: { label: string; shortLabel: string; description: string }[];
      descriptions: string[];
      reason?: string;
      /** The "Must" or "Never use" rules that this choice matches. */
      rules?: { kind: "must" | "never"; text: string }[];
    }
  >;
}) {
  const [showAll, setShowAll] = useState(false);
  const [highlighted, setHighlighted] = useState<string | undefined>();
  const matches = useMemo(
    () => pickerMatches(options, searchOptions, value, showAll),
    [options, searchOptions, showAll, value],
  );
  const boundary = dividerBefore === undefined ? -1 : options.indexOf(dividerBefore);
  const visibleDivider = useMemo(() => {
    if (boundary <= 0) return undefined;
    const visible = new Set(matches);
    return options.slice(0, boundary).some((option) => visible.has(option))
      ? options.slice(boundary).find((option) => visible.has(option))
      : undefined;
  }, [boundary, matches, options]);
  if (selectOnly)
    return (
      <ChoiceSelect
        id={id}
        value={value}
        options={options.map((option) => ({ value: option, label: option }))}
        onChange={onChange}
        disabled={disabled}
        describedBy={describedBy}
        invalid={invalid}
        dividerBefore={dividerBefore}
      />
    );

  return (
    <Tooltip.Provider>
      <Combobox.Root<string>
        items={searchOptions ?? options}
        filteredItems={matches}
        value={null}
        inputValue={value}
        disabled={disabled}
        onInputValueChange={(next, details) => {
          const result = pickerValueAfterInputEvent(value, next, details.reason);
          if (result !== value) {
            setShowAll(false);
            onChange(result);
          }
        }}
        onValueChange={(next, details) => {
          if (next !== null && unavailable?.has(next)) {
            details.cancel();
            return;
          }
          if (next !== null) {
            if (onSelect) onSelect(next);
            else onChange(next);
          }
        }}
        onItemHighlighted={(item) => setHighlighted(item)}
        onOpenChange={(open, details) => {
          if (open && details.reason !== "input-change") setShowAll(true);
          if (!open) {
            setShowAll(false);
            setHighlighted(undefined);
          }
        }}
      >
        <div className="picker-control relative">
          <Combobox.Input
            render={<Input />}
            id={id}
            className="pr-10"
            placeholder={placeholder}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            onBlur={onBlur}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing && highlighted === undefined && onEnter) {
                event.preventDefault();
                onEnter();
              }
            }}
          />
          <Combobox.Trigger
            aria-label="Show choices"
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          >
            <ChevronDownIcon className="size-4" />
          </Combobox.Trigger>
        </div>
        <Combobox.Portal>
          <Combobox.Positioner sideOffset={4} align="start" className="z-50">
            <Combobox.Popup className={menuPopupClass}>
              <Combobox.Empty>
                <span className="block px-3 py-2 text-sm text-muted-foreground">{emptyText}</span>
              </Combobox.Empty>
              <Combobox.List>
                {(option: string) => (
                  <div key={option}>
                    {option === visibleDivider && <Combobox.Separator className="my-1 h-px bg-border" />}
                    <Combobox.Item
                      value={option}
                      disabled={unavailable?.has(option)}
                      className={`${menuItemClass} ${unavailable?.has(option) ? "text-muted-foreground" : ""}`}
                    >
                      {(() => {
                        const detail = matchDetails?.get(option);
                        if (!detail)
                          return (
                            <>
                              {option}
                              {descriptions?.has(option) && (
                                <span className="text-muted-foreground"> · {descriptions.get(option)}</span>
                              )}
                            </>
                          );
                        const overflow = detail.matches.length - 3;
                        return (
                          <>
                            <span className="flex flex-wrap justify-between gap-x-3">
                              <DetailTooltip
                                content={
                                  <>
                                    <span className="font-medium">{option}</span>
                                    {detail.descriptions.length ? (
                                      detail.descriptions.map((description, index) => (
                                        <span key={index} className="mt-1 block">
                                          {description}
                                        </span>
                                      ))
                                    ) : (
                                      <span className="mt-1 block">No description is available in this snapshot.</span>
                                    )}
                                  </>
                                }
                              >
                                {option}
                              </DetailTooltip>
                              <span className="shrink-0 text-muted-foreground">
                                {detail.score === null ? "Score unavailable" : `Score ${detail.score}`}
                              </span>
                            </span>
                            {detail.rules !== undefined && detail.rules.length > 0 && (
                              <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
                                {detail.rules.map(({ kind, text }) => (
                                  <span
                                    key={text}
                                    className={`inline-flex items-center gap-1 ${kind === "never" ? "text-warning" : "text-foreground"}`}
                                  >
                                    {kind === "never" ? (
                                      <Ban className="size-4 shrink-0" aria-hidden="true" />
                                    ) : (
                                      <Pin className="size-4 shrink-0" aria-hidden="true" />
                                    )}
                                    {text}
                                  </span>
                                ))}
                              </span>
                            )}
                            {detail.matches.length > 0 && (
                              <span
                                className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground"
                                aria-hidden="true"
                              >
                                {detail.matches.slice(0, 3).map((match, index) => (
                                  <span key={index}>{match.shortLabel}</span>
                                ))}
                                {overflow > 0 && (
                                  <DetailTooltip
                                    preventMouseClick
                                    content={
                                      <>
                                        <span className="font-medium">All matched preferences</span>
                                        {detail.matches.map((match, index) => (
                                          <span key={index} className="mt-1 block">
                                            {match.label}
                                          </span>
                                        ))}
                                      </>
                                    }
                                  >
                                    +{overflow} more
                                  </DetailTooltip>
                                )}
                              </span>
                            )}
                            <span className="sr-only">
                              {detail.matches.length
                                ? `Matched preferences: ${detail.matches.map((match) => match.description).join(", ")}.`
                                : "No matched preferences."}
                            </span>
                            {detail.reason && (
                              <span className="mt-1 block text-xs text-muted-foreground">{detail.reason}</span>
                            )}
                          </>
                        );
                      })()}
                    </Combobox.Item>
                  </div>
                )}
              </Combobox.List>
            </Combobox.Popup>
          </Combobox.Positioner>
        </Combobox.Portal>
      </Combobox.Root>
    </Tooltip.Provider>
  );
}
