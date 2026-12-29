// The search and the node information of the passive tree. The game text comes from the page file.
import { useLayoutEffect, useRef, useState, type Ref } from "react";
import type { PassiveTree, TreeNode } from "../../data/src/tree/tree.js";
import { Part, titleClass } from "./info-box.js";
import { kindName, lockText, optionsOf, type TreeResult } from "./tree-nodes.js";
import { Button, Input } from "./ui.js";

const Lines = ({ lines }: { lines: readonly string[] }) => (
  <ul className="space-y-1 whitespace-pre-line">
    {lines.map((line, index) => (
      <li key={index}>{line}</li>
    ))}
  </ul>
);

export function NodeInfo({ tree, node }: { tree: PassiveTree; node: TreeNode }) {
  const lock = lockText(tree, node);
  const options = optionsOf(tree, node);
  return (
    <>
      <h3 className={titleClass}>{node.name}</h3>
      <p>{kindName(tree, node)}</p>
      {node.stats.length > 0 && <div className="text-foreground"><Lines lines={node.stats} /></div>}
      {node.stats.length + options.length === 0 && <p>The data has no game text for this node.</p>}
      {options.length > 0 && (
        <Part title="Options">
          <ul className="space-y-2">
            {options.map(({ id, name, stats }) => (
              <li key={id}>
                <p className="font-semibold text-foreground">{name}</p>
                <Lines lines={stats} />
              </li>
            ))}
          </ul>
        </Part>
      )}
      {lock !== undefined && (
        <Part title="Locked">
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
    <div className="col-span-2 min-w-0 md:col-span-1">
      <label htmlFor={id} className="sr-only">Search the tree</label>
      <Input id={id} ref={inputRef} value={text} placeholder="Search nodes by name or game text" autoComplete="off" onChange={(event) => onText(event.target.value)} onFocus={({ relatedTarget }) => { if (relatedTarget !== null) onOpen(); }} onClick={onOpen} />
      <p role="status" className="sr-only">{resultText(results)}</p>
    </div>
  );
}

/** A longer list would make the page slow. */
export const LIST_STEP = 100;

interface ResultListProps {
  tree: PassiveTree;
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
                    {node.lock !== undefined && ", locked"}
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
