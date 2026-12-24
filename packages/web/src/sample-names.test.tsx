import type { ComponentProps, ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { loadLocalPreviewData } from "./local-preview-data.js";
import { initialState, type GuideState } from "./planner-actions.js";
import { SampleGuideView, SampleSkillInfoContent, SupportInfoContent } from "./sample-guide.js";

interface Opened {
  name: ReactNode;
  payload: { target: { kind: string; content?: ReactNode }; hasAction: boolean };
}
const opened = vi.hoisted((): Opened[] => []);

/** A static render does not show the box, so the mock records what each name gives to it. This file is separate, because the mock applies to the full file. */
vi.mock("@base-ui/react/popover", async (importOriginal) => {
  const { Popover } = await importOriginal<typeof import("@base-ui/react/popover")>();
  const Trigger = ({ children, payload }: { children: ReactNode; payload: Opened["payload"] }) => {
    opened.push({ name: children, payload });
    return <button type="button">{children}</button>;
  };
  return { Popover: { ...Popover, Trigger } };
});

/** A static render has no click, so the mock records the action of each selection button. */
const chips = vi.hoisted((): (() => void)[] => []);
vi.mock("./ui.js", async (importOriginal) => {
  const ui = await importOriginal<typeof import("./ui.js")>();
  const Chip = (props: ComponentProps<typeof ui.Chip>) => {
    chips.push(props.onClick as () => void);
    return <ui.Chip {...props} />;
  };
  return { ...ui, Chip };
});

it("changes only the act of the open part", () => {
  const { sampleGuides, campaign } = loadLocalPreviewData();
  /** The changes of the act buttons. They come after the buttons of the samples and of the parts. */
  const actChanges = (tab: GuideState["tab"]) => {
    chips.length = 0;
    const changes: Partial<GuideState>[] = [];
    renderToStaticMarkup(
      <SampleGuideView
        guide={{ samples: sampleGuides!, campaign: campaign!, ...initialState.guide, tab, change: (change) => changes.push(change) }}
      />,
    );
    chips.slice(sampleGuides!.length + 3).forEach((click) => click());
    return changes;
  };
  expect(actChanges("rewards")).toEqual([1, 2, 3, 4, 5, 6].map((rewardsAct) => ({ rewardsAct })));
  expect(actChanges("setup")).toEqual([{ act: 1 }, { act: 2 }]);
});

it("opens the sample box of its own record from each name", () => {
  const { sampleGuides, campaign } = loadLocalPreviewData();
  const samples = sampleGuides!;
  const markup = (content: ReactNode) => renderToStaticMarkup(content as ReactElement);
  let names = 0;
  for (const sample of samples) {
    for (const { act, skills } of sample.acts) {
      opened.length = 0;
      markup(<SampleGuideView guide={{ samples, campaign: campaign!, ...initialState.guide, sampleId: sample.id, act, change: () => undefined }} />);
      const expected = skills.flatMap((skill) => [
        { name: skill.name, box: markup(<SampleSkillInfoContent skill={skill} />) },
        ...skill.supports
          .flatMap(({ first, alternative }) => [first, alternative])
          .map((support) => ({ name: support.name, box: markup(<SupportInfoContent support={support} />) })),
      ]);
      expect(opened.map(({ payload }) => payload.target.kind)).toEqual(expected.map(() => "sample"));
      expect(opened.map(({ name, payload }) => ({ name, box: markup(payload.target.content) }))).toEqual(expected);
      names += opened.length;
    }
  }
  expect(names).toBe(40);
});
