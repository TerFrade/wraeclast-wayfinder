import { describe, expect, it, vi } from "vitest";
import { lostFocus, onSingleClick, watchPress } from "./press.js";

it("lets a commit wait until the click of a pressed mouse button is over", () => {
  const target = new EventTarget();
  const log: string[] = [];
  const later: (() => void)[] = [];
  const press = watchPress(target, new EventTarget(), (run) => later.push(run));
  const commit = () => press.run(() => log.push("commit"));

  commit();
  expect(log).toEqual(["commit"]);

  log.length = 0;
  target.dispatchEvent(new Event("mousedown"));
  commit();
  expect(log).toEqual([]);
  target.dispatchEvent(new Event("mouseup"));
  log.push("click");
  later.forEach((run) => run());
  expect(log).toEqual(["click", "commit"]);

  // Without a mouse button, for example with the Tab key, there is no wait.
  commit();
  expect(log).toEqual(["click", "commit", "commit"]);

  target.dispatchEvent(new Event("mousedown"));
  target.dispatchEvent(new Event("dragend"));
  commit();
  expect(log).toHaveLength(4);
  press.stop();
  target.dispatchEvent(new Event("mousedown"));
  commit();
  expect(log).toHaveLength(5);
});

it("ends the wait when the window loses the focus, but not when a field does", () => {
  const target = new EventTarget();
  const view = new EventTarget();
  const listen = vi.spyOn(view, "addEventListener");
  const log: string[] = [];
  const press = watchPress(target, view, (run) => run());
  const commit = () => press.run(() => log.push("commit"));
  // With capture, the window also gets the blur of each field.
  expect(listen.mock.calls.map(([name, , capture]) => [name, Boolean(capture)])).toEqual([["blur", false]]);

  target.dispatchEvent(new Event("mousedown"));
  commit();
  expect(log).toEqual([]);
  view.dispatchEvent(new Event("blur"));
  expect(log).toHaveLength(1);
  commit();
  expect(log).toHaveLength(2);

  target.dispatchEvent(new Event("mousedown"));
  press.stop();
  commit();
  view.dispatchEvent(new Event("blur"));
  expect(log).toHaveLength(2);
});

it("sees a lost focus only when the page removed the control", () => {
  const body = {};
  const nowhere = { activeElement: body, body };
  expect(lostFocus({ isConnected: false }, nowhere)).toBe(true);
  expect(lostFocus({ isConnected: false }, { activeElement: null, body })).toBe(true);
  // Safari: the button is still there, but a click did not give it the focus.
  expect(lostFocus({ isConnected: true }, nowhere)).toBe(false);
  expect(lostFocus(null, nowhere)).toBe(false);
  // Something else has the focus now.
  expect(lostFocus({ isConnected: false }, { activeElement: {}, body })).toBe(false);
});

describe("a button that a click replaces", () => {
  it.each([
    { name: "the keyboard", detail: 0, runs: 1 },
    { name: "a single click", detail: 1, runs: 1 },
    { name: "the second click of a double click", detail: 2, runs: 0 },
    { name: "a third fast click", detail: 3, runs: 0 },
  ])("runs $runs times for $name", ({ detail, runs }) => {
    const action = vi.fn();
    const preventDefault = vi.fn();
    onSingleClick(action)({ detail, preventDefault });
    expect(action).toHaveBeenCalledTimes(runs);
    // The default action of a submit button starts the preview.
    expect(preventDefault).toHaveBeenCalledTimes(1 - runs);
  });
});
