import { expect, it, vi } from "vitest";
import { watchPress } from "./press.js";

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
