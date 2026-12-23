import { Check, ChevronDown, Minus, Plus, TriangleAlert } from "lucide-react";
import { useEffect, useRef, type MouseEvent, type ReactNode, type RefObject } from "react";
import { preferenceMatchLabels, TEXT_MATCH_NOTE } from "./additional-skills.js";
import type { PreviewResult } from "./feedback.js";
import { Field, focusNear } from "./form-parts.js";
import { MechanicChip, MechanicName, SkillName } from "./info-box.js";
import { lostFocus, onSingleClick } from "./press.js";
import { ChoiceSelect } from "./select-controls.js";
import {
  focusAfterRow,
  focusIsStuck,
  groupPage,
  groupSummary,
  listTitle,
  needsText,
  rowWarnings,
  SOURCE_FILTERS,
  SOURCE_NAME,
  type AscendancySkill,
  type ListedSkill,
  type NextFocus,
  type RowPlace,
  type SkillGroup,
  type SkillList,
} from "./skill-list.js";
import { SUGGESTION_STEP, type RuleEffect } from "./suggestions.js";
import { Badge, Button, Card, Disclosure } from "./ui.js";
import { VIEW_HEADING_ID, type PlannerList } from "./use-planner.js";

export const disclosureHeader =
  "flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-sm py-3 font-semibold text-foreground [&::-webkit-details-marker]:hidden";

const MAX_CHIPS = 4;

/** Says that the last skill is in the build. The region is always on the page, so that a screen reader reads a new text. */
export function AddedMessage({ list }: { list: PlannerList }) {
  const { added } = list;
  // The button of the row already shows "Added". Its text is only for a screen reader, until a conflict hides the row.
  const visible = added !== undefined && list.hidden;
  return (
    <div role="status" className={visible ? "flex flex-wrap items-center gap-3 text-sm text-success" : "sr-only"}>
      {added !== undefined && (
        <>
          <span className="flex min-w-0 items-start gap-2">
            <Check className="size-4 shrink-0 translate-y-0.5" aria-hidden="true" />
            <span className="min-w-0">{added.label} is in your build.</span>
          </span>
          {visible && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                list.remove(added.id);
                focusNear(VIEW_HEADING_ID);
              }}
            >
              Undo
            </Button>
          )}
        </>
      )}
    </div>
  );
}

const LIST_HEADING_ID = "list-heading";
const LIST_CONTENT_ID = "list-content";

function focusInList(next: NextFocus) {
  if (next.kind === "heading") return document.getElementById(LIST_HEADING_ID)?.focus();
  if (next.kind === "group") return document.getElementById(`group-${next.group}-heading`)?.focus();
  const row = document.querySelector(`#group-${next.group} > ul`)?.children[next.index];
  // "Add" is disabled for a skill of a different ascendancy. The name can have the focus.
  const button = row?.querySelector<HTMLButtonElement>("button[data-variant]:enabled") ?? row?.querySelector("button");
  button?.focus();
}

/** The button that the player pressed last, and its place in the list. */
interface Pressed {
  button: HTMLButtonElement;
  place: RowPlace | "list";
}

function SkillRow({
  skill: { id, label, source, matches, score, added, reason, unavailable, warnings },
  list,
  onRemove,
}: {
  skill: Omit<AscendancySkill, "reason"> & {
    /** A line below the name, for example "Needs Blood Mage". */
    reason: string | null;
    /** The player cannot add the skill. */
    unavailable: boolean;
  };
  list: PlannerList;
  /** For a row that can go away with the skill. */
  onRemove?: (button: HTMLButtonElement) => void;
}) {
  const chips = preferenceMatchLabels(matches);
  const more = chips.length - MAX_CHIPS;
  const worksWell = list.worksWellLabel(id);
  // The row stays when the player removes a skill that the player cannot add again. Its button is then disabled.
  const removed = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    const button = removed.current;
    removed.current = null;
    if (focusIsStuck(button)) button?.closest("li")?.querySelector("button")?.focus();
  });
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md bg-muted px-4 py-3">
      <div className="min-w-0 flex-1 basis-48 space-y-1">
        <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <SkillName id={id} name={label} />
          <span className="text-[13px] text-muted-foreground">{SOURCE_NAME[source]}</span>
        </p>
        {reason !== null && <p className="text-[13px] text-foreground-soft">{reason}</p>}
        {(worksWell !== undefined || chips.length > 0) && (
          <p className="flex flex-wrap gap-2">
            {worksWell !== undefined && <Badge tone="accent">{worksWell}</Badge>}
            {chips.length > 0 && <span className="sr-only">Matched preferences: </span>}
            {chips.slice(0, MAX_CHIPS).map((chip) => (
              <span key={chip.label} className="rounded-sm bg-card px-2 py-0.5 text-[13px] text-foreground-soft">
                {chip.shortLabel}
              </span>
            ))}
            {more > 0 && <span className="px-1 py-0.5 text-[13px] text-muted-foreground">+{more} more</span>}
          </p>
        )}
        {warnings.map((warning) => (
          <RowWarning key={warning}>{warning}</RowWarning>
        ))}
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-3">
        {score !== null && (
          <span className="text-[13px] font-semibold tabular-nums text-secondary-foreground">Score {score}</span>
        )}
        <Button
          type="button"
          variant={added ? "secondary" : "outline"}
          disabled={unavailable}
          aria-label={added ? `Added: ${label}. Remove it.` : `Add ${label}`}
          onClick={onSingleClick(({ currentTarget }: MouseEvent<HTMLButtonElement>) => {
            if (!added) return list.add({ id, label });
            removed.current = currentTarget;
            onRemove?.(currentTarget);
            list.remove(id);
          })}
        >
          {added ? <Check className="size-4" aria-hidden="true" /> : <Plus className="size-4" aria-hidden="true" />}
          {added ? "Added" : "Add"}
        </Button>
      </div>
    </li>
  );
}

export const RowWarning = ({ children }: { children: ReactNode }) => (
  <p className="flex items-start gap-2 text-[13px] text-warning">
    <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
    <span className="min-w-0">{children}</span>
  </p>
);

/** The skills of the selected ascendancy. They are always there, also without a match and with each filter. */
export function AscendancySkills({ list }: { list: PlannerList }) {
  if (list.ascendancy === undefined) return null;
  const { title, skills } = list.ascendancy;
  return (
    <section aria-labelledby="ascendancy-skills">
      <Card className="space-y-4">
        <div className="space-y-2">
          <h3 id="ascendancy-skills" className="font-display text-[22px] leading-7">
            {title}
          </h3>
          <p className="text-[13px] text-muted-foreground">
            They are always here, also when they do not match what you like or your filters.
          </p>
        </div>
        <ul aria-labelledby="ascendancy-skills" className="space-y-2">
          {skills.map((skill) => (
            <SkillRow key={skill.id} skill={{ ...skill, unavailable: skill.reason !== null }} list={list} />
          ))}
        </ul>
      </Card>
    </section>
  );
}

/** A skill of the list, as the row shows it. */
function listRow({ id, label, row, added, source, needs }: ListedSkill, { result, content }: PlannerList) {
  return {
    id,
    label,
    source,
    matches: row.matches,
    score: content?.mechanics.length === 0 ? null : row.score,
    added,
    reason: needs.length > 0 ? needsText(needs) : null,
    unavailable: needs.length > 0 && !added,
    warnings: result === undefined ? [] : rowWarnings(result, row),
  };
}

/** "Show more" keeps the focus. When it goes away, the focus moves to the first new row. The button sets firstNew. */
export function useNewRowFocus(shown: number, total: number) {
  const rows = useRef<HTMLUListElement>(null);
  const firstNew = useRef<number | null>(null);
  useEffect(() => {
    const index = firstNew.current;
    firstNew.current = null;
    if (index !== null && shown === total) rows.current?.children[index]?.querySelector("button")?.focus();
  }, [shown, total]);
  return { rows, firstNew };
}

function Group({
  group,
  list,
  pressed,
}: {
  group: SkillGroup;
  list: PlannerList;
  pressed: RefObject<Pressed | null>;
}) {
  const { id, title, skills, openAtStart } = group;
  const open = list.open[id] ?? openAtStart;
  const page = groupPage(group, list.limits[id]);
  const shown = page.skills.length;
  const { rows, firstNew } = useNewRowFocus(shown, skills.length);
  return (
    <section className="space-y-2">
      <h4>
        <button
          id={`group-${id}-heading`}
          type="button"
          aria-expanded={open}
          aria-controls={`group-${id}`}
          onClick={() => list.setGroupOpen(id, !open)}
          className="flex min-h-12 w-full cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 rounded-sm py-2 text-left"
        >
          <ChevronDown
            className={`size-4 shrink-0 text-muted-foreground ${open ? "" : "-rotate-90"}`}
            aria-hidden="true"
          />
          <span className="font-semibold text-foreground">{title}</span>
          <span className="text-[13px] tabular-nums text-muted-foreground">{groupSummary(group)}</span>
        </button>
      </h4>
      <div id={`group-${id}`} hidden={!open} className="space-y-3">
        {open && (
          <>
            <ul ref={rows} aria-label={title} className="space-y-2">
              {page.skills.map((skill, index) => (
                <SkillRow
                  key={skill.id}
                  skill={listRow(skill, list)}
                  list={list}
                  onRemove={(button) => {
                    pressed.current = { button, place: { group: id, index } };
                  }}
                />
              ))}
            </ul>
            {(page.left !== undefined || list.limits[id] !== undefined) && (
              <p role="status" className="text-[13px] tabular-nums text-muted-foreground">
                Showing {shown} of {skills.length} skills.{page.left && ` ${page.left.text}`}
              </p>
            )}
            {page.left && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  firstNew.current = shown;
                  list.showMore(id);
                }}
              >
                Show {Math.min(page.left.count, SUGGESTION_STEP)} more
              </Button>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function Filters({ content, list }: { content: SkillList; list: PlannerList }) {
  return (
    <div className="space-y-4">
      {content.mechanics.length > 0 && (
        <div role="group" aria-labelledby="mechanic-filter" className="space-y-2">
          <p id="mechanic-filter" className="text-sm font-medium">
            Show only skills with
          </p>
          <div className="flex flex-wrap gap-2">
            {content.mechanics.map(({ name, count, selected }) => (
              <MechanicChip
                key={name}
                name={name}
                selected={selected}
                onClick={() => list.toggleMechanic(name)}
                icon={selected && <Check size={14} aria-hidden="true" />}
                count={count}
              />
            ))}
          </div>
        </div>
      )}
      <Field label="Where it comes from" id="source-filter">
        <ChoiceSelect
          id="source-filter"
          value={list.source}
          options={content.sources.map(({ source, label, count }) => ({ value: source, label: `${label} (${count})` }))}
          onChange={(value) => {
            const chosen = SOURCE_FILTERS.find(({ source }) => source === value);
            if (chosen) list.chooseSource(chosen.source);
          }}
        />
      </Field>
    </div>
  );
}

/** One line for each "Must" and "Never use". */
function RuleEffects({ effects }: { effects: readonly RuleEffect[] }) {
  if (effects.length === 0) return null;
  return (
    <ul aria-label="Effect of Must and Never use" className="space-y-1">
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
                  <p>
                    {withoutTag.map((item) => (item.count === 1 ? item.name : `${item.name} (${item.count})`)).join(", ")}
                  </p>
                </details>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** The snapshot and the counts, closed. */
function PreviewDetails({
  ranking: { weapon, snapshot },
  content: { hasList, total },
}: {
  ranking: PreviewResult["ranking"];
  content: SkillList;
}) {
  return (
    <Disclosure>
      <summary className={disclosureHeader}>
        <ChevronDown
          className="size-4 shrink-0 -rotate-90 text-muted-foreground group-open:rotate-0"
          aria-hidden="true"
        />
        Preview details
      </summary>
      <div className="space-y-2 pb-4 pl-7 text-[13px] tabular-nums text-muted-foreground">
        {hasList && <p>The list has {total} skills with the current filters.</p>}
        {hasList && weapon.applied && (
          <p>
            Weapon compatibility: {weapon.usable} usable, {weapon.notUsable} not usable, {weapon.unknown} unknown.
          </p>
        )}
        {weapon.equipmentPair?.source && <p>Off-hand evidence: {weapon.equipmentPair.source}.</p>}
        <p>
          The preview checks recorded ascendancy sources. Full skill compatibility is part of build validation, which
          comes later.
        </p>
        <p>
          Data patch {snapshot.patch}
          {snapshot.hasUnverifiedPatch && (
            <Badge tone="warning" className="ml-2">
              <TriangleAlert className="size-4" aria-hidden="true" />
              UNVERIFIED PATCH
            </Badge>
          )}
        </p>
        <p>Snapshot {snapshot.snapshotId}</p>
      </div>
    </Disclosure>
  );
}

/** The list of skills with its filters, its groups and the lines about the skills that it leaves out. */
export function Preview({ list }: { list: PlannerList }) {
  const { content, result, leftOut } = list;
  // Only for an action that can remove its own button.
  const pressed = useRef<Pressed | null>(null);
  useEffect(() => {
    const last = pressed.current;
    pressed.current = null;
    if (last === null || content === undefined || !lostFocus(last.button)) return;
    const { place } = last;
    focusInList(place === "list" ? { kind: "heading" } : focusAfterRow(content.groups, list, place));
  });
  if (content === undefined || result === undefined || leftOut === undefined) return null;
  const { title, total, scored } = listTitle(content);
  const { hasList, otherAscendancies: others } = content;
  const heading = content.message === undefined ? title : "No skills to show";
  // Without a list there is nothing to open, so the page shows the reason.
  const open = list.isOpen || !hasList;
  const isFiltered = list.source !== "all" || content.mechanics.some(({ selected }) => selected);
  return (
    <Card className={open ? "space-y-6" : undefined}>
      <div className="space-y-2">
        <h3 className="font-display text-[22px] leading-7">
          {hasList ? (
            <button
              id={LIST_HEADING_ID}
              type="button"
              aria-expanded={open}
              aria-controls={LIST_CONTENT_ID}
              onClick={() => list.setOpen(!open)}
              className="flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-sm text-left"
            >
              <ChevronDown
                className={`size-4 shrink-0 text-muted-foreground ${open ? "" : "-rotate-90"}`}
                aria-hidden="true"
              />
              <span className="min-w-0">{heading}</span>
            </button>
          ) : (
            <span id={LIST_HEADING_ID} tabIndex={-1}>
              {heading}
            </span>
          )}
        </h3>
        {content.message !== undefined && <p className="text-sm text-foreground-soft">{content.message}</p>}
        {!open && isFiltered && (
          <p className="text-[13px] text-muted-foreground">Filters are on. Open the list to change them.</p>
        )}
        {open && content.message === undefined && (
          <div className="space-y-1 text-[13px] text-muted-foreground">
            <p className="text-foreground-soft">
              {total}
              {scored && " The score adds the points of your preferences. It shows how well a skill matches, not how strong it is."}
            </p>
            <p>
              {scored
                ? "High gives 4 points, Medium gives 2 and Low gives 1. Skills with the same score are in alphabetical order."
                : "They are in alphabetical order and have no score. Add a preference to score them."}
              {content.hasTextMatch && ` ${TEXT_MATCH_NOTE}`}
            </p>
            {content.noFullMatch && <p>{content.noFullMatch}</p>}
          </div>
        )}
        {content.unscored.length > 0 && (
          <ul aria-label="Preferences that give no points" className="space-y-1">
            {content.unscored.map(({ name, reason }) => (
              <li key={name}>
                <RowWarning>
                  <MechanicName name={name} /> gives no points. {reason}
                </RowWarning>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div id={LIST_CONTENT_ID} hidden={!open} className="space-y-6">
        {open && (
          <>
            {hasList && <Filters content={content} list={list} />}
            {content.groups.length > 0 && (
              <div className="space-y-4">
                {content.groups.map((group) => (
                  <Group key={group.id} group={group} list={list} pressed={pressed} />
                ))}
              </div>
            )}
            {hasList && (others > 0 || list.showsOtherAscendancies) && (
              <Button
                type="button"
                variant="outline"
                className="h-auto max-w-full whitespace-normal"
                onClick={({ currentTarget }) => {
                  pressed.current = { button: currentTarget, place: "list" };
                  list.toggleOtherAscendancies();
                }}
              >
                {list.showsOtherAscendancies
                  ? "Hide skills of other ascendancies"
                  : `Show ${others} ${others === 1 ? "skill" : "skills"} of other ascendancies`}
              </Button>
            )}
            {((hasList && leftOut.equipment !== undefined) || leftOut.rules.length > 0) && (
              <div className="space-y-2 text-[13px] text-muted-foreground">
                {hasList && leftOut.equipment && <p>{leftOut.equipment.text}</p>}
                <RuleEffects effects={leftOut.rules} />
              </div>
            )}
            <PreviewDetails ranking={result.ranking} content={content} />
          </>
        )}
      </div>
    </Card>
  );
}
