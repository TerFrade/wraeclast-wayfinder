// The tab "Tree" of the sample guide. The code, the data and the pictures of the tree load when the player opens the tab.
import { TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import type { TreeData } from "../../data/src/tree/schema.js";
import type { GuideState } from "./planner-actions.js";
import { Notice } from "./ui.js";

type TreeView = typeof import("./tree-view.js").TreeView;
export type TreeState = { status: "loading" } | { status: "failed" } | { status: "ready"; TreeView: TreeView; data: TreeData };

/** Each problem gives "failed", so that the other tabs of the page still work. */
export async function loadTree(loadCode: () => Promise<{ TreeView: TreeView; loadTreeData: () => Promise<TreeData> }> = () => import("./tree-view.js")): Promise<TreeState> {
  try {
    const { TreeView, loadTreeData } = await loadCode();
    return { status: "ready", TreeView, data: await loadTreeData() };
  } catch {
    return { status: "failed" };
  }
}

/** The loaded tree stays while the page is open. */
let loaded: TreeState = { status: "loading" };

interface TreeTabProps {
  sampleClass: string;
  tree: GuideState["tree"];
  onChange: (tree: GuideState["tree"]) => void;
}

export function TreeTabContent({ state, ...props }: TreeTabProps & { state: TreeState }) {
  if (state.status === "ready") return <state.TreeView data={state.data} {...props} />;
  if (state.status === "loading") return <p role="status" className="text-sm text-muted-foreground">The passive tree loads.</p>;
  return (
    <Notice tone="danger" role="alert">
      <TriangleAlert className="size-5 shrink-0" aria-hidden="true" />
      <p className="min-w-0 text-sm">The passive tree did not load. Load the page again. The other parts of the guide still work.</p>
    </Notice>
  );
}

export function TreeTab(props: TreeTabProps) {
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
    // One load for each time that the tab opens.
  }, []);
  return <TreeTabContent state={state} {...props} />;
}
