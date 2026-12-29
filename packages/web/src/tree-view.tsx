// The passive tree of the tab "Tree". tree-tab.tsx loads this file only when the player opens the tab.
import { Maximize, Minus, Plus, TriangleAlert } from "lucide-react";
import { useCallback, useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type PointerEvent, type ReactNode, type RefObject } from "react";
import { treeDataSchema, type TreeData, type TreePicture } from "../../data/src/tree/schema.js";
import { passiveTree, type PassiveTree, type TreeNode } from "../../data/src/tree/tree.js";
import type { GuideState } from "./planner-actions.js";
import { ChoiceSelect } from "./select-controls.js";
import { areaOf, isCovered, leftSide, limitCamera, moveBy, pinch, resized, showAll, showPosition, smallestZoom, WIDE_VIEW, zoomAt, type TreeArea, type TreeCamera, type ViewSize } from "./tree-camera.js";
import { drawTree, ringArt, selectedReach, treeMarks, treeScene, type TreeMarks, type TreeScene } from "./tree-draw.js";
import { keyAction, nextInput, START_INPUT, wheelFactor, wheelZooms, ZOOM_STEP, type InputEvent, type Point } from "./tree-input.js";
import { boxPlace, nodeAt, playerNodes, radiusOf, REACH, searchNodes, validSelection } from "./tree-nodes.js";
import { NodeInfo, ResultList, SearchField } from "./tree-parts.js";
import { Button, Notice } from "./ui.js";

const FOLDER = `${import.meta.env.BASE_URL}build/`;

/** Loads the data of the tree. It throws when the file is not there, not valid or from an old version. */
export async function loadTreeData(): Promise<TreeData> {
  const response = await fetch(`${FOLDER}tree-data.json`);
  if (!response.ok) throw new Error(`Passive tree request failed (${response.status})`);
  return treeDataSchema.parse(await response.json());
}

async function loadImage(file: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = `${FOLDER}tree/${file}`;
  await image.decode();
  return image;
}

/** A finger on one place for this time shows the information, in ms. The browser opens its menu later. */
const HOLD_TIME = 400;

/** The class and the ascendancy of the tree. They start with the class of the sample and no ascendancy. In a narrow window, only a screen reader reads the labels. */
function TreeSelection({ data, className, ascendancyId, onChange }: { data: TreeData; className: string; ascendancyId: string | null; onChange: (tree: GuideState["tree"]) => void }) {
  const id = useId();
  const ascendancies = data.ascendancies.filter((one) => one.className === className);
  const labelClass = "sr-only text-[13px] text-muted-foreground md:not-sr-only";
  return (
    <>
      <div className="flex min-w-0 items-center gap-2">
        <label htmlFor={`${id}-class`} className={labelClass}>Class</label>
        <ChoiceSelect
          id={`${id}-class`}
          className="md:w-36"
          value={className}
          options={data.classes.map(({ name }) => ({ value: name, label: name }))}
          onChange={(value) => onChange({ className: value, ascendancyId: null })}
        />
      </div>
      <div className="flex min-w-0 items-center gap-2">
        <label htmlFor={`${id}-ascendancy`} className={labelClass}>Ascendancy</label>
        <ChoiceSelect
          id={`${id}-ascendancy`}
          className="md:w-48"
          value={ascendancyId ?? ""}
          options={[{ value: "", label: "No ascendancy" }, ...ascendancies.map((one) => ({ value: one.id, label: one.name }))]}
          onChange={(value) => onChange({ className, ascendancyId: value === "" ? null : value })}
          disabled={ascendancies.length === 0}
        />
      </div>
    </>
  );
}

/** The node with visible information. The mouse closes the information only when a hover opened it. */
interface ShownNode {
  id: number;
  by: "hover" | "hold" | "list";
}

interface TreeCanvasProps {
  data: TreeData;
  tree: PassiveTree;
  picture: TreePicture | undefined;
  label: string;
  /** undefined: no search, or a search without a result. Then nothing is dim. */
  results: readonly TreeNode[] | undefined;
  /** The last selection in the list of the search. A new object moves the view to the node, also when it is the same node. */
  target: { node: TreeNode } | undefined;
  frameRef: RefObject<HTMLDivElement | null>;
  /** The controls above the tree, inside the same frame. */
  bar: ReactNode;
  isListOpen: boolean;
  /** The search has a text, also when the list is hidden. */
  isSearch: boolean;
}

/** One picture for all searches. */
let rings: HTMLCanvasElement | undefined;

function TreeCanvas({ data, tree, picture, label, results, target, frameRef, bar, isListOpen, isSearch }: TreeCanvasProps) {
  const id = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const images = useRef(new Map<string, HTMLImageElement>());
  const camera = useRef<TreeCamera | undefined>(undefined);
  const size = useRef<ViewSize>({ width: 0, height: 0 });
  const nextFrame = useRef<number | undefined>(undefined);
  const input = useRef(START_INPUT);
  const hold = useRef<number | undefined>(undefined);
  const [active, setActive] = useState(false);
  const [fingers, setFingers] = useState(false);
  const [held, setHeld] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<ShownNode>();
  const shownNode = shown && tree.nodes.get(shown.id);
  /** The node of the information and the size of the information. A drawing must not read the size from the page, because the page can then calculate its layout again. */
  const boxNode = useRef<{ node: TreeNode; size: ViewSize; canScroll: boolean } | undefined>(undefined);
  const isOpenList = useRef(isListOpen);
  const latestSearch = useRef(isSearch);
  const latestTarget = useRef(target);
  const [artFailed, setArtFailed] = useState(false);
  /** The parts to draw and the edges of the tree. The effect below makes them, before the first drawing. */
  const latest = useRef<{ scene: TreeScene; area: TreeArea; nodes: readonly TreeNode[] } | undefined>(undefined);
  const marks = useRef<TreeMarks | undefined>(undefined);

  /** Puts the information beside its node. */
  const placeBox = useCallback(() => {
    const [box, current, view] = [boxRef.current, boxNode.current, camera.current];
    if (box === null || current === undefined || view === undefined) return;
    const { node } = current;
    const { width, height } = size.current;
    // The ring of a selected node is larger than its art.
    const radius = radiusOf(node) * view.zoom * (current.canScroll ? 1.5 : 1);
    const at = { x: width / 2 + (node.x - view.x) * view.zoom, y: height / 2 + (node.y - view.y) * view.zoom, radius };
    const place = boxPlace(at, current.size, size.current, current.canScroll);
    box.style.transform = `translate(${place.x}px, ${place.y}px)`;
    box.style.maxHeight = place.height === undefined ? "" : `${place.height}px`;
  }, []);
  const shownBy = shown?.by;
  const measureBox = useCallback(() => {
    const box = boxRef.current;
    if (box === null || shownNode === undefined) {
      boxNode.current = undefined;
      return;
    }
    box.style.maxHeight = "";
    boxNode.current = { node: shownNode, size: { width: box.offsetWidth, height: box.offsetHeight }, canScroll: shownBy === "list" };
    placeBox();
  }, [shownNode, shownBy, placeBox]);
  useLayoutEffect(measureBox, [measureBox, isListOpen]);
  const latestMeasure = useRef(measureBox);
  useLayoutEffect(() => {
    latestMeasure.current = measureBox;
  }, [measureBox]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d", { alpha: false });
    const { width } = size.current;
    if (!canvas || !context || camera.current === undefined || latest.current === undefined) return;
    drawTree(context, latest.current.scene, images.current, camera.current, size.current, canvas.width / width, marks.current);
    placeBox();
  }, [placeBox]);

  /** Draws one time in the next frame, also after many changes. Nothing draws while nothing changes. */
  const requestDraw = useCallback(() => {
    if (nextFrame.current !== undefined) return;
    nextFrame.current = requestAnimationFrame(() => {
      nextFrame.current = undefined;
      draw();
    });
  }, [draw]);

  /** Changes the view. next gets the current view. */
  const change = useCallback((next: (camera: TreeCamera, area: TreeArea, size: ViewSize) => TreeCamera) => {
    if (camera.current === undefined || latest.current === undefined) return;
    camera.current = next(camera.current, latest.current.area, size.current);
    requestDraw();
  }, [requestDraw]);

  /** Changes the view for the player. This closes the information. */
  const move = useCallback((next: Parameters<typeof change>[0]) => {
    setShown(undefined);
    change(next);
  }, [change]);

  /** Gives an event to the rules of tree-input.ts, and does what they say. */
  const send = useCallback((event: InputEvent) => {
    const { input: next, effect } = nextInput(input.current, event);
    input.current = next;
    setActive(next.active);
    setFingers(next.fingers);
    setHeld(next.held);
    if (!next.isClick) window.clearTimeout(hold.current);
    if (effect?.type === "move") move((current, limits, view) => moveBy(current, effect.right, effect.down, limits, view));
    if (effect?.type === "pinch") {
      const { left, top } = canvasRef.current!.getBoundingClientRect();
      const inView = ([a, b]: readonly [Point, Point]) => [{ x: a.x - left, y: a.y - top }, { x: b.x - left, y: b.y - top }] as const;
      move((current, limits, view) => pinch(current, inView(effect.before), inView(effect.after), limits, view));
    }
  }, [move]);
  useEffect(() => () => window.clearTimeout(hold.current), []);

  /** The node at a position of the window. */
  const findNode = useCallback((clientX: number, clientY: number, reach: number): TreeNode | undefined => {
    if (camera.current === undefined || latest.current === undefined) return undefined;
    const { left, top } = canvasRef.current!.getBoundingClientRect();
    return nodeAt(latest.current.nodes, camera.current, size.current, { x: clientX - left, y: clientY - top }, reach);
  }, []);

  const hover = useCallback((clientX: number, clientY: number) => {
    const node = findNode(clientX, clientY, REACH.mouse);
    setShown((before) => {
      if (node === undefined) return before?.by === "hover" ? undefined : before;
      return before?.id === node.id ? before : { id: node.id, by: "hover" };
    });
  }, [findNode]);

  useEffect(() => {
    marks.current = results && treeMarks(results, target?.node, (rings ??= ringArt()));
    requestDraw();
  }, [results, target, requestDraw]);

  useEffect(() => {
    latestTarget.current = target;
  }, [target]);
  // This is before the effect for a selection, because the selected node must be in the free part.
  useEffect(() => {
    isOpenList.current = isListOpen;
    latestSearch.current = isSearch;
    size.current = { ...size.current, ...leftSide(size.current.width, isSearch, isListOpen) };
    if (camera.current === undefined || latest.current === undefined) return;
    // This moves the view only when the space for the list goes away, because the search has no text now.
    camera.current = limitCamera(camera.current, latest.current.area, size.current);
    requestDraw();
    // A list that opens again must not cover the selected node. In a narrow view, the list closes after a selection, so the view stays.
    const node = latestTarget.current?.node;
    const list = frameRef.current!.querySelector("[data-tree-list]")?.getBoundingClientRect();
    if (size.current.covered === 0 || node === undefined || list === undefined) return;
    const { left, top } = canvasRef.current!.getBoundingClientRect();
    const inView = { left: list.left - left, top: list.top - top, right: list.right - left, bottom: list.bottom - top };
    if (isCovered(camera.current, node, selectedReach(node, camera.current.zoom), inView, size.current)) change((current, limits, view) => showPosition(current, node, limits, view));
  }, [isListOpen, isSearch, change, requestDraw, frameRef]);

  useEffect(() => {
    const area = areaOf(tree.bounds);
    const before = latest.current?.area ?? area;
    latest.current = { scene: treeScene(tree, data, picture), area, nodes: playerNodes(tree) };
    setShown(undefined);
    // The Oracle has a larger tree. A view of the full tree still shows the full tree.
    if (camera.current !== undefined) camera.current = camera.current.zoom <= smallestZoom(before, size.current) ? showAll(area, size.current) : limitCamera(camera.current, area, size.current);
    requestDraw();
  }, [data, tree, picture, requestDraw]);

  useEffect(() => {
    if (target === undefined) {
      // A new search text or Escape removes the selection, so its information also closes.
      setShown((before) => (before?.by === "list" ? undefined : before));
      return;
    }
    change((current, limits, view) => showPosition(current, target.node, limits, view));
    setShown({ id: target.node.id, by: "list" });
    // The list and its focused row went away. The tree is a better place than the field, because the field opens the keyboard of a phone.
    if (!isOpenList.current) canvasRef.current!.focus({ preventScroll: true });
    const isCalm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    frameRef.current!.scrollIntoView({ block: "nearest", behavior: isCalm ? "auto" : "smooth" });
  }, [target, change, frameRef]);

  useEffect(() => {
    const onKeyDown = ({ key }: KeyboardEvent) => {
      if (key !== "Escape") return;
      send({ type: "escape" });
      setShown(undefined);
    };
    const onPointerDown = (event: globalThis.PointerEvent) => {
      // A finger can scroll long information.
      if (event.pointerType === "touch" && !boxRef.current?.contains(event.target as Node)) setShown(undefined);
      if (!containerRef.current!.contains(event.target as Node)) send({ type: "stop" });
    };
    // The scroll of the page can start outside the tree, so the tree must see the wheel events of the full page.
    const onPageWheel = ({ ctrlKey, timeStamp }: WheelEvent) => {
      if (!ctrlKey) send({ type: "wheel", time: timeStamp });
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("wheel", onPageWheel, { capture: true, passive: true });
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("wheel", onPageWheel, true);
    };
  }, [send]);

  useEffect(() => {
    let isCurrent = true;
    const { art } = data;
    const files = [art.background, art.frames.file, art.icons.file, art.circle.file, art.masteryIcons.file, ...(picture ? [picture.file] : [])];
    // Only the pictures of the selected class stay in memory.
    for (const file of images.current.keys()) if (!files.includes(file)) images.current.delete(file);
    const load = async (file: string): Promise<boolean> => {
      try {
        const image = images.current.get(file) ?? (await loadImage(file));
        if (isCurrent) {
          images.current.set(file, image);
          requestDraw();
        }
        return true;
      } catch {
        return false;
      }
    };
    void Promise.all(files.map(load)).then((results) => {
      if (isCurrent) setArtFailed(results.includes(false));
    });
    return () => {
      isCurrent = false;
    };
  }, [data, picture, requestDraw]);

  useEffect(() => {
    const [canvas, container, frame] = [canvasRef.current!, containerRef.current!, frameRef.current!];
    const fit = () => {
      const after = { width: canvas.clientWidth, height: canvas.clientHeight, ...leftSide(canvas.clientWidth, latestSearch.current, isOpenList.current) };
      if (after.width === 0 || after.height === 0 || latest.current === undefined) return;
      const { area: current } = latest.current;
      camera.current = camera.current === undefined ? showAll(current, after) : resized(camera.current, current, size.current, after);
      size.current = after;
      canvas.width = Math.round(after.width * window.devicePixelRatio);
      canvas.height = Math.round(after.height * window.devicePixelRatio);
      // A change of the canvas size clears the canvas, so it needs the new drawing in the same frame.
      draw();
      latestMeasure.current();
    };
    const observer = new ResizeObserver(fit);
    observer.observe(canvas);
    // The pixel ratio can change without the CSS size, for example on another monitor. A query is for one ratio, so each change needs a new one.
    let ratio: MediaQueryList;
    const watchRatio = () => {
      ratio = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      ratio.addEventListener("change", onRatio, { once: true });
    };
    const onRatio = () => {
      watchRatio();
      fit();
    };
    watchRatio();
    // React adds a wheel listener that cannot stop the page from moving.
    const onWheel = (event: WheelEvent) => {
      // The wheel over the list never moves the page, also when the list is short. Its own scroll stays.
      const list = (event.target as Element).closest("[data-tree-list]");
      if (!event.ctrlKey && !container.contains(event.target as Node)) {
        if (list !== null && list.scrollHeight <= list.clientHeight) event.preventDefault();
        return;
      }
      if (!wheelZooms(input.current, event.ctrlKey)) return;
      // The browser already scrolls the page with these wheel events, and the tree cannot stop it. The tree must not zoom at the same time.
      if (!event.ctrlKey && !event.cancelable) return;
      // Long information scrolls with the wheel.
      const box = boxRef.current;
      if (!event.ctrlKey && box !== null && box.contains(event.target as Node) && box.scrollHeight > box.clientHeight) return;
      event.preventDefault();
      const { left, top } = canvas.getBoundingClientRect();
      const point = { x: event.clientX - left, y: event.clientY - top };
      move((current, limits, view) => zoomAt(current, wheelFactor(event), point, limits, view));
      // The zoom can put another node below the mouse.
      if (event.target === canvas && input.current.pointers.length === 0) hover(event.clientX, event.clientY);
    };
    frame.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      observer.disconnect();
      ratio.removeEventListener("change", onRatio);
      frame.removeEventListener("wheel", onWheel);
      if (nextFrame.current !== undefined) cancelAnimationFrame(nextFrame.current);
      nextFrame.current = undefined;
    };
  }, [move, hover, draw, frameRef]);

  const zoomMiddle = (factor: number) => move((current, limits, view) => zoomAt(current, factor, { x: view.width / 2, y: view.height / 2 }, limits, view));
  const cancel = ({ pointerId }: PointerEvent) => send({ type: "cancel", id: pointerId });
  const buttonProps: ComponentProps<typeof Button> = { variant: "secondary", className: "min-w-10 px-2 shadow-popover" };
  return (
    <>
      {artFailed && (
        <Notice tone="danger">
          <TriangleAlert className="size-5 shrink-0" aria-hidden="true" />
          <p className="min-w-0 text-sm">Some pictures of the passive tree did not load. Load the page again to see them.</p>
        </Notice>
      )}
      <p id={`${id}-keys`} className="sr-only">
        The arrow keys move the tree. Plus and minus change the zoom. Escape closes the information. The search gives the game text of each node that it finds.
      </p>
      <div ref={frameRef} className="flex h-[80dvh] min-h-96 flex-col overflow-hidden rounded-lg bg-background shadow-card">
        {bar}
        <div
          ref={containerRef}
          onPointerEnter={({ pointerType }) => {
            if (pointerType !== "touch") send({ type: "enter" });
          }}
          // This includes the buttons, because they are a part of the tree.
          onPointerMove={({ pointerType, timeStamp, movementX, movementY }) => {
            if (pointerType !== "touch") send({ type: "hover", time: timeStamp, moved: movementX !== 0 || movementY !== 0 });
          }}
          onPointerLeave={({ pointerType }) => {
            if (pointerType !== "touch") send({ type: "leave" });
          }}
          className="relative min-h-0 flex-1 overflow-hidden"
        >
          {/* The canvas takes the arrow keys, so a screen reader must give the keys to it. This is the role "application". */}
          <canvas
            ref={canvasRef}
            role="application"
            tabIndex={0}
            aria-label={label}
            aria-describedby={`${id}-keys`}
            className={`block size-full cursor-grab select-none [-webkit-touch-callout:none] focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-ring active:cursor-grabbing ${fingers ? "touch-none" : "touch-auto"}`}
            onKeyDown={(event) => {
              const action = keyAction(event);
              if (action === undefined) return;
              event.preventDefault();
              if ("factor" in action) zoomMiddle(action.factor);
              else move((current, limits, view) => moveBy(current, action.right, action.down, limits, view));
            }}
            onPointerDown={(event) => {
              const { button, pointerId, pointerType, clientX, clientY } = event;
              if (button !== 0) return;
              const kind = pointerType === "touch" ? "touch" : "mouse";
              event.currentTarget.setPointerCapture(pointerId);
              send({ type: "down", id: pointerId, kind, at: { x: clientX, y: clientY } });
              if (kind === "mouse" || !input.current.isClick) return;
              hold.current = window.setTimeout(() => {
                const node = findNode(clientX, clientY, REACH.touch);
                if (node === undefined) return;
                send({ type: "hold" });
                setShown({ id: node.id, by: "hold" });
              }, HOLD_TIME);
            }}
            onPointerMove={({ pointerId, pointerType, clientX, clientY, movementX, movementY }) => {
              if (input.current.pointers.length > 0) send({ type: "move", id: pointerId, at: { x: clientX, y: clientY } });
              // The page can scroll below a mouse that does not move. This must not replace the information from the list.
              else if (pointerType !== "touch" && (shown?.by !== "list" || movementX !== 0 || movementY !== 0)) hover(clientX, clientY);
            }}
            onPointerLeave={({ pointerType }) => {
              if (pointerType !== "touch") setShown((before) => (before?.by === "hover" ? undefined : before));
            }}
            onPointerUp={({ pointerId, clientX, clientY }) => {
              const { left, top, right, bottom } = containerRef.current!.getBoundingClientRect();
              send({ type: "up", id: pointerId, outside: clientX < left || clientX > right || clientY < top || clientY > bottom });
            }}
            onPointerCancel={cancel}
            onLostPointerCapture={cancel}
            onContextMenu={(event) => {
              // A finger that stays on the tree must not open the menu of the browser. The right button of a mouse still opens it.
              if (input.current.pointers.some(({ kind }) => kind === "touch")) event.preventDefault();
            }}
          />
          {active ? (
            <div className="pointer-events-none absolute inset-0 rounded-b-lg border border-accent-foreground" />
          ) : (
            <p aria-hidden="true" className="pointer-events-none absolute inset-x-3 top-3 hidden text-center text-[13px] pointer-coarse:block">
              <span className="inline-block rounded-md bg-popover/85 px-3 py-1 text-foreground-soft">Tap the tree to move it</span>
            </p>
          )}
          <div className="absolute right-3 bottom-3 flex gap-2">
            <Button {...buttonProps} aria-label="Zoom in" onClick={() => zoomMiddle(ZOOM_STEP)}><Plus className="size-4" aria-hidden="true" /></Button>
            <Button {...buttonProps} aria-label="Zoom out" onClick={() => zoomMiddle(1 / ZOOM_STEP)}><Minus className="size-4" aria-hidden="true" /></Button>
            <Button {...buttonProps} className="px-3 shadow-popover" onClick={() => move((_current, limits, view) => showAll(limits, view))}>
              <Maximize className="size-4" aria-hidden="true" />
              Show all
            </Button>
          </div>
          {/* A screen reader reads the information of a selection in the list. A hover must not make it speak. */}
          <div aria-live={shown?.by === "hover" ? "off" : "polite"}>
            {shownNode && (
              <div
                ref={boxRef}
                // During a hold, the box does not take the pointer. The browser could select its text below the finger.
                className={`absolute top-0 left-0 max-h-[calc(100%-4.5rem)] ${isListOpen ? "w-[18rem]" : "w-[22rem]"} max-w-[calc(100%-1rem)] space-y-3 overflow-y-auto rounded-lg bg-popover p-4 text-[13px] text-foreground-soft shadow-popover [overflow-wrap:anywhere] ${shown?.by === "hover" || held ? "pointer-events-none" : ""} ${active ? "overscroll-contain" : ""}`}
              >
                <NodeInfo tree={tree} node={shownNode} />
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

export function TreeView({ data, sampleClass, tree: selected, onChange }: { data: TreeData; sampleClass: string; tree: GuideState["tree"]; onChange: (tree: GuideState["tree"]) => void }) {
  const { className, ascendancyId } = selected ?? { className: sampleClass, ascendancyId: null };
  const tree = useMemo(() => passiveTree(data, className, ascendancyId), [data, className, ascendancyId]);
  const ascendancy = data.ascendancies.find(({ id }) => id === ascendancyId);
  const { picture } = ascendancy ?? data.classes.find(({ name }) => name === className)!;
  const searchId = useId();
  const frameRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  // The field stays fast when the search has many results.
  const searched = useDeferredValue(text);
  const results = useMemo(() => searchNodes(tree, searched), [tree, searched]);
  const found = useMemo(() => (results === undefined || results.length === 0 ? undefined : results.map(({ node }) => node)), [results]);
  const [selection, setTarget] = useState<{ node: TreeNode }>();
  const target = validSelection(tree, selection);
  const [isListWanted, setListWanted] = useState(false);
  const isListOpen = isListWanted && results !== undefined;

  /** The list goes away, so a focus inside it goes to the field. This focus must not open the list again. In a narrow window it goes to the tree, because the field opens the keyboard of a phone. */
  const closeList = useCallback(() => {
    const frame = frameRef.current!;
    const next = frame.clientWidth >= WIDE_VIEW ? fieldRef.current : frame.querySelector("canvas");
    if (frame.querySelector("[data-tree-list]")?.contains(document.activeElement)) next!.focus({ preventScroll: true });
    setListWanted(false);
  }, []);
  useEffect(() => {
    if (!isListOpen) return;
    // A press outside the field and the list hides the list. The press gives the focus to its own place.
    const onPointerDown = ({ target: pressed }: globalThis.PointerEvent) => {
      const list = frameRef.current!.querySelector("[data-tree-list]");
      if (![fieldRef.current, list].some((part) => part?.contains(pressed as Node))) setListWanted(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [isListOpen]);
  const canEscape = isListOpen || target !== undefined;
  useEffect(() => {
    if (!canEscape) return;
    const onKeyDown = ({ key }: KeyboardEvent) => {
      if (key !== "Escape") return;
      closeList();
      setTarget(undefined);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [canEscape, closeList]);

  const bar = (
    <div role="group" aria-label="Search and character of the tree" className="relative z-10 grid shrink-0 grid-cols-2 gap-2 border-b border-border bg-card p-2 md:grid-cols-[minmax(0,1fr)_auto_auto] md:gap-4">
      <SearchField
        id={searchId}
        inputRef={fieldRef}
        text={text}
        results={results}
        onText={(next) => {
          setText(next);
          setTarget(undefined);
          setListWanted(true);
        }}
        onOpen={() => setListWanted(true)}
      />
      {isListOpen && (
        // A new search starts with a short list.
        <ResultList
          key={searched}
          tree={tree}
          results={results}
          selected={target?.node.id}
          onSelect={(node) => {
            setTarget({ node });
            setListWanted(frameRef.current!.clientWidth >= WIDE_VIEW);
          }}
          onClose={closeList}
        />
      )}
      <TreeSelection
        data={data}
        className={className}
        ascendancyId={ascendancyId}
        onChange={onChange}
      />
    </div>
  );
  return (
    <TreeCanvas
      data={data}
      tree={tree}
      picture={picture}
      label={`Passive tree of ${className}${ascendancy === undefined ? "" : `, ${ascendancy.name}`}`}
      results={found}
      target={target}
      frameRef={frameRef}
      bar={bar}
      isListOpen={isListOpen}
      isSearch={results !== undefined}
    />
  );
}
