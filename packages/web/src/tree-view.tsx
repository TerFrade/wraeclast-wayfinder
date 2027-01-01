// The passive tree of step 3. tree-tab.tsx loads this file only when the player opens the step.
import { Maximize, Minus, Plus, TriangleAlert } from "lucide-react";
import { useCallback, useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type PointerEvent, type ReactNode, type RefObject } from "react";
import { readEffects } from "../../data/src/tree/effects-file.js";
import type { EffectsData } from "../../data/src/tree/load-effects.js";
import { checkLocks, classLocks, type ClassLocks } from "../../data/src/tree/locks.js";
import { matchTree, type TreeMatch } from "../../data/src/tree/match.js";
import { treeDataSchema, type TreeData, type TreePicture } from "../../data/src/tree/schema.js";
import { passiveTree, sharedTree, type SharedTree, type TreeNode } from "../../data/src/tree/tree.js";
import { knownNames, treeWords, type TreeWord } from "../../data/src/tree/words.js";
import { actingLocks, answerWork, canLock, groupNodes, hiddenWords, idsOf, knownBuild, lockedNodes, nodesOfRules, placesOfLocks, wantedStates, wordCounts, wordsOn, type NodeAnswers } from "./tree-answers.js";
import { GroupSwitches, HiddenNotice, NoClass, NoMainSkill, ShowMenu, SuggestedOffHand, WantedStates, YourLocks } from "./tree-build-parts.js";
import { areaOf, isCovered, leftSide, limitCamera, moveBy, pinch, resized, showAll, showPosition, smallestZoom, WIDE_VIEW, zoomAt, type TreeArea, type TreeCamera, type ViewSize } from "./tree-camera.js";
import { answerMarks, ringArt, ringMarks, selectedMark, selectedReach, treeMarks, treeScene, type TreeMarks, type TreeScene } from "./tree-draw.js";
import { keyAction, nextInput, pressLocks, START_INPUT, wheelFactor, wheelZooms, ZOOM_STEP, type InputEvent, type Point } from "./tree-input.js";
import { treePictures } from "./tree-picture.js";
import { boxPlace, nodeAt, playerNodes, radiusOf, REACH, searchNodes, selectionAfterClick, validSelection } from "./tree-nodes.js";
import { TREE_GROUPS, type TreeGroup } from "./planner-actions.js";
import { NodeInfo, ResultList, SearchField } from "./tree-parts.js";
import { TreeFailed } from "./tree-tab.js";
import { Button, Notice } from "./ui.js";
import type { PlannerTree } from "./use-planner.js";

const FOLDER = `${import.meta.env.BASE_URL}build/`;

export interface TreeFiles {
  tree: TreeData;
  /** What the game texts, the skills and the ways do. */
  effects: EffectsData;
}

async function loadFile(file: string): Promise<unknown> {
  const response = await fetch(`${FOLDER}${file}`);
  if (!response.ok) throw new Error(`Passive tree request failed (${response.status})`);
  return response.json();
}

/** Loads the data of the tree. It throws when a file is not there, not valid or from an old version. */
export async function loadTreeFiles(): Promise<TreeFiles> {
  const [tree, effects] = await Promise.all([loadFile("tree-data.json"), loadFile("tree-effects.json")]);
  return { tree: treeDataSchema.parse(tree), effects: readEffects(effects) };
}

async function loadImage(file: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = `${FOLDER}tree/${file}`;
  await image.decode();
  return image;
}

/** A finger on one place for this time shows the information, in ms. The browser opens its menu later. */
const HOLD_TIME = 400;
/** The mouse stays on a different node for this time before its information replaces the information of a click, in ms. The mouse can then go to a button in the information. */
const REST_TIME = 300;
/** After the last movement or zoom step, the page waits for this time before it makes the picture sharp again, in ms. */
const SETTLE_TIME = 120;
/** The page calculates the answers in parts of this time, in ms. It can react between two parts. */
const ANSWER_TIME = 12;

/** The node with visible information. The mouse closes the information only when a hover opened it. */
interface ShownNode {
  id: number;
  by: "hover" | "hold" | "list" | "click";
}

/** The nodes of the visible groups. */
interface AnswerNodes {
  clear: readonly TreeNode[];
  weak: readonly TreeNode[];
}

interface TreeCanvasProps {
  data: TreeData;
  tree: SharedTree;
  picture: TreePicture | undefined;
  label: string;
  /** undefined: no search, or a search without a result. Then nothing is dim. */
  results: readonly TreeNode[] | undefined;
  /** The marks without a search. undefined: no node has an answer to show. */
  answers: AnswerNodes | undefined;
  match: TreeMatch;
  /** The nodes with the ring of a lock. */
  locked: readonly TreeNode[];
  /** The IDs of the locks. */
  locks: ReadonlySet<number>;
  /** A text over the tree, for a problem with the locks. */
  problem: string | undefined;
  /** Locks the node, or removes its lock. */
  onLock: (node: TreeNode) => void;
  /** A click or a tap on a node. */
  onPress: (node: TreeNode) => void;
  /** Moves the view to a node. */
  onShow: (place: number) => void;
  /** The last selection in the list of the search or in a list of the page. A new object moves the view to the node, also when it is the same node. */
  target: { node: TreeNode } | undefined;
  frameRef: RefObject<HTMLDivElement | null>;
  /** The controls above the tree, inside the same frame. */
  bar: ReactNode;
  isListOpen: boolean;
  /** The menu "Show" is open. */
  isMenuOpen: boolean;
  /** The search has a text, also when the list is hidden. */
  isSearch: boolean;
}

/** One picture for all searches. */
let rings: HTMLCanvasElement | undefined;

function TreeCanvas({ data, tree, picture, label, results, answers, match, locked, locks, problem, onLock, onPress, onShow, target, frameRef, bar, isListOpen, isMenuOpen, isSearch }: TreeCanvasProps) {
  const id = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const images = useRef(new Map<string, HTMLImageElement>());
  const camera = useRef<TreeCamera | undefined>(undefined);
  const size = useRef<ViewSize>({ width: 0, height: 0 });
  const nextFrame = useRef<number | undefined>(undefined);
  const [pictures] = useState(() => treePictures());
  const settle = useRef<number | undefined>(undefined);
  /** The position of the mouse at the last wheel step, in the window. */
  const wheelAt = useRef<Point | undefined>(undefined);
  const input = useRef(START_INPUT);
  const hold = useRef<number | undefined>(undefined);
  const [active, setActive] = useState(false);
  const [fingers, setFingers] = useState(false);
  const [held, setHeld] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<ShownNode>();
  const latestShown = useRef(shown);
  useLayoutEffect(() => {
    latestShown.current = shown;
  }, [shown]);
  /** The different node below the mouse while the information of a click stays. */
  const rest = useRef<{ id: number | undefined; timer: number | undefined }>({ id: undefined, timer: undefined });
  const stopRest = useCallback(() => {
    window.clearTimeout(rest.current.timer);
    rest.current = { id: undefined, timer: undefined };
  }, []);
  const shownNode = shown && tree.nodes.get(shown.id);
  /** The node of the information and the size of the information. A drawing must not read the size from the page, because the page can then calculate its layout again. */
  const boxNode = useRef<{ node: TreeNode; size: ViewSize; canScroll: boolean } | undefined>(undefined);
  const isOpenList = useRef(isListOpen);
  const isOpenMenu = useRef(isMenuOpen);
  /** The last press closes the menu or the list. */
  const closes = useRef(false);
  const latestSearch = useRef(isSearch);
  const latestTarget = useRef(target);
  const latestHover = useRef<(clientX: number, clientY: number) => void>(() => {});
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
    const { scrollTop } = box;
    box.style.maxHeight = "";
    boxNode.current = { node: shownNode, size: { width: box.offsetWidth, height: box.offsetHeight }, canScroll: shownBy === "list" || shownBy === "click" };
    placeBox();
    box.scrollTop = scrollTop;
  }, [shownNode, shownBy, placeBox]);
  useLayoutEffect(measureBox, [measureBox, isListOpen]);
  // A lock and "more" ways change the height of the information.
  useEffect(() => {
    if (contentRef.current === null) return;
    const observer = new ResizeObserver(() => measureBox());
    observer.observe(contentRef.current);
    return () => observer.disconnect();
  }, [measureBox]);
  // The information of a different node starts at its top.
  useLayoutEffect(() => {
    if (boxRef.current !== null) boxRef.current.scrollTop = 0;
  }, [shownNode]);
  const latestMeasure = useRef(measureBox);
  useLayoutEffect(() => {
    latestMeasure.current = measureBox;
  }, [measureBox]);

  /** Gives the page canvas and the view to the pictures. It does nothing before the first size. */
  const paint = useCallback((step: "draw" | "rest"): boolean => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d", { alpha: false });
    if (!canvas || !context || camera.current === undefined || latest.current === undefined) return false;
    const node = latestTarget.current?.node;
    return pictures[step](context, { camera: camera.current, size: size.current, pixelRatio: canvas.width / size.current.width, selected: node && selectedMark(node) }) === true;
  }, [pictures]);

  /** One movement or zoom step. It copies the prepared pictures, so its work does not grow with the number of marks. */
  const draw = useCallback(() => {
    paint("draw");
    placeBox();
    window.clearTimeout(settle.current);
    const onRest = () => {
      if (paint("rest")) settle.current = window.setTimeout(onRest);
      const at = wheelAt.current;
      wheelAt.current = undefined;
      // The zoom can put another node below the mouse.
      if (at !== undefined && input.current.pointers.length === 0) latestHover.current(at.x, at.y);
    };
    settle.current = window.setTimeout(onRest, SETTLE_TIME);
  }, [paint, placeBox]);

  /** Draws one time in the next frame, also after many changes. Nothing draws while nothing changes. */
  const requestDraw = useCallback(() => {
    if (nextFrame.current !== undefined) return;
    nextFrame.current = requestAnimationFrame(() => {
      nextFrame.current = undefined;
      draw();
    });
  }, [draw]);

  /** The tree, its marks or its images are different, so the prepared pictures are old. */
  const newPictures = useCallback(() => {
    if (latest.current === undefined) return;
    pictures.change({ scene: latest.current.scene, images: images.current, marks: marks.current, area: latest.current.area });
    requestDraw();
  }, [pictures, requestDraw]);

  /** Changes the view. next gets the current view. */
  const change = useCallback((next: (camera: TreeCamera, area: TreeArea, size: ViewSize) => TreeCamera) => {
    if (camera.current === undefined || latest.current === undefined) return;
    camera.current = next(camera.current, latest.current.area, size.current);
    requestDraw();
  }, [requestDraw]);

  /** Changes the view for the player. This closes the information. */
  const move = useCallback((next: Parameters<typeof change>[0]) => {
    stopRest();
    wheelAt.current = undefined;
    setShown(undefined);
    change(next);
  }, [change, stopRest]);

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
  useEffect(() => () => {
    window.clearTimeout(hold.current);
    window.clearTimeout(rest.current.timer);
  }, []);

  /** The node at a position of the window. */
  const findNode = useCallback((clientX: number, clientY: number, reach: number): TreeNode | undefined => {
    if (camera.current === undefined || latest.current === undefined) return undefined;
    const { left, top } = canvasRef.current!.getBoundingClientRect();
    return nodeAt(latest.current.nodes, camera.current, size.current, { x: clientX - left, y: clientY - top }, reach);
  }, []);

  const hover = useCallback((clientX: number, clientY: number) => {
    const id = findNode(clientX, clientY, REACH.mouse)?.id;
    const before = latestShown.current;
    if (before === undefined || before.by === "hover") {
      stopRest();
      if (before?.id !== id) setShown(id === undefined ? undefined : { id, by: "hover" });
      return;
    }
    if (rest.current.id === id) return;
    stopRest();
    if (id === undefined || id === before.id) return;
    rest.current = {
      id,
      timer: window.setTimeout(() => {
        stopRest();
        setShown({ id, by: "hover" });
      }, REST_TIME),
    };
  }, [findNode, stopRest]);
  useLayoutEffect(() => {
    latestHover.current = hover;
  }, [hover]);

  /** A click or a tap: the information of the node stays, and "locks" also locks the node or removes its lock. Beside a node, it closes the information. */
  const press = (clientX: number, clientY: number, reach: number, locks: boolean) => {
    const node = findNode(clientX, clientY, reach);
    stopRest();
    setShown(node && { id: node.id, by: "click" });
    if (node === undefined) return;
    onPress(node);
    if (locks && canLock(node)) onLock(node);
  };

  // After a selection in a search, only the selected node has a ring. Without a search, a selection does not change the marks.
  const hasSelected = results !== undefined && target !== undefined;
  useEffect(() => {
    const art = (rings ??= ringArt());
    marks.current = results ? treeMarks(results, hasSelected, art, locked) : answers ? answerMarks(answers.clear, answers.weak, art, locked) : ringMarks(art, locked);
    newPictures();
  }, [results, answers, locked, hasSelected, newPictures]);

  useEffect(() => {
    latestTarget.current = target;
    requestDraw();
  }, [target, requestDraw]);
  useEffect(() => {
    isOpenMenu.current = isMenuOpen;
  }, [isMenuOpen]);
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
    newPictures();
  }, [data, tree, picture, newPictures]);

  useEffect(() => {
    if (target === undefined) {
      // A new search text or Escape removes the selection, so its information also closes.
      setShown((before) => (before?.by === "list" ? undefined : before));
      return;
    }
    change((current, limits, view) => showPosition(current, target.node, limits, view));
    stopRest();
    setShown({ id: target.node.id, by: "list" });
    // The list and its focused row went away. The tree is a better place than the field, because the field opens the keyboard of a phone.
    if (!isOpenList.current) canvasRef.current!.focus({ preventScroll: true });
    const isCalm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    frameRef.current!.scrollIntoView({ block: "nearest", behavior: isCalm ? "auto" : "smooth" });
  }, [target, change, frameRef, stopRest]);

  useEffect(() => {
    const onKeyDown = ({ key }: KeyboardEvent) => {
      if (key !== "Escape") return;
      send({ type: "escape" });
      stopRest();
      setShown(undefined);
    };
    const onPointerDown = (event: globalThis.PointerEvent) => {
      // This listener is older than the ones that close the menu and the list, so it runs before them. At the canvas, the list is already closed.
      closes.current = isOpenList.current || isOpenMenu.current;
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
  }, [send, stopRest]);

  useEffect(() => {
    let isCurrent = true;
    const { art } = data;
    const files = [art.frames.file, art.icons.file, art.circle.file, art.masteryIcons.file, ...(picture ? [picture.file] : [])];
    // Only the pictures of the selected class stay in memory.
    for (const file of images.current.keys()) if (!files.includes(file)) images.current.delete(file);
    const load = async (file: string): Promise<boolean> => {
      try {
        const image = images.current.get(file) ?? (await loadImage(file));
        if (isCurrent) {
          images.current.set(file, image);
          newPictures();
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
  }, [data, picture, newPictures]);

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
      if (event.target === canvas) wheelAt.current = { x: event.clientX, y: event.clientY };
    };
    frame.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      observer.disconnect();
      ratio.removeEventListener("change", onRatio);
      frame.removeEventListener("wheel", onWheel);
      if (nextFrame.current !== undefined) cancelAnimationFrame(nextFrame.current);
      nextFrame.current = undefined;
      window.clearTimeout(settle.current);
      // The step closes. The memory of the pictures must not wait for the browser.
      pictures.release();
    };
  }, [move, draw, pictures, frameRef]);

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
        The arrow keys move the tree. Plus and minus change the zoom. Escape closes the information. The search gives the information of each node that it finds. A notable and a keystone then have a button to lock them.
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
              send({ type: "down", id: pointerId, kind, at: { x: clientX, y: clientY }, closes: closes.current });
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
              if (pointerType === "touch") return;
              stopRest();
              wheelAt.current = undefined;
              setShown((before) => (before?.by === "hover" ? undefined : before));
            }}
            onPointerUp={({ pointerId, pointerType, clientX, clientY }) => {
              const { left, top, right, bottom } = containerRef.current!.getBoundingClientRect();
              const isPress = input.current.isClick && input.current.pointers.some(({ id: pressed }) => pressed === pointerId);
              const locks = pressLocks(input.current, pointerType === "touch" ? "touch" : "mouse");
              send({ type: "up", id: pointerId, outside: clientX < left || clientX > right || clientY < top || clientY > bottom });
              if (isPress) press(clientX, clientY, pointerType === "touch" ? REACH.touch : REACH.mouse, locks);
            }}
            onPointerCancel={cancel}
            onLostPointerCapture={cancel}
            onContextMenu={(event) => {
              // A finger that stays on the tree must not open the menu of the browser. The right button of a mouse still opens it.
              if (input.current.pointers.some(({ kind }) => kind === "touch")) event.preventDefault();
            }}
          />
          {active && <div className="pointer-events-none absolute inset-0 rounded-b-lg border border-accent-foreground" />}
          <div className="pointer-events-none absolute inset-x-3 top-3 space-y-2 text-center text-[13px]">
            {!active && (
              <p aria-hidden="true" className="hidden pointer-coarse:block">
                <span className="inline-block rounded-md bg-popover/85 px-3 py-1 text-foreground-soft">Tap the tree to move it</span>
              </p>
            )}
            <p role="status">{problem !== undefined && <span className="inline-block rounded-md bg-destructive-surface px-3 py-1 text-destructive">{problem}</span>}</p>
          </div>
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
                className={`absolute top-0 left-0 max-h-[calc(100%-4.5rem)] ${isListOpen ? "w-[18rem]" : "w-[22rem]"} max-w-[calc(100%-1rem)] overflow-y-auto rounded-lg bg-popover p-4 text-[13px] text-foreground-soft shadow-popover [overflow-wrap:anywhere] ${shown?.by === "hover" || held ? "pointer-events-none" : ""} ${active ? "overscroll-contain" : ""}`}
              >
                <div ref={contentRef} className="space-y-3">
                  {/* A different node starts with its short lists of ways. */}
                  <NodeInfo key={shownNode.id} tree={tree} node={shownNode} match={match} locks={locks} isOpen={shown?.by !== "hover"} onLock={onLock} onShow={onShow} />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

interface Answers {
  answers: NodeAnswers;
  /** The words of these answers. */
  words: readonly TreeWord[];
}

/** The answers of each node. The old answers stay until the new ones are ready, so that the marks do not go away after each change. */
function useAnswers(match: TreeMatch, nodes: readonly TreeNode[], words: readonly TreeWord[]): Answers | undefined {
  const [done, setDone] = useState<Answers & { nodes: readonly TreeNode[] }>();
  useEffect(() => {
    const work = answerWork(match, nodes, words);
    const next = () => {
      const answers = work(ANSWER_TIME);
      if (answers === undefined) timer = window.setTimeout(next);
      else setDone({ nodes, answers, words });
    };
    let timer = window.setTimeout(next);
    return () => window.clearTimeout(timer);
  }, [match, nodes, words]);
  return done?.nodes === nodes ? done : undefined;
}

/** The check of the locks for each class, one class after the other, so that the page can react between them. It does nothing with a selected class. */
function useClassLocks(data: TreeData, locks: PlannerTree["locks"], points: EffectsData["points"], isOn: boolean): readonly ClassLocks[] {
  const [found, setFound] = useState<{ locks: PlannerTree["locks"]; done: readonly ClassLocks[] }>();
  useEffect(() => {
    if (!isOn || locks.length === 0) return;
    const ids = locks.map(({ id }) => id);
    const done: ClassLocks[] = [];
    const next = () => {
      done.push(classLocks(data, data.classes[done.length]!.name, ids, points));
      setFound({ locks, done: [...done] });
      if (done.length < data.classes.length) timer = window.setTimeout(next);
    };
    let timer = window.setTimeout(next);
    return () => window.clearTimeout(timer);
  }, [data, locks, points, isOn]);
  return isOn && found?.locks === locks ? found.done : [];
}

export function TreeView({ files, planner }: { files: TreeFiles; planner: PlannerTree }) {
  const build = useMemo(() => knownBuild(files.effects, planner.build), [files, planner.build]);
  // The files are not from the same data as the page.
  if (build === null || planner.className !== "" && !files.tree.classes.some(({ name }) => name === planner.className)) return <TreeFailed />;
  return <BuildTree files={files} planner={planner} build={build} />;
}

function BuildTree({ files: { tree: data, effects }, planner, build }: { files: TreeFiles; planner: PlannerTree; build: PlannerTree["build"] }) {
  const { className, locks, hiddenGroups, toggleLock } = planner;
  // The player did not select a class (decision 24). The page then shows the tree that all classes share, and it selects none.
  const isOpenClass = className === "";
  const ascendancy = data.ascendancies.find((one) => one.className === className && one.name === planner.ascendancy);
  const ascendancyId = ascendancy?.id ?? null;
  /** The rules of a character. The tree without a class has no start, so it has none. */
  const ownTree = useMemo(() => (isOpenClass ? undefined : passiveTree(data, className, ascendancyId)), [data, isOpenClass, className, ascendancyId]);
  const tree = useMemo(() => ownTree ?? sharedTree(data), [data, ownTree]);
  const picture = (ascendancy ?? data.classes.find(({ name }) => name === className))?.picture;
  const nodes = useMemo(() => playerNodes(tree), [tree]);
  const classPlaces = useMemo(() => nodes.filter(({ classNodes }) => classNodes !== undefined).length, [nodes]);
  const byLock = useMemo(() => placesOfLocks(tree), [tree]);
  const locked = useMemo(() => [...new Set(locks.flatMap(({ id }) => byLock.get(id) ?? []))], [locks, byLock]);
  const lockIds = useMemo(() => new Set(locks.map(({ id }) => id)), [locks]);
  // Most locks change no answer. The text is then the same, and the page does not calculate the answers again.
  const acting = actingLocks(effects, lockedNodes(byLock, locks.map(({ id }) => id)));
  const match = useMemo(() => {
    const own = lockedNodes(byLock, idsOf(acting));
    return matchTree(effects, nodesOfRules(tree, own), build, new Set(own.map(({ id }) => id)));
  }, [effects, tree, byLock, build, acting]);
  const { tagsOf, words: switched, switchWords } = planner;
  const known = useMemo(() => knownNames(effects), [effects]);
  const { words, without } = useMemo(() => treeWords(effects, known, build, [...(build.mainSkill === null ? [] : [build.mainSkill]), ...build.otherSkills].flatMap(tagsOf)), [effects, known, build]);
  const answered = useAnswers(match, nodes, words);
  const on = useMemo(() => wordsOn(words, switched), [words, switched]);
  const groups = useMemo(() => answered && groupNodes(nodes, answered.answers, on), [answered, nodes, on]);
  const counts = useMemo(() => (answered?.words === words ? wordCounts(words, answered.answers) : undefined), [answered, words]);
  const hiddenOnes = counts && hiddenWords(words, on, counts, hiddenGroups);
  const visible = useMemo(() => {
    if (groups === undefined || on.size === 0 || hiddenGroups.length === TREE_GROUPS.length) return undefined;
    const of = (group: TreeGroup) => (hiddenGroups.includes(group) ? [] : groups[group]);
    return { clear: of("works"), weak: [...of("works sometimes"), ...of("possible")] };
  }, [groups, on, hiddenGroups]);
  // The check is slower than a drawing, so the ring of a new lock comes first.
  const checkedLocks = useDeferredValue(locks);
  const check = useMemo(() => ownTree && checkLocks(data, ownTree, checkedLocks.map(({ id }) => id), effects.points), [data, ownTree, checkedLocks, effects]);
  const classChecks = useClassLocks(data, checkedLocks, effects.points, isOpenClass);
  const noClass = classChecks.length === data.classes.length && classChecks.every(({ answer }) => answer === "not possible");
  const states = useMemo(() => wantedStates(match, build.preferences), [match, build]);
  const lockNode = useCallback(({ contentId, name }: TreeNode) => toggleLock({ id: contentId, name }), [toggleLock]);
  const showNode = useCallback((place: number) => {
    const node = tree.nodes.get(place);
    if (node !== undefined) setTarget({ node });
  }, [tree]);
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
  const [isMenuOpen, setMenuOpen] = useState(false);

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
    <div role="group" aria-label="Search and marks of the tree" className="relative z-10 grid shrink-0 grid-cols-1 items-center gap-2 border-b border-border bg-card p-2 md:grid-cols-[minmax(0,1fr)_auto_auto] md:gap-4">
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
      <div>
        <ShowMenu words={words} missing={without.preference} on={on} counts={counts} hidden={hiddenGroups} onSwitch={switchWords} isOpen={isMenuOpen} onOpen={setMenuOpen} />
      </div>
      <GroupSwitches
        counts={groups && { works: groups.works.length, "works sometimes": groups["works sometimes"].length, possible: groups.possible.length }}
        hidden={hiddenGroups}
        onToggle={planner.toggleGroup}
      />
    </div>
  );
  return (
    <>
      {isOpenClass && <NoClass places={classPlaces} onChoose={planner.chooseClass} />}
      {build.mainSkill === null && <NoMainSkill />}
      <SuggestedOffHand match={match} onUse={planner.useOffHand} />
      <WantedStates states={states} onShow={showNode} />
      <div className="space-y-1 text-sm">
      <p className="text-foreground-soft">
        A clear mark shows a node that works for a word in “Show”. A weaker mark shows a node that works with a condition, or that is possible with one more thing. A bright ring shows your lock. Move to a node to see why.
      </p>
      <p role="status" className="text-warning">{on.size === 0 && "No word in “Show” is selected. The tree shows all nodes without a mark for your build. The search and your locks still have their marks."}</p>
      <div role="status">{hiddenOnes && <HiddenNotice found={hiddenOnes} onShow={(hidden) => hidden.forEach(planner.toggleGroup)} />}</div>
      </div>
      <TreeCanvas
        data={data}
        tree={tree}
        picture={picture}
        label={isOpenClass ? "Passive tree without a class" : `Passive tree of ${className}${ascendancy === undefined ? "" : `, ${ascendancy.name}`}`}
        results={found}
        answers={visible}
        match={match}
        locked={locked}
        locks={lockIds}
        problem={noClass ? "No class can have all of your locks. See “Your locks” below the tree." : check?.answer === "not possible" ? "One character cannot have all of your locks. See “Your locks” below the tree." : undefined}
        onLock={lockNode}
        onPress={(node) => setTarget((before) => selectionAfterClick(before, node))}
        onShow={showNode}
        target={target}
        frameRef={frameRef}
        bar={bar}
        isListOpen={isListOpen}
        isMenuOpen={isMenuOpen}
        isSearch={results !== undefined}
      />
      <YourLocks
        locks={locks}
        check={check ?? { done: classChecks, all: data.classes.length }}
        points={effects.points}
        classesOf={(id) => byLock.get(id)?.classNodes?.find(({ contentId }) => contentId === id)?.classes}
        answerOf={(id) => {
          const [node] = lockedNodes(byLock, [id]);
          return node && match.node(node);
        }}
        onShow={showNode}
        onRemove={toggleLock}
      />
    </>
  );
}
