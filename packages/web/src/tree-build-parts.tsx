// The parts of step 3 that show the answers for the build: the answer of a line, the ways, the locks, the switches and the menu "Show". They have no rule of their own.
import { Popover } from "@base-ui/react/popover";
import { ChevronDown, Info, TriangleAlert, X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import type { ClassLocks, LockCheck, LockPlace, TreePoints } from "../../data/src/tree/locks.js";
import type { AnswerId, FoundWay, NodeAnswer, Subject, TreeMatch, WayGroup } from "../../data/src/tree/match.js";
import type { TreeWord, WordKind } from "../../data/src/tree/words.js";
import { weaponName } from "../../data/src/rank/weapon-pairs.js";
import { TREE_GROUPS, type TreeGroup } from "./planner-actions.js";
import { needsOfLock, shownAndHidden, type HiddenWords, type WantedState, type WordCounts } from "./tree-answers.js";
import { Badge, Button, Card, Chip, Notice } from "./ui.js";

const ANSWER_NAMES: Readonly<Record<AnswerId, { name: string; tone: "accent" | "warning" | "neutral" }>> = {
  works: { name: "Works", tone: "accent" },
  "works sometimes": { name: "Works with a condition", tone: "warning" },
  possible: { name: "Possible", tone: "warning" },
  "does not work": { name: "Does not work", tone: "neutral" },
  "not known": { name: "Not known", tone: "neutral" },
};

/** null: the build has no main skill, and the line is about skills. */
export function AnswerBadge({ answer }: { answer: AnswerId | null }) {
  const { name, tone } = answer === null ? { name: "No answer yet", tone: "neutral" as const } : ANSWER_NAMES[answer];
  return <Badge tone={tone}>{name}</Badge>;
}

export const SUBJECT_NAMES: Readonly<Record<Subject, string>> = {
  "main skill": "your main skill",
  "additional skill": "an additional skill",
  "main defence": "your main defence",
  "second defence": "your second defence",
  preference: "a preference",
  general: "each build",
};

/** The page shows this many ways of each need. A button shows the others. */
export const WAY_STEP = 5;

/** A name on the page that moves the tree to a node. */
const NodeLink = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
  <button type="button" className="cursor-pointer rounded-sm text-left font-semibold text-foreground underline decoration-dotted underline-offset-4 [overflow-wrap:anywhere]" onClick={onClick}>
    {children}
  </button>
);

export function Ways({ ways, onShow }: { ways: readonly FoundWay[]; onShow: (place: number) => void }) {
  const [isLong, setLong] = useState(false);
  const rest = ways.length - WAY_STEP;
  return (
    <>
      <ul className="list-disc space-y-1 pl-4">
        {(isLong ? ways : ways.slice(0, WAY_STEP)).map(({ kind, text, node, also, preference, inBuild }, index) => (
          <li key={index}>
            {node === undefined ? `${text}.` : <NodeLink onClick={() => onShow(node)}>{text}</NodeLink>}
            {also !== undefined && ` It also needs ${also.join(" and ")}.`}
            {preference !== undefined && ` It fits your preference ${preference}.`}
            {kind === "skill" && !inBuild && <Badge className="ml-2">Needs another skill</Badge>}
          </li>
        ))}
      </ul>
      {rest > 0 && (
        <Button variant="ghost" className="min-h-8 px-2 py-1 text-[13px]" aria-expanded={isLong} onClick={() => setLong(!isLong)}>
          {isLong ? "Show less" : `and ${rest} more`}
        </Button>
      )}
    </>
  );
}

/** what: the thing that has the need. */
export function WayGroups({ groups, onShow, what = "It" }: { groups: readonly WayGroup[]; onShow: (place: number) => void; what?: string }) {
  return (
    <>
      {groups.length > 1 && <p>{groups.length === 2 ? "Both of these are necessary:" : "All of these are necessary:"}</p>}
      {groups.map(({ need, ways, onlyFor }) => (
        <div key={need} className="space-y-1">
          <p>
            {what} needs {need}
            {onlyFor !== undefined && ` (only for ${onlyFor.join(" and ")})`}. Ways:
          </p>
          <Ways ways={ways} onShow={onShow} />
        </div>
      ))}
    </>
  );
}

/** The ways that the build does not have yet, for something that it already has (decision 31). The part starts closed, and it is not on the page without a way. */
export function MoreWays({ groups, onShow }: { groups: readonly WayGroup[]; onShow: (place: number) => void }) {
  if (groups.length === 0) return null;
  return (
    <details>
      <summary className="cursor-pointer rounded-sm font-semibold text-foreground">More ways</summary>
      <div className="space-y-2 pt-1">
        <p>The build already has a way. It does not have these ways yet.</p>
        {groups.map(({ need, ways }) => (
          <div key={need} className="space-y-1">
            <p>Ways to get {need}:</p>
            <Ways ways={ways} onShow={onShow} />
          </div>
        ))}
      </div>
    </details>
  );
}

const count = (value: number): string => value.toLocaleString("en-US");

/** The switches show or hide the marks of a group. counts is undefined until each node has an answer. */
export function GroupSwitches({ counts, hidden, onToggle }: { counts: Readonly<Record<TreeGroup, number>> | undefined; hidden: readonly TreeGroup[]; onToggle: (group: TreeGroup) => void }) {
  return (
    <div role="group" aria-label="Nodes with a mark" className="flex flex-wrap items-center gap-2">
      {TREE_GROUPS.map((group) => (
        <Chip key={group} selected={!hidden.includes(group)} className="cursor-pointer" onClick={() => onToggle(group)}>
          {ANSWER_NAMES[group].name}
          <span className="tabular-nums">{counts === undefined ? "…" : count(counts[group])}</span>
        </Chip>
      ))}
    </div>
  );
}

const WORD_TITLES: Readonly<Record<WordKind, string>> = {
  "main skill": "Main skill",
  "additional skill": "Additional skills",
  defence: "Defences",
  preference: "Preferences",
  tag: "Tags of your skills",
  general: "Other",
};

interface ShowWordsProps {
  /** In the order of the menu. */
  words: readonly TreeWord[];
  /** The selected preferences that have no word. */
  missing: readonly string[];
  /** The IDs of the words that show their nodes. */
  on: ReadonlySet<string>;
  /** The number of nodes of each word. undefined until each node has an answer. */
  counts: WordCounts | undefined;
  /** The groups that a switch hides. */
  hidden: readonly TreeGroup[];
  /** null: back to the words of the start. */
  onSwitch: (change: Readonly<Record<string, boolean>> | null) => void;
}

/** The content of the menu "Show" (decision 25). */
export function ShowWords({ words, missing, on, counts, hidden, onSwitch }: ShowWordsProps) {
  const numbers = (id: string): string => {
    if (counts === undefined) return "…";
    const nodes = shownAndHidden(counts.get(id)!, hidden);
    return nodes.hidden === 0 ? count(nodes.shown) : `${count(nodes.shown)} (${count(nodes.hidden)} hidden)`;
  };
  return (
    <>
      <p>The tree marks the nodes that help a selected word. More than one word marks the nodes of each word.</p>
      {missing.length > 0 && <p>Not in this menu yet: {missing.join(", ")}. The tree can still have nodes for {missing.length === 1 ? "it" : "them"}. Use the search.</p>}
      {[...new Set(words.map(({ kind }) => kind))].map((kind) => (
        <fieldset key={kind}>
          <legend className="font-semibold text-foreground">{WORD_TITLES[kind]}</legend>
          {words.filter((word) => word.kind === kind).map(({ id, name }) => (
            <label key={id} className="flex min-h-8 cursor-pointer items-center gap-2 rounded-sm px-1 hover:bg-muted-hover">
              <input type="checkbox" className="size-4 shrink-0 accent-accent-foreground" checked={on.has(id)} onChange={({ target }) => onSwitch({ [id]: target.checked })} />
              <span className="min-w-0 flex-1">{name}</span>
              <span className="whitespace-nowrap text-muted-foreground tabular-nums">{numbers(id)}</span>
            </label>
          ))}
        </fieldset>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" className="min-h-8 px-3 py-1 text-[13px]" onClick={() => onSwitch(Object.fromEntries(words.map(({ id }) => [id, false])))}>Clear all</Button>
        <Button variant="ghost" className="min-h-8 px-3 py-1 text-[13px]" onClick={() => onSwitch(null)}>Back to the start</Button>
      </div>
    </>
  );
}

export function ShowMenu({ isOpen, onOpen, ...props }: ShowWordsProps & { isOpen: boolean; onOpen: (isOpen: boolean) => void }) {
  return (
    <Popover.Root open={isOpen} onOpenChange={(next) => onOpen(next)}>
      <Popover.Trigger render={<Button variant="secondary" className="min-h-8 px-3 py-1 text-[13px]" />}>
        Show
        <span className="text-muted-foreground tabular-nums">{props.on.size} of {props.words.length}</span>
        <ChevronDown className="size-4" aria-hidden="true" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={6} collisionPadding={8} className="z-[60]">
          <Popover.Popup aria-label="Show nodes for these words" className="max-h-[min(30rem,var(--available-height))] w-[20rem] max-w-[var(--available-width)] space-y-3 overflow-y-auto overscroll-contain rounded-lg bg-popover p-4 text-[13px] text-foreground-soft shadow-popover [overflow-wrap:anywhere]">
            <ShowWords {...props} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** The switches hide each node of a selected word (decision 30). The button turns on only these switches. */
export function HiddenNotice({ found: { words, isAll, groups }, onShow }: { found: HiddenWords; onShow: (groups: readonly TreeGroup[]) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-warning">
      <p className="min-w-0 [overflow-wrap:anywhere]">
        {isAll && "No node has a mark for your build. "}
        The switches hide each node of {words.map(({ name, nodes }) => `${name} (${count(nodes)})`).join(", ")}.
      </p>
      <Button variant="secondary" className="min-h-8 px-3 py-1 text-[13px]" onClick={() => onShow(groups)}>Show them</Button>
    </div>
  );
}

/** The text above the tree while no class is selected (decision 24). places: the number of places where at least one class has a different node. */
export function NoClass({ places, onChoose }: { places: number; onChoose: () => void }) {
  return (
    <Notice>
      <Info className="size-5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 space-y-3 text-sm">
        <p>
          No class is selected. This is the tree that all classes share, without an ascendancy. {places} places have a different node for at least one class, and their information says so. The lists of ways do not name these nodes.
        </p>
        <Button variant="outline" onClick={onChoose}>Choose a class</Button>
      </div>
    </Notice>
  );
}

const cardClass = "space-y-3 text-sm text-foreground-soft [overflow-wrap:anywhere]";
const headingClass = "font-display text-[22px] leading-7 text-foreground";

/** The off-hand that the engine suggests (decision 13). The field of the player changes only with the button. */
export function SuggestedOffHand({ match: { suggestion, set }, onUse }: { match: Pick<TreeMatch, "suggestion" | "set">; onUse: (id: string) => void }) {
  const id = useId();
  if (suggestion === null) return null;
  const { offHand, reason } = suggestion;
  return (
    <section aria-labelledby={id}>
      <Card className={cardClass}>
        <h3 id={id} className={headingClass}>Suggested by the engine</h3>
        <p>
          <span className="font-semibold text-foreground">Off-hand: {offHand === set.main ? "a second" : "a"} {weaponName(offHand)}.</span> {reason} The tree uses this off-hand. Your choices still have an open off-hand.
        </p>
        <Button variant="secondary" onClick={() => onUse(offHand)}>Put it into “Your choices”</Button>
      </Card>
    </section>
  );
}

/** The states that the player named in "Preferences" (decision 11). */
export function WantedStates({ states, onShow }: { states: readonly WantedState[]; onShow: (place: number) => void }) {
  const id = useId();
  if (states.length === 0) return null;
  return (
    <section aria-labelledby={id}>
      <Card className={cardClass}>
        <h3 id={id} className={headingClass}>From your preferences</h3>
        {states.map(({ id: state, name, answer, reason, ways, more }) => (
          <div key={`${name}|${state}`} className="space-y-1">
            <p>
              <span className="font-semibold text-foreground">{name}</span> <AnswerBadge answer={answer} /> {reason}
            </p>
            {ways.length > 0 && (
              <>
                <p>Ways to get it:</p>
                <Ways ways={ways} onShow={onShow} />
              </>
            )}
            <MoreWays groups={more.length === 0 ? [] : [{ need: "it", ways: more }]} onShow={onShow} />
          </div>
        ))}
      </Card>
    </section>
  );
}

const CHECK_NAMES = {
  possible: { name: "Possible", tone: "accent" },
  "not possible": { name: "Not possible", tone: "warning" },
  "not known yet": { name: "Not known yet", tone: "neutral" },
} as const;

const Problem = ({ children }: { children: ReactNode }) => (
  <p className="flex items-start gap-2 text-warning">
    <TriangleAlert className="size-4 shrink-0 translate-y-0.5" aria-hidden="true" />
    <span className="min-w-0">Warning: {children}</span>
  </p>
);

function distanceText({ points, atLeast, of }: NonNullable<LockPlace["distance"]>): string {
  const unit = `${of === "passive" ? "passive" : "ascendancy"} ${points === 1 ? "point" : "points"}`;
  return `${atLeast ? "At least " : ""}${points} ${unit} from the start${of === "passive" ? "" : " of the ascendancy"}`;
}

/** The check of the locks for each class. The page makes one after the other. */
export interface ClassChecks {
  done: readonly ClassLocks[];
  /** The number of classes. */
  all: number;
}

/** Without a class: which classes can have all locks together (decision 24). */
function ClassAnswers({ checks: { done, all }, points }: { checks: ClassChecks; points: TreePoints }) {
  const namesOf = (answer: ClassLocks["answer"]) =>
    done.filter((one) => one.answer === answer).map(({ className, ascendancies }) => (ascendancies.length === 0 ? className : `${className} (only with ${ascendancies.join(" or ")})`));
  const possible = namesOf("possible");
  return (
    <div className="space-y-1">
      <p role="status">
        {done.length < all
          ? "The page checks the locks for each class."
          : possible.length === 0
            ? "The page found no class that can have all of these locks together."
            : `${possible.length} of ${all} classes can have all of these locks together. They fit in the points at level 100: ${points.passive} passive points and ${points.ascendancy} ascendancy points.`}
      </p>
      {([["possible", possible], ["not known yet", namesOf("not known yet")], ["not possible", namesOf("not possible")]] as const).map(([answer, names]) => names.length > 0 && (
        <p key={answer}>
          <Badge tone={CHECK_NAMES[answer].tone}>{CHECK_NAMES[answer].name}</Badge> {names.join(", ")}
        </p>
      ))}
      <p>The engine does not select a class yet.</p>
    </div>
  );
}

interface YourLocksProps {
  locks: readonly { id: number; name: string }[];
  /** The check for the selected class, or the checks of all classes while no class is selected. */
  check: LockCheck | ClassChecks;
  points: TreePoints;
  /** Without a class: the classes that have the node, if not all of them have it. */
  classesOf?: (id: number) => readonly string[] | undefined;
  /** undefined: the tree does not have the node. */
  answerOf: (id: number) => NodeAnswer | undefined;
  onShow: (place: number) => void;
  onRemove: (lock: { id: number; name: string }) => void;
}

/** The list "Your locks" (decisions 12, 15 and 16). */
export function YourLocks({ locks, check: checked, points, answerOf, classesOf, onShow, onRemove }: YourLocksProps) {
  const id = useId();
  const checks = "all" in checked ? checked : undefined;
  const check = "all" in checked ? undefined : checked;
  return (
    <section aria-labelledby={id}>
      <Card className={cardClass}>
        <h3 id={id} className={headingClass}>Your locks</h3>
        <p>The engine must take each locked node. Click a notable or a keystone on the tree to lock it, and click it again to remove the lock. On a touch screen, the first tap only shows the information.</p>
        {locks.length === 0 ? (
          <p>You have no locks yet.</p>
        ) : (
          <>
            {checks !== undefined && <ClassAnswers checks={checks} points={points} />}
            {check !== undefined && <div role="status" className="space-y-1">
              <p>
                All locks together: <Badge tone={CHECK_NAMES[check.answer].tone}>{CHECK_NAMES[check.answer].name}</Badge>
              </p>
              <p>
                {check.answer === "possible"
                  ? `They fit in the points at level 100: ${points.passive} passive points and ${points.ascendancy} ascendancy points.`
                  : check.answer === "not possible"
                    ? "One character cannot have all of these locks. Remove or change a lock."
                    : "The page cannot say yet if one character can have all of these locks."}
              </p>
              {/* A reason about one lock is at its row. */}
              {check.reasons.filter((reason) => reason.locks.length !== 1).map(({ text }) => (
                <Problem key={text}>{text}</Problem>
              ))}
            </div>}
            <ul className="space-y-4">
              {locks.map((lock) => {
                const place = check?.places.find((one) => one.id === lock.id);
                const answer = answerOf(lock.id);
                const classes = classesOf?.(lock.id);
                return (
                  <li key={lock.id} className="space-y-1 border-t border-border pt-3">
                    <div className="flex items-start justify-between gap-3">
                      <p className="min-w-0">
                        {answer === undefined ? <span className="font-semibold text-foreground">{lock.name}</span> : <NodeLink onClick={() => onShow(answer.id)}>{lock.name}</NodeLink>}{" "}
                        {answer !== undefined && <AnswerBadge answer={answer.answer} />}
                      </p>
                      <Button variant="remove" className="size-8 min-h-0 shrink-0 p-0" aria-label={`Remove the lock of ${lock.name}`} onClick={() => onRemove(lock)}>
                        <X className="size-4" aria-hidden="true" />
                      </Button>
                    </div>
                    {place?.distance && <p>{distanceText(place.distance)}</p>}
                    {classes !== undefined && <p>Only these classes have this node: {classes.join(", ")}.</p>}
                    {check === undefined && answer === undefined && <p>This node is not on the tree that all classes share, so it has no answer here.</p>}
                    {check?.reasons.filter((reason) => reason.locks.length === 1 && reason.locks[0] === lock.id).map(({ text }) => (
                      <Problem key={text}>{text}</Problem>
                    ))}
                    {answer !== undefined && needsOfLock(answer).map(({ texts, groups }) => (
                      <div key={texts[0]} className="space-y-1">
                        <p className="whitespace-pre-line text-foreground">{texts.join("\n")}</p>
                        <WayGroups groups={groups} onShow={onShow} what="This lock" />
                      </div>
                    ))}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Card>
    </section>
  );
}

/** What the answers can say now. */
export function NoMainSkill() {
  return (
    <p className="flex items-start gap-2 text-sm">
      <Info className="size-4 shrink-0 translate-y-0.5" aria-hidden="true" />
      <span className="min-w-0">You have no main skill yet. Only the general lines and the defence lines have an answer.</span>
    </p>
  );
}
