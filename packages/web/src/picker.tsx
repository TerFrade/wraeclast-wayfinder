import { memo, useId, useMemo, useState } from "react";
import { Combobox } from "@base-ui/react/combobox";
import { Tooltip } from "@base-ui/react/tooltip";
import { useEffect, useRef } from "react";
import { Ban, ChevronDownIcon, Pin } from "lucide-react";
import { Input } from "./ui.js";
import { ChoiceSelect, menuItemClass, menuPopupClass } from "./select-controls.js";
import { FIRST_ROWS, isNearEnd, menuGroups, pickerValueAfterInputEvent, type MenuGroup, ROWS_AHEAD, rowsAfterMore, visibleDividers } from "./picker-state.js";
import { NO_DESCRIPTION } from "./skill-info.js";

const HOVER_DELAY = 250;

/**
 * The box opens beside the menu. In a narrow window it can cover other rows, so a mouse goes through it to the rows.
 * For touch the box is solid, because a tap on it must not select the row below it.
 */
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
  const [byTouch, setByTouch] = useState(false);
  const touched = useRef(false);
  const trigger = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const cancel = () => clearTimeout(timer.current);
  return (
    <Tooltip.Root open={open} onOpenChange={setOpen} disableHoverablePopup={!byTouch}>
      <Tooltip.Trigger
        render={<span ref={trigger} />}
        delay={HOVER_DELAY}
        closeOnClick={false}
        className="cursor-help underline decoration-dotted underline-offset-2"
        onPointerEnter={(event) => {
          if (event.pointerType !== "mouse") return;
          setByTouch(false);
          cancel();
          timer.current = setTimeout(() => setOpen(true), HOVER_DELAY);
        }}
        onPointerLeave={(event) => {
          if (event.pointerType !== "mouse") return;
          cancel();
          setOpen(false);
        }}
        onPointerDown={(event) => {
          touched.current = event.pointerType === "touch";
          if (touched.current) {
            event.preventDefault();
            event.stopPropagation();
            setByTouch(true);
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
        <Tooltip.Positioner
          anchor={() => trigger.current?.closest('[role="option"]') ?? trigger.current}
          side="right"
          align="start"
          sideOffset={8}
          className="z-[60]"
        >
          <Tooltip.Popup
            onPointerDown={(event) => event.stopPropagation()}
            onMouseUp={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
            className="max-h-[var(--available-height)] max-w-72 overflow-auto rounded-md border border-border bg-popover p-3 text-xs text-popover-foreground shadow-popover [overflow-wrap:anywhere]"
          >
            {content}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

/** The name of a skill in the menu. Its box shows the game text of the skill. */
function OptionName({ name, texts }: { name: string; texts: readonly string[] }) {
  return (
    <DetailTooltip
      content={
        <>
          <span className="font-medium">{name}</span>
          {(texts.length > 0 ? texts : [NO_DESCRIPTION]).map((text) => (
            <span key={text} className="mt-1 block">
              {text}
            </span>
          ))}
        </>
      }
    >
      {name}
    </DetailTooltip>
  );
}

interface MatchDetail {
  score: number | null;
  matches: { label: string; shortLabel: string; description: string }[];
  descriptions: string[];
  source?: string | undefined;
  reason?: string | undefined;
  /** The "Must" or "Never use" rules that this choice matches. */
  rules?: { kind: "must" | "never"; text: string }[];
}

function DetailContent({ option, detail }: { option: string; detail: MatchDetail }) {
  const overflow = detail.matches.length - 3;
  return (
    <>
      <span className="flex flex-wrap justify-between gap-x-3">
        <OptionName name={option} texts={detail.descriptions} />
        <span className="shrink-0 text-muted-foreground">
          {detail.score === null ? "Score unavailable" : `Score ${detail.score}`}
        </span>
      </span>
      {detail.source !== undefined && (
        <span className="mt-1 block text-[13px] text-muted-foreground">{detail.source}</span>
      )}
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
}

/** One choice of the menu. The memo keeps the rows that are already there when the menu gets more rows. */
const OptionRow = memo(function OptionRow({
  option,
  index,
  total,
  divider,
  unavailable,
  description,
  texts,
  detail,
}: {
  option: string;
  index: number;
  /** All choices, also those that the menu has not loaded. */
  total: number;
  divider: boolean;
  unavailable: boolean;
  description: string | undefined;
  texts: readonly string[] | undefined;
  detail: MatchDetail | undefined;
}) {
  return (
    <div>
      {divider && <Combobox.Separator className="my-1 h-px bg-border" />}
      <Combobox.Item
        value={option}
        disabled={unavailable}
        aria-setsize={total}
        aria-posinset={index + 1}
        className={`${menuItemClass} ${unavailable ? "text-muted-foreground" : ""}`}
      >
        {detail !== undefined ? (
          <DetailContent option={option} detail={detail} />
        ) : (
          <>
            {texts === undefined ? option : <OptionName name={option} texts={texts} />}
            {description !== undefined && <span className="text-muted-foreground"> · {description}</span>}
          </>
        )}
      </Combobox.Item>
    </div>
  );
});

/**
 * The choices that the open menu shows. searchOptions are the names that only a typed text can find.
 * firstOptions replace the full list until the player types. searchWords are other words for a choice, in lower case.
 */
export function pickerMatches(
  options: string[],
  searchOptions: string[] | undefined,
  text: string,
  showAll: boolean,
  firstOptions?: string[],
  searchWords?: ReadonlyMap<string, readonly string[]>,
): string[] {
  const query = text.trim().toLowerCase();
  const isFound = (option: string) =>
    option.toLowerCase().includes(query) || (searchWords?.get(option)?.some((word) => word.startsWith(query)) ?? false);
  return showAll || !query
    ? (firstOptions ?? options)
    : (searchOptions ?? options).filter(isFound);
}

/** One group of the menu. A screen reader gets the name and the text of the group from the attributes of the group. */
export function OptionGroup({ group, text, children }: { group: MenuGroup; text: string | undefined; children: (option: string) => React.ReactNode }) {
  const textId = useId();
  return (
    <Combobox.Group items={group.items} aria-describedby={text === undefined ? undefined : textId}>
      <Combobox.GroupLabel className="px-3 pb-1 pt-3 text-xs font-semibold text-muted-foreground">{group.name}</Combobox.GroupLabel>
      {text !== undefined && (
        <p id={textId} aria-hidden="true" className="px-3 pb-1 text-[13px] text-muted-foreground">
          {text}
        </p>
      )}
      <Combobox.Collection>{children}</Combobox.Collection>
    </Combobox.Group>
  );
}

export function Picker({
  id,
  value,
  options,
  searchOptions,
  firstOptions,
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
  skillTexts,
  unavailable,
  matchDetails,
  note,
  groups,
  groupTexts,
  searchWords,
}: {
  id: string;
  value: string;
  options: string[];
  searchOptions?: string[];
  /** The menu opens with these choices only. A new text searches all choices. */
  firstOptions?: string[] | undefined;
  onChange: (value: string) => void;
  disabled?: boolean;
  describedBy?: string;
  invalid?: boolean;
  selectOnly?: boolean;
  onEnter?: () => void;
  onSelect?: (value: string) => void;
  placeholder?: string;
  /** The first option of each new part of the menu. */
  dividerBefore?: string | readonly string[] | undefined;
  onBlur?: () => void;
  descriptions?: ReadonlyMap<string, string>;
  /** The game texts of each skill, for a menu without matchDetails. */
  skillTexts?: ReadonlyMap<string, readonly string[]> | undefined;
  unavailable?: ReadonlySet<string>;
  /** The open list shows this text above the choices, because it can cover the text below the field. */
  note?: string | undefined;
  matchDetails?: ReadonlyMap<string, MatchDetail>;
  /** The group of each choice. The choices must be in the order of the groups. */
  groups?: ReadonlyMap<string, string>;
  /** The text below the name of a group. */
  groupTexts?: ReadonlyMap<string, string>;
  /** Other words that find a choice (pickerMatches). */
  searchWords?: ReadonlyMap<string, readonly string[]>;
}) {
  const [showAll, setShowAll] = useState(false);
  // Not a state: a state would draw the menu again each time the pointer moves to a different row.
  const highlighted = useRef<string | undefined>(undefined);
  const [rowCount, setRowCount] = useState(FIRST_ROWS);
  const popup = useRef<HTMLDivElement>(null);
  const matches = useMemo(
    () => pickerMatches(options, searchOptions, value, showAll, firstOptions, searchWords),
    [options, searchOptions, showAll, value, firstOptions, searchWords],
  );
  const rows = useMemo(() => matches.slice(0, rowCount), [matches, rowCount]);
  // The combobox needs the same kind of list for all choices and for the visible ones.
  const all = searchOptions ?? options;
  const items = useMemo(() => (groups === undefined ? all : menuGroups(all, groups)), [all, groups]);
  const filteredItems = useMemo(() => (groups === undefined ? rows : menuGroups(rows, groups)), [rows, groups]);
  const places = useMemo(() => new Map(matches.map((option, index) => [option, index])), [matches]);
  const showMore = () => setRowCount((count) => rowsAfterMore(count, matches.length));
  const dividers = useMemo(() => {
    const starts = typeof dividerBefore === "string" ? [dividerBefore] : (dividerBefore ?? []);
    return visibleDividers(options, new Set(matches), starts);
  }, [dividerBefore, matches, options]);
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
        dividerBefore={typeof dividerBefore === "string" ? dividerBefore : undefined}
      />
    );

  const row = (option: string) => (
    <OptionRow
      key={option}
      option={option}
      index={places.get(option) ?? 0}
      total={matches.length}
      divider={dividers.has(option)}
      unavailable={unavailable?.has(option) ?? false}
      description={descriptions?.get(option)}
      texts={skillTexts?.get(option)}
      detail={matchDetails?.get(option)}
    />
  );
  return (
    <Tooltip.Provider>
      <Combobox.Root<string>
        items={items}
        filteredItems={filteredItems}
        value={null}
        inputValue={value}
        disabled={disabled}
        onInputValueChange={(next, details) => {
          const result = pickerValueAfterInputEvent(value, next, details.reason);
          if (result !== value) {
            setShowAll(false);
            setRowCount(FIRST_ROWS);
            if (popup.current) popup.current.scrollTop = 0;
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
        onItemHighlighted={(item, { index }) => {
          highlighted.current = item;
          // The arrow keys can reach the end of the loaded rows without a scroll event.
          if (index >= rows.length - ROWS_AHEAD) showMore();
        }}
        onOpenChange={(open, details) => {
          if (open && details.reason !== "input-change") setShowAll(true);
          if (!open) {
            setShowAll(false);
            setRowCount(FIRST_ROWS);
            highlighted.current = undefined;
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
              if (event.key === "Enter" && !event.nativeEvent.isComposing && highlighted.current === undefined && onEnter) {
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
            <Combobox.Popup
              ref={popup}
              className={menuPopupClass}
              onScroll={(event) => {
                if (isNearEnd(event.currentTarget)) showMore();
              }}
            >
              {note !== undefined && (
                <p className="px-3 py-2 text-sm text-warning [overflow-wrap:anywhere]">{note}</p>
              )}
              <Combobox.Empty>
                <span className="block px-3 py-2 text-sm text-muted-foreground">No matching choices.</span>
              </Combobox.Empty>
              <Combobox.List>
                {groups === undefined
                  ? row
                  : (group: MenuGroup) => (
                      <OptionGroup key={group.name} group={group} text={groupTexts?.get(group.name)}>
                        {row}
                      </OptionGroup>
                    )}
              </Combobox.List>
            </Combobox.Popup>
          </Combobox.Positioner>
        </Combobox.Portal>
      </Combobox.Root>
    </Tooltip.Provider>
  );
}
