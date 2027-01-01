// Step 3, "Tree". The code, the data and the pictures of the tree load when the player opens the step.
import { TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import type { TreeFiles, TreeView as View } from "./tree-view.js";
import { Notice } from "./ui.js";
import { VIEW_HEADING_ID, type PlannerTree } from "./use-planner.js";

type TreeView = typeof View;
export type TreeState = { status: "loading" } | { status: "failed" } | { status: "ready"; TreeView: TreeView; files: TreeFiles };

/** Each problem gives "failed", so that the other steps of the page still work. */
export async function loadTree(loadCode: () => Promise<{ TreeView: TreeView; loadTreeFiles: () => Promise<TreeFiles> }> = () => import("./tree-view.js")): Promise<TreeState> {
  try {
    const { TreeView, loadTreeFiles } = await loadCode();
    return { status: "ready", TreeView, files: await loadTreeFiles() };
  } catch {
    return { status: "failed" };
  }
}

/** The loaded tree stays while the page is open. */
let loaded: TreeState = { status: "loading" };

export const TreeFailed = () => (
  <Notice tone="danger" role="alert">
    <TriangleAlert className="size-5 shrink-0" aria-hidden="true" />
    <p className="min-w-0 text-sm">The passive tree did not load. Load the page again. The other steps still work.</p>
  </Notice>
);

export function TreeContent({ state, tree }: { state: TreeState; tree: PlannerTree }) {
  if (state.status === "ready") return <state.TreeView files={state.files} planner={tree} />;
  if (state.status === "loading") return <p role="status" className="text-sm text-muted-foreground">The passive tree loads.</p>;
  return <TreeFailed />;
}

function LoadedTree({ tree }: { tree: PlannerTree }) {
  const [state, setState] = useState(loaded);
  useEffect(() => {
    if (state.status === "ready") return;
    let active = true;
    void loadTree().then((result) => {
      if (result.status === "ready") loaded = result;
      if (active) setState(result);
    });
    return () => {
      active = false;
    };
    // One load for each time that the step opens.
  }, []);
  return <TreeContent state={state} tree={tree} />;
}

/** The passive tree of the player's class, or the tree that all classes share while no class is selected. */
export function TreeStep({ tree }: { tree: PlannerTree }) {
  return (
    <section aria-labelledby={VIEW_HEADING_ID} className="min-w-0 space-y-6 [overflow-wrap:anywhere]">
      <div className="space-y-2">
        <h2 id={VIEW_HEADING_ID} tabIndex={-1} className="font-display text-2xl font-semibold">
          Your passive tree
        </h2>
        <p className="text-sm text-foreground-soft">This step shows which nodes work for your build, and why. It shows no strength of a node and no route yet.</p>
      </div>
      <LoadedTree tree={tree} />
    </section>
  );
}
