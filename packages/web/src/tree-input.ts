// The rules for the mouse, the fingers and the keys on the passive tree (D-135, D-139). It has no access to the page and no clock, so tests can prove the rules.
// Mouse and pen: the tree becomes active when the mouse moves over it. The wheel then zooms. The tree stops when the mouse leaves it.
// A scroll of the page goes past the tree: the tree becomes active only when the wheel stopped for a short time and the mouse then moves.
// Escape gives the wheel to the page until the mouse leaves the tree. A click or a drag always makes the tree active.
// A click or a tap that closes the menu "Show" or the list of the search only closes it. It can show the information, but it locks nothing. A drag moves the tree as usual.
// Touch: the page scrolls until a tap makes the tree active. The fingers then move it. A tap outside stops it. This first tap only shows the information. The next tap locks a node (decision 27).

export interface Point {
  x: number;
  y: number;
}

export type PointerKind = "mouse" | "touch";

interface PressedPointer {
  id: number;
  kind: PointerKind;
  at: Point;
}

export interface TreeInput {
  /** The wheel zooms. */
  active: boolean;
  /** The fingers move the tree. Only a tap permits this, not a mouse on a computer that also has a touch screen. */
  fingers: boolean;
  /** Escape stopped the tree. A movement of the mouse does not make it active. */
  stopped: boolean;
  /** The time of the last wheel event that can be a scroll of the page, in ms. */
  wheelAt: number;
  /** At most two. */
  pointers: readonly PressedPointer[];
  /** The press can still be a click or a tap: one pointer, almost no movement and no hold. */
  isClick: boolean;
  /** The menu "Show" or the list of the search was open at the start of the press, so the press closes it. */
  closes: boolean;
  /** The finger showed the information of a node. Until it goes up, no finger moves or zooms the tree. A second finger outside the information closes the information. */
  held: boolean;
}

export type InputEvent =
  /** closes: the press closes the menu "Show" or the list of the search. */
  | { type: "down"; id: number; kind: PointerKind; at: Point; closes?: boolean }
  | { type: "move"; id: number; at: Point }
  /** outside: the pointer is not on the tree at the end of the press. */
  | { type: "up"; id: number; outside: boolean }
  /** The browser took the pointer, for example to scroll the page. */
  | { type: "cancel"; id: number }
  /** The finger stayed on one place and showed the information of a node. */
  | { type: "hold" }
  /** The mouse is over the tree and no button is down. moved: the mouse has a real movement. The browser also sends this event when the page scrolls below the mouse. */
  | { type: "hover"; time: number; moved: boolean }
  /** A wheel event on any part of the page, without Ctrl. A touchpad continues to send these events after the fingers stop. */
  | { type: "wheel"; time: number }
  /** The mouse came to the tree. */
  | { type: "enter" }
  /** The mouse left the tree. */
  | { type: "leave" }
  | { type: "escape" }
  /** A press outside the tree. */
  | { type: "stop" };

/** What the tree must do after an event. */
export type InputEffect = { type: "move"; right: number; down: number } | { type: "pinch"; before: readonly [Point, Point]; after: readonly [Point, Point] };

export const START_INPUT: TreeInput = { active: false, fingers: false, stopped: false, wheelAt: -Infinity, pointers: [], isClick: false, closes: false, held: false };

/** A scroll of the page stopped when no wheel event came for this time, in ms. */
export const WHEEL_PAUSE = 250;

/** A press with a longer movement is not a click, in CSS pixels. A finger is less exact than a mouse. */
export const CLICK_MOVEMENT: Readonly<Record<PointerKind, number>> = { mouse: 4, touch: 10 };

/** The state after the mouse left the tree. */
const LEFT = { active: false, fingers: false, stopped: false };

export function nextInput(input: TreeInput, event: InputEvent): { input: TreeInput; effect?: InputEffect } {
  const { pointers } = input;
  switch (event.type) {
    case "down": {
      if (input.held) return { input };
      const others = pointers.filter(({ id }) => id !== event.id);
      if (others.length === 2 || others.some(({ kind }) => kind !== event.kind)) return { input };
      return { input: { ...input, active: input.active && (event.kind === "mouse" || input.fingers), pointers: [...others, { id: event.id, kind: event.kind, at: event.at }], isClick: others.length === 0, closes: event.closes === true } };
    }
    case "move": {
      const from = pointers.find(({ id }) => id === event.id);
      if (from === undefined || input.held) return { input };
      // The position stays the same until the movement is too long for a click. The first movement of the tree then includes all of it.
      if (input.isClick && Math.hypot(event.at.x - from.at.x, event.at.y - from.at.y) <= CLICK_MOVEMENT[from.kind]) return { input };
      // A drag with the mouse makes the tree active. A finger scrolls the page until a tap.
      const starts = from.kind === "mouse" && input.isClick;
      const next: TreeInput = {
        ...input,
        active: input.active || starts,
        stopped: input.stopped && !starts,
        pointers: pointers.map((one) => (one === from ? { ...one, at: event.at } : one)),
        isClick: false,
      };
      if (!next.active) return { input: next };
      const [first, second] = pointers;
      if (second === undefined) return { input: next, effect: { type: "move", right: event.at.x - from.at.x, down: event.at.y - from.at.y } };
      return { input: next, effect: { type: "pinch", before: [first!.at, second.at], after: [next.pointers[0]!.at, next.pointers[1]!.at] } };
    }
    case "up": {
      const pointer = pointers.find(({ id }) => id === event.id);
      if (pointer === undefined) return { input };
      const rest = pointers.filter((one) => one !== pointer);
      // A click or a tap ends here. The view (tree-view.tsx) locks the node at this position or removes its lock.
      if (input.isClick) return { input: { ...input, active: true, fingers: input.fingers || pointer.kind === "touch", stopped: false, pointers: rest, isClick: false } };
      const next: TreeInput = { ...input, pointers: rest, held: false };
      return { input: pointer.kind === "mouse" && event.outside ? { ...next, ...LEFT } : next };
    }
    case "cancel": {
      const rest = pointers.filter(({ id }) => id !== event.id);
      return { input: { ...input, pointers: rest, isClick: false, held: input.held && rest.length > 0 } };
    }
    case "hold":
      return { input: { ...input, isClick: false, held: true } };
    case "hover":
      return { input: event.moved && !input.active && !input.stopped && pointers.length === 0 && event.time - input.wheelAt >= WHEEL_PAUSE ? { ...input, active: true } : input };
    case "wheel":
      // An active tree uses the wheel, so its own zoom is not a scroll of the page. After a tap, the mouse can be outside the tree.
      return { input: input.active && !input.fingers ? input : { ...input, wheelAt: event.time } };
    case "enter":
      // Escape can come while the mouse is not over the tree. A tap is only for the fingers: a scroll of the page with the mouse must go past the tree.
      return { input: pointers.length === 0 && (input.stopped || input.fingers) ? { ...input, active: input.active && !input.fingers, fingers: false, stopped: false } : input };
    case "leave":
      // A drag that goes outside continues. The event "up" then says where it stopped.
      return { input: pointers.some(({ kind }) => kind === "mouse") ? input : { ...input, ...LEFT } };
    case "escape":
      return { input: { ...input, active: false, fingers: false, stopped: true, isClick: false } };
    case "stop":
      return { input: { ...input, active: false, fingers: false, isClick: false } };
  }
}

/** A click or a tap can lock a node or remove its lock. "before" is the state before the event "up". The first tap of a finger only makes the tree active. */
export const pressLocks = (before: TreeInput, kind: PointerKind): boolean => !before.closes && (kind === "mouse" || before.fingers);

/** The browser gives a pinch on a touchpad as a wheel with the Ctrl key. */
export const wheelZooms = ({ active }: TreeInput, ctrlKey: boolean): boolean => active || ctrlKey;

/** The number of wheel units that doubles the zoom. One step of a usual wheel is 100. */
const WHEEL_DOUBLE = 300;
/** The steps of a pinch are much smaller than the steps of a wheel. */
const PINCH_DOUBLE = 70;
const LARGEST_PINCH_STEP = 50;
const WHEEL_LINE = 33;

export function wheelFactor({ deltaY, deltaMode, ctrlKey }: Pick<WheelEvent, "deltaY" | "deltaMode" | "ctrlKey">): number {
  const delta = deltaMode === 0 ? deltaY : deltaY * WHEEL_LINE;
  return 2 ** (-delta / (ctrlKey && Math.abs(delta) < LARGEST_PINCH_STEP ? PINCH_DOUBLE : WHEEL_DOUBLE));
}

export const ZOOM_STEP = 1.5;
/** The movement for one press of an arrow key, in CSS pixels. */
const KEY_MOVEMENT = 80;

/** What a key does when the tree has the focus. The arrow right shows more of the right side, so the tree moves to the left. */
export function keyAction({ key, ctrlKey, altKey, metaKey }: Pick<KeyboardEvent, "key" | "ctrlKey" | "altKey" | "metaKey">): { right: number; down: number } | { factor: number } | undefined {
  // These keys belong to the browser, for example Ctrl and plus.
  if (ctrlKey || altKey || metaKey) return undefined;
  switch (key) {
    case "ArrowLeft": return { right: KEY_MOVEMENT, down: 0 };
    case "ArrowRight": return { right: -KEY_MOVEMENT, down: 0 };
    case "ArrowUp": return { right: 0, down: KEY_MOVEMENT };
    case "ArrowDown": return { right: 0, down: -KEY_MOVEMENT };
    // The plus is on the same key as "=" on many keyboards.
    case "+": case "=": return { factor: ZOOM_STEP };
    case "-": return { factor: 1 / ZOOM_STEP };
    default: return undefined;
  }
}
