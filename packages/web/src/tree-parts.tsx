// The search and the node information of the passive tree. The game text comes from the page file, and the answers come from match.ts.
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import type { LineAnswer, TreeMatch, WayGroup } from "../../data/src/tree/match.js";
import type { SharedTree, TreeNode } from "../../data/src/tree/tree.js";
import { canLock } from "./tree-answers.js";
import { AnswerBadge, MoreWays, SUBJECT_NAMES, WayGroups } from "./tree-build-parts.js";
import { Part, titleClass } from "./info-box.js";
import { kindName, lockText, optionsOf, variantsOf, type TreeResult } from "./tree-nodes.js";
import { Badge, Button, Input } from "./ui.js";

/** One line of a node: its game text, its answer, the reason and what is necessary. "more": the other ways for its condition. */
function Line({ line, more, onShow }: { line: LineAnswer; more: readonly WayGroup[]; onShow: (place: number) => void }) {
  const { text, answer, reason, subjects, groups, helps, warning } = line;
  return (
    <li className="space-y-1">
      <p className="whitespace-pre-line text-foreground">{text}</p>
      <p>
        <AnswerBadge answer={answer} /> {reason}
        {helps !== undefined && ` It helps against ${helps}.`}
      </p>
      {subjects.length > 0 && <p className="text-muted-foreground">It is for: {subjects.map((subject) => SUBJECT_NAMES[subject]).join(", ")}</p>}
      <WayGroups groups={groups} onShow={onShow} />
      <MoreWays groups={more} onShow={onShow} />
      {warning !== undefined && <p className="text-warning">Warning: {warning}</p>}
    </li>
  );
}

function Lines({ lines, match, isOpen, onShow }: { lines: readonly string[] } & Pick<NodeInfoProps, "match" | "isOpen" | "onShow">) {
  // Only the open information shows more ways, so a hover does not calculate them.
  const more = useMemo(() => lines.map((text) => (isOpen ? match.moreWays.line(text) : [])), [lines, match, isOpen]);
  return (
    <ul className="space-y-3">
      {lines.map((text, index) => (
        <Line key={index} line={match.line(text)} more={more[index]!} onShow={onShow} />
      ))}
    </ul>
  );
}

interface NodeInfoProps {
  tree: SharedTree;
  node: TreeNode;
  match: Pick<TreeMatch, "line" | "moreWays">;
  /** The IDs of the locks. */
  locks: ReadonlySet<number>;
  /** The player can use the controls in the information. The information of a hover has no controls. */
  isOpen: boolean;
  onLock: (node: TreeNode) => void;
  /** Shows a node that is a way. */
  onShow: (place: number) => void;
}

/** A place where at least one class has a different node, on the tree without a class (decision 24). It shows each node with its classes, and it selects none. */
function ClassPlace({ tree, node, match, locks, isOpen, onShow }: Pick<NodeInfoProps, "tree" | "node" | "match" | "locks" | "isOpen" | "onShow">) {
  const variants = variantsOf(node);
  const isLock = variants.some(({ kind }) => canLock({ kind }));
  return (
    <>
      <h3 className={titleClass}>{node.name}</h3>
      <p>{kindName(tree, node)}</p>
      <p className="text-warning">
        {variants.length === 1 ? "The classes have different nodes at this place, but the text is the same." : "The classes have different nodes at this place. It has a mark only if the answer is the same for each class."}
        {isLock && " Select a class to lock its node."}
      </p>
      {variants.map(({ name, stats, contentIds, classes }) => (
        <Part key={contentIds[0]} title={variants.length === 1 ? "All classes" : classes.join(", ")}>
          <p className="font-semibold text-foreground">
            {name}
            {contentIds.some((id) => locks.has(id)) && <Badge tone="accent" className="ml-2">Your lock</Badge>}
          </p>
          <Lines lines={stats} match={match} isOpen={isOpen} onShow={onShow} />
        </Part>
      ))}
    </>
  );
}

export function NodeInfo({ tree, node, match, locks, isOpen, onLock, onShow }: NodeInfoProps) {
  if (node.classNodes !== undefined) return <ClassPlace tree={tree} node={node} match={match} locks={locks} isOpen={isOpen} onShow={onShow} />;
  const isLocked = locks.has(node.contentId);
  const lock = lockText(tree, node);
  const options = optionsOf(tree, node);
  let control: ReactNode = null;
  if (canLock(node)) {
    control = isOpen ? (
      <Button variant="secondary" className="min-h-8 px-3 py-1" onClick={() => onLock(node)}>
        {isLocked ? "Remove the lock" : "Lock this node"}
      </Button>
    ) : (
      <p className="text-muted-foreground">{isLocked ? "Click to remove the lock." : "Click to lock this node."}</p>
    );
  } else if (isOpen) control = <p className="text-muted-foreground">You can lock only a notable or a keystone.</p>;
  return (
    <>
      <h3 className={titleClass}>{node.name}</h3>
      <p>
        {kindName(tree, node)}
        {isLocked && <Badge tone="accent" className="ml-2">Your lock</Badge>}
      </p>
      {control}
      {node.stats.length > 0 && <Lines lines={node.stats} match={match} isOpen={isOpen} onShow={onShow} />}
      {node.stats.length + options.length === 0 && <p>The data has no game text for this node.</p>}
      {options.length > 0 && (
        <Part title="Options">
          <ul className="space-y-3">
            {options.map(({ id, name, stats }) => (
              <li key={id}>
                <p className="font-semibold text-foreground">{name}</p>
                <Lines lines={stats} match={match} isOpen={isOpen} onShow={onShow} />
              </li>
            ))}
          </ul>
        </Part>
      )}
      {lock !== undefined && (
        <Part title="Needs a different node first">
          <p>{lock}</p>
        </Part>
      )}
    </>
  );
}

/** The text for the number of results. It is empty while the field is empty. */
export function resultText(results: readonly TreeResult[] | undefined): string {
  if (results === undefined) return "";
  if (results.length === 0) return "No node has this text.";
  return `${results.length} ${results.length === 1 ? "node" : "nodes"} found`;
}

/** The field of the search. The status is always on the page, because a screen reader does not read a new region. */
// The browser gives the focus again when the player comes back to its window. relatedTarget is then null, and a list that the player hid must stay hidden.
export function SearchField({ id, inputRef, text, results, onText, onOpen }: { id: string; inputRef?: Ref<HTMLInputElement>; text: string; results: readonly TreeResult[] | undefined; onText: (text: string) => void; onOpen: () => void }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="sr-only">Search the tree</label>
      <Input id={id} ref={inputRef} value={text} placeholder="Search nodes by name or game text" autoComplete="off" onChange={(event) => onText(event.target.value)} onFocus={({ relatedTarget }) => { if (relatedTarget !== null) onOpen(); }} onClick={onOpen} />
      <p role="status" className="sr-only">{resultText(results)}</p>
    </div>
  );
}

/** A longer list would make the page slow. */
export const LIST_STEP = 100;

interface ResultListProps {
  tree: SharedTree;
  results: readonly TreeResult[];
  /** The ID of the selected node. */
  selected: number | undefined;
  onSelect: (node: TreeNode) => void;
  onClose: () => void;
}

/** The results over the tree. It is a child of the bar, so its place is below the bar. */
export function ResultList({ tree, results, selected, onSelect, onClose }: ResultListProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLLIElement>(null);
  const [count, setCount] = useState(() => Math.max(LIST_STEP, Math.ceil((results.findIndex(({ node }) => node.id === selected) + 1) / LIST_STEP) * LIST_STEP));
  const rest = results.length - count;
  // The list opens again at the selected node.
  useLayoutEffect(() => {
    const [list, row] = [listRef.current!, rowRef.current];
    if (row !== null) list.scrollTop = row.offsetTop - list.clientHeight / 2;
  }, []);
  return (
    <div
      ref={listRef}
      data-tree-list
      className="absolute top-full left-2 z-20 mt-2 max-h-[min(26rem,40dvh)] w-[22rem] max-w-[calc(100%-1rem)] overflow-y-auto overscroll-contain rounded-lg bg-popover text-popover-foreground shadow-popover"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 bg-popover py-1 pr-1 pl-4">
        <p aria-hidden="true" className="text-[13px] text-foreground-soft">{resultText(results)}</p>
        <Button variant="ghost" className="min-h-8 px-2 py-1 text-[13px]" onClick={onClose}>Hide list</Button>
      </div>
      {results.length > 0 && (
        <ul aria-label="Nodes found" className="p-1 pt-0">
          {results.slice(0, count).map(({ node, text }) => {
            const isSelected = node.id === selected;
            return (
              <li key={node.id} ref={isSelected ? rowRef : undefined}>
                <button
                  type="button"
                  aria-current={isSelected || undefined}
                  className={`w-full cursor-pointer rounded-sm border-l-4 px-2 py-2 text-left text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring ${isSelected ? "border-warning bg-accent" : "border-transparent hover:bg-muted-hover"}`}
                  onClick={() => onSelect(node)}
                >
                  <span className="font-semibold text-foreground">{node.name}</span>{" "}
                  <span className="text-[13px] text-muted-foreground">
                    {kindName(tree, node)}
                    {node.lock !== undefined && ", needs a different node first"}
                  </span>
                  {text !== undefined && <span className="block text-[13px] whitespace-pre-line text-foreground-soft">{text}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {rest > 0 && (
        <Button variant="ghost" className="w-full" onClick={() => setCount(count + LIST_STEP)}>
          Show {Math.min(rest, LIST_STEP)} more
        </Button>
      )}
    </div>
  );
}
