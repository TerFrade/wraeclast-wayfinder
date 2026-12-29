import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { App } from "./app.js";
import { initialChoices } from "./form.js";
import { InfoContent } from "./info-box.js";
import { loadLocalPreviewData } from "./local-preview-data.js";
import { initialState, type GuideState, type PlannerState } from "./planner-actions.js";
import { SampleGuideView, SampleSkillInfoContent, SupportInfoContent } from "./sample-guide.js";
import type { Planner } from "./use-planner.js";

const data = loadLocalPreviewData();
const samples = data.sampleGuides!;
const campaign = data.campaign!;
/** Only the guide. The full page is slow, so a test makes it only when it needs the parts around the guide. */
const view = (guide: Partial<GuideState> = {}) =>
  renderToStaticMarkup(<SampleGuideView guide={{ samples, campaign, ...initialState.guide, ...guide, change: () => undefined }} />);
/** The full page. */
const page = (guide: Partial<GuideState> = {}, choices: Partial<PlannerState["choices"]> = {}) =>
  renderToStaticMarkup(
    <App
      start={{
        ...initialState,
        snapshot: { status: "ready", data },
        view: "guide",
        choices: { ...initialChoices, mainSkill: "Arc", ...choices },
        guide: { ...initialState.guide, ...guide },
      }}
    />,
  );
const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&#x27;", "'")
    .replaceAll("&quot;", '"')
    .replace(/\s+/g, " ");
const contentOf = (markup: string) => markup.match(/<section aria-labelledby="view-heading".*?(?=<aside)/s)![0];
const pressed = (markup: string) => [...markup.matchAll(/<button[^>]*aria-pressed="true"[^>]*><svg.*?<\/button>/gs)].map(([button]) => text(button).trim());
const buttonsOf = (markup: string) => [...markup.matchAll(/<button[^>]*aria-haspopup="dialog"[^>]*>(.*?)<\/button>/gs)].map((match) => text(match[1]!).trim());
/** The first card of the page. */
const cardOf = (markup: string) => markup.slice(markup.indexOf('aria-label="Sample"'), markup.indexOf(">How the skills work together<"));
/** The skills in the first card: the text of the title row, and the text of each socket line. */
const skillsOf = (markup: string) =>
  [...cardOf(markup).matchAll(/<h3.*?<\/ul>/gs)].map(([skill]) => ({
    markup: skill,
    title: text(skill.slice(0, skill.indexOf("<ul"))).trim(),
    rows: [...skill.matchAll(/<li.*?<\/li>/gs)].map(([row]) => text(row).trim()),
  }));
const acts = samples.flatMap((sample) => sample.acts.map((act) => ({ sampleId: sample.id, act: act.act, record: act })));
const allSupports = [...new Map(acts.flatMap(({ record }) => record.skills.flatMap(({ supports }) => supports.flatMap(({ first, alternative }) => [first, alternative]))).map((support) => [support.id, support])).values()];
const every = samples.flatMap(({ id, acts }) => acts.flatMap(({ act }) => (["setup", "tree", "rewards"] as const).map((tab) => ({ sampleId: id, act, tab }))));

describe("the sample guide", () => {
  it("shows the notice and the heading in each sample, act and tab", () => {
    expect(every).toHaveLength(12);
    for (const guide of every) {
      const markup = view(guide);
      expect(markup).toMatch(/<h2 id="view-heading" tabindex="-1"[^>]*>Sample guide<\/h2>/i);
      expect(text(markup)).toContain("This is a sample. It is not your build. It does not use your choices.");
    }
  });

  it("shows the way back in the steps, the panel and the bar", () => {
    for (const tab of ["setup", "tree", "rewards"] as const) {
      const markup = page({ tab });
      expect(markup.match(/<button[^>]*>Back to skills<\/button>/g)).toHaveLength(2);
      expect(markup).toMatch(/<button[^>]*>1\. Your choices<\/button>/);
      expect(markup).toMatch(/<button[^>]*>2\. Skills<\/button>/);
      expect(markup).not.toContain("Edit choices");
      const ids = [...markup.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]!);
      expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
    }
  });

  it("gives the state of the three selections with aria-pressed and an icon", () => {
    expect(pressed(view())).toEqual(["Sorceress with Spark", "Skill setup", "Act 1"]);
    expect(pressed(view({ sampleId: "cyclone", act: 2, tab: "tree" }))).toEqual(["Duelist with Cyclone", "Tree"]);
    for (const name of ["Sample", "Part of the guide", "Act"]) expect(view()).toContain(`role="group" aria-label="${name}"`);
  });

  it("shows the class, the weapon, the skills and both supports of each row", () => {
    const names = (sampleId: string, act: number) => {
      const skills = skillsOf(view({ sampleId, act }));
      return skills.map(({ title, rows }) => [title, ...rows.map((row) => row.match(/^Socket \d First choice (.*) or Alternative (.*)$/)!.slice(1).join(" / "))]);
    };
    expect(names("spark", 1)).toEqual([
      ["Spark Main skill Gem level 1 or higher", "Arcane Surge / Unleash", "Controlled Destruction / Chain I"],
      ["Flame Wall Second skill Gem level 1 or higher", "Prolonged Duration I / Efficiency I", "Rapid Casting I / Fortress I"],
    ]);
    expect(names("spark", 2)).toEqual([
      ["Spark Main skill Gem level 1 or higher", "Considered Casting / Unleash", "Living Lightning I / Chain I"],
      ["Orb of Storms Second skill Gem level 5 or higher", "Overabundance I / Hourglass", "Lightning Attunement / Magnified Area I"],
    ]);
    expect(names("cyclone", 1)).toEqual([
      ["Bloodied Blade Main skill Temporary Gem level 1 or higher", "Rapid Attacks I / Vampirism", "Brutality I / Impaling Blade I"],
      ["Earthrend Second skill Gem level 3 or higher", "Upheaval / Galvanising Blades I", "Magnified Area I / Execute I"],
    ]);
    expect(names("cyclone", 2)).toEqual([
      ["Cyclone Main skill Gem level 7 or higher", "Brutality II / Momentum", "Magnified Area I / Concentrated Area"],
      ["Rending Dash Second skill Gem level 5 or higher", "Sharpened Blades / Dismember I", "Magnified Area I / Second Wind I"],
    ]);
    expect(text(view({ sampleId: "spark" }))).toContain("Class Sorceress Weapon No weapon requirement listed");
    expect(text(view({ sampleId: "cyclone" }))).toContain("Class Duelist Weapon Two Hand Sword");
  });

  it("shows both skills and all eight supports in the first card, without a dropdown", () => {
    for (const { sampleId, act, record } of acts) {
      const markup = view({ sampleId, act });
      expect(markup).not.toMatch(/<details|<summary/);
      const skills = skillsOf(markup);
      expect(skills).toHaveLength(2);
      const names = record.skills.flatMap((skill) => [skill.name, ...skill.supports.flatMap(({ first, alternative }) => [first.name, alternative.name])]);
      expect(names).toHaveLength(10);
      // Each name is a button that opens the box, and the page has no other such button.
      expect(buttonsOf(cardOf(markup))).toEqual(names);
      expect(buttonsOf(markup)).toEqual(names);
      expect(text(cardOf(markup))).toContain(
        `The setup near the end of Act ${act}. Each line is one support socket: use the first choice, or the alternative after it. Select a name to see its details.`,
      );
      expect(text(markup)).not.toMatch(/Each act shows|The first choice is a start|support sockets/);
    }
  });

  it("gives each support its socket and its label at each width", () => {
    for (const { sampleId, act } of acts) {
      for (const { markup, rows } of skillsOf(view({ sampleId, act }))) {
        expect(rows.map((row) => row.match(/^Socket \d/)![0])).toEqual(["Socket 1", "Socket 2"]);
        // The branch lines replace the visible name of the socket. A screen reader still gets it.
        expect([...markup.matchAll(/<p class="sr-only">(.*?)<\/p>/g)].map((match) => match[1])).toEqual(["Socket 1", "Socket 2"]);
        // The order shows which support is the first choice. Only a screen reader gets the labels.
        expect([...markup.matchAll(/<span class="sr-only">(.*?)<\/span>/g)].map((match) => match[1])).toEqual(["First choice", "Alternative", "First choice", "Alternative"]);
        expect(text(markup.replaceAll(/<(p|span) class="sr-only">.*?<\/\1>/g, ""))).not.toMatch(/Socket|First choice|Alternative/);
        // The sockets share the columns of the list, so each "or" is in one line.
        expect(markup).toMatch(/<ul [^>]*class="[^"]*sm:grid-cols-\[auto_4rem_auto\]/);
        expect(markup.match(/<li class="[^"]*sm:grid-cols-subgrid/g)).toHaveLength(2);
        // The lines beside "or" are only CSS, and they are horizontal at each width.
        const dividers = [...markup.matchAll(/<p class="([^"]*)">or<\/p>/g)].map((match) => match[1]!);
        expect(dividers).toHaveLength(2);
        for (const divider of dividers) expect(divider).not.toContain("sm:");
      }
    }
  });

  it("draws the branch lines only with CSS, for each number of sockets", () => {
    const [sample] = samples;
    const [act] = sample!.acts;
    const [main] = act!.skills;
    for (const count of [1, 2, 3, 5]) {
      const supports = Array.from({ length: count }, (_, index) => {
        const { first, alternative } = main!.supports[index % 2]!;
        return { first: { ...first, id: `${first.id} ${index}` }, alternative };
      });
      const changed = [{ ...sample!, acts: [{ ...act!, skills: [{ ...main!, supports }] }] }];
      const [skill] = skillsOf(view({ samples: changed } as Partial<GuideState>));
      expect(skill!.rows.map((row) => row.match(/^Socket \d/)![0])).toEqual(supports.map((_, index) => `Socket ${index + 1}`));
      const lines = [...skill!.markup.matchAll(/<li class="([^"]*)">(.*?)<\/li>/gs)];
      expect(lines).toHaveLength(count);
      // The same rule applies to each socket, and CSS finds the last one.
      expect(new Set(lines.map((match) => match[1])).size).toBe(1);
      expect(lines[0]![1]).toMatch(/not-last:before:bottom-0 last:before:h-/);
      expect(lines[0]![1]).toMatch(/after:h-px after:w-4 after:bg-/);
      // No element for a line: a socket has only its name, the two supports and "or".
      for (const line of lines) expect(line[2]!.match(/<(?!\/|span|button)\w+/g)).toEqual(["<p", "<p", "<p", "<p"]);
    }
  });

  it("does not skip a heading level", () => {
    for (const guide of every) {
      const levels = [...view(guide).matchAll(/<h(\d)/g)].map((match) => Number(match[1]));
      expect(levels[0]).toBe(2);
      levels.slice(1).forEach((level, index) => expect(level - levels[index]!).toBeLessThanOrEqual(1));
    }
  });

  it("shows each gain, cost and explanation of all supports in the box", () => {
    expect(allSupports).toHaveLength(27);
    for (const support of allSupports) {
      const box = renderToStaticMarkup(<SupportInfoContent support={support} />);
      const { name, gains, costs, howItWorks } = support;
      const parts = [
        ...(gains.length > 0 ? ["Gains", ...gains] : []),
        "Costs",
        ...(costs.length > 0 ? costs : ["No cost in the game text."]),
        ...(howItWorks.length > 0 ? ["How it works", ...howItWorks] : []),
      ];
      expect(text(box).trim(), name).toBe([name, ...parts].join(" ").replace(/\s+/g, " "));
    }
    // The data has each case: no gain, no cost and no explanation.
    for (const key of ["gains", "costs", "howItWorks"] as const) expect(allSupports.some((support) => support[key].length === 0), key).toBe(true);
  });

  it("shows the gem level and each description of a skill in the box", () => {
    for (const skill of acts.flatMap(({ record }) => record.skills)) {
      expect(skill.descriptions.length, skill.name).toBeGreaterThan(0);
      const box = renderToStaticMarkup(<SampleSkillInfoContent skill={skill} />);
      expect(text(box).trim()).toBe([skill.name, `Gem level ${skill.gemLevel} or higher`, "Description", ...skill.descriptions].join(" ").replace(/\s+/g, " "));
    }
  });

  it("shows each check with an icon and a word", () => {
    for (const { sampleId, act, tab } of every) {
      if (tab !== "setup") continue;
      const content = view({ sampleId, act });
      const checks = [...content.slice(content.indexOf(">Checks<")).matchAll(/<li[^>]*><svg.*?<\/li>/gs)].map(([row]) => text(row));
      expect(checks).toHaveLength(8);
      expect(checks.filter((row) => / Yes /.test(row))).toHaveLength(7);
      expect(checks.filter((row) => / Not known /.test(row))).toEqual([expect.stringMatching(/Attribute requirement Not known The first choices need \d+/)]);
      expect(text(content)).toContain('for each combination of the choices. A "Yes" does not say that the build is strong. The choices do not come from a damage calculation.');
      expect(text(content)).toContain("How the skills work together");
      expect(text(content)).toContain("The game text of");
    }
  });

  it("says why Bloodied Blade is temporary in Act 1, and what changes in Act 2", () => {
    const first = text(view({ sampleId: "cyclone", act: 1 }));
    expect(first).toContain("Why Bloodied Blade is temporary");
    expect(first).toContain("Cyclone replaces Bloodied Blade in Act 2, when gem level 7 is available.");
    expect(first).not.toContain("Changes from Act");
    const second = text(view({ sampleId: "cyclone", act: 2 }));
    expect(second).toContain("Changes from Act 1 New skills: Cyclone, Rending Dash Removed skills: Bloodied Blade, Earthrend Removed supports: ");
    expect(second).not.toContain("New supports");
    expect(second).not.toContain("is temporary");
    for (const act of [1, 2]) expect(text(view({ sampleId: "spark", act }))).not.toContain("temporary");
  });

  it("shows the notice of the tree in the tab Tree, and no act buttons", () => {
    const markup = view({ tab: "tree" });
    expect(text(markup)).toContain("This is the full passive tree. It shows no recommended route yet.");
    expect(text(markup)).toContain("The passive tree loads.");
    expect(markup).not.toContain('aria-label="Act"');
    expect(buttonsOf(markup)).toEqual([]);
    expect(text(markup)).not.toContain("First choice");
    expect(text(markup)).not.toContain("Checks");
  });

  describe("the part Campaign rewards", () => {
    const rewards = (rewardsAct: number, guide: Partial<GuideState> = {}) => view({ tab: "rewards", rewardsAct, ...guide });
    const CHOICE_TEXT =
      "Some rewards let you choose one option. New in 1.0.0: you can change this choice when you respec on the passive tree, at an NPC who offers it, for example the Hooded One. Choose what helps you in the campaign, and change it later for your endgame build. This page does not recommend an option yet.";
    /** The text of one part below the first card. */
    const partOf = (markup: string, title: string) =>
      text([...markup.matchAll(/<section aria-labelledby.*?<\/section>/gs)].map(([part]) => part.replace(/^<section aria-labelledby="view-heading".*(?=<section)/s, "")).find((part) => part.includes(`>${title}</h3>`))!).trim();

    it("shows the rewards, the points and the totals of the six acts", () => {
      expect(campaign.acts.map(({ act }) => act)).toEqual([1, 2, 3, 4, 5, 6]);
      for (const { act, rewards: records, passivePoints, totals } of campaign.acts) {
        const markup = rewards(act);
        expect(text(markup)).toContain("These rewards are the same for each character. They are permanent.");
        expect(partOf(markup, "Permanent rewards")).toBe(
          ["Permanent rewards", ...(records.length === 0 ? ["No permanent stat reward in this act."] : [CHOICE_TEXT]), ...records.flatMap(({ name, place, effects, options }) => [
            name, ...(options.length > 0 ? ["Choose one"] : []), place, ...effects, ...options.flatMap((option, index) => [...(index > 0 ? ["or"] : []), `${option.name}:`, ...option.effects]),
          ])].join(" "),
        );
        expect(partOf(markup, "Passive points")).toBe(
          ["Passive points", ...passivePoints.flatMap(({ name, place, points }) => [`${name}:`, points, place]), "Each point gives you one more passive on the tree. Use it as a normal passive point, or as a weapon set point."].join(" "),
        );
        expect(partOf(markup, `Total at the end of Act ${act}`)).toBe(
          [`Total at the end of Act ${act}`, ...totals.flatMap((row) => [`${row.name}:`, row.text]), "The totals do not include gear, the passive tree and the open choices. More ascendancy points come in the endgame."].join(" "),
        );
        // The part has no control for an option, and no name that opens the box.
        expect(markup).not.toMatch(/<input|<select/);
        expect(buttonsOf(markup)).toEqual([]);
      }
    });

    it("shows each option of a choice, and says that the player can change it with a respec", () => {
      expect(partOf(rewards(2), "Permanent rewards")).toContain(
        "Clan Relics Choose one Valley of the Titans Kabala Clan Relic: +1 Charm Slot 30% increased Charm Charges gained or Sun Clan Relic: +1 Charm Slot 30% increased Charm Effect Duration",
      );
      for (const act of [1, 2, 3, 4, 5]) expect(partOf(rewards(act), "Permanent rewards")).toContain(CHOICE_TEXT);
      expect(partOf(rewards(6), "Permanent rewards")).not.toContain("respec");
      expect(partOf(rewards(3), "Permanent rewards")).toContain("25% increased Mana Regeneration Rate");
      expect(partOf(rewards(4), "Permanent rewards")).toContain(
        "Goddess of Justice Choose one Solitary Confinement (poe2db) or Abandoned Prison (Maxroll). The sources do not agree. Goddess of Justice: 30% increased Life Recovery from Flasks or Goddess of Justice: 30% increased Mana Recovery from Flasks",
      );
    });

    it("shows Act 6 with no permanent stat reward and with no gem levels", () => {
      expect(partOf(rewards(6), "Permanent rewards")).toBe("Permanent rewards No permanent stat reward in this act.");
      const total = partOf(rewards(6), "Total at the end of Act 6");
      expect(total).not.toMatch(/gem level/i);
      expect(total).toContain("Passive points: 24 from the campaign, plus 1 for each level after level 1 Ascendancy points: 4 from the campaign Spirit: +100");
    });

    it("shows the sources, the date and that nobody checked the facts in the game", () => {
      for (const { act } of campaign.acts) {
        const facts = partOf(rewards(act), "Where these facts come from");
        expect(facts).toContain("The names of the rewards, the options and the areas, and the values of the fixed rewards, come from the game data of patch 1.0.1 (RePoE). The values of the options come from the official passive tree, which also has the same reward names and the same values for the fixed rewards, but no names for the options or the areas.");
        expect(facts).not.toContain("Values of the options:");
        expect(facts).toContain("These facts come from community sources, read on 2026-12-24. Not checked in the game.");
        for (const row of ["Places of the rewards, and the enemies there: poe2db and Maxroll", "Names and places of the passive points: Maxroll", "Number of ascendancy points: Maxroll, read on 2026-12-29", "Points for each level: Path of Building", "Number of passive points: Maxroll and Path of Building", "Resistance penalty: Path of Building"]) expect(facts).toContain(row);
      }
    });

    it("has its own act selection", () => {
      const markup = rewards(5, { sampleId: "cyclone", act: 2 });
      expect(pressed(markup)).toEqual(["Duelist with Cyclone", "Campaign rewards", "Act 5"]);
      expect(markup).toContain('role="group" aria-label="Act of the campaign rewards"');
      expect(pressed(view({ sampleId: "cyclone", act: 2, rewardsAct: 5 }))).toEqual(["Duelist with Cyclone", "Skill setup", "Act 2"]);
      // The act of the other part changes nothing.
      expect(view({ act: 2, rewardsAct: 5 })).toBe(view({ act: 2, rewardsAct: 1 }));
      expect(rewards(5, { act: 2 })).toBe(rewards(5, { act: 1 }));
    });
  });

  it("does not use the choices of the player, on the page and in the box", () => {
    const other = { mainSkill: "Ice Strike", weapon: "Quarterstaves", characterClass: "Monk" };
    // The box of a sample name must not read the information about the build of the player.
    const info = new Proxy({} as Planner["info"], {
      get: () => {
        throw new Error("The box used the build of the player.");
      },
    });
    const box = <SupportInfoContent support={allSupports[0]!} />;
    expect(renderToStaticMarkup(<InfoContent target={{ kind: "sample", content: box }} info={info} />)).toBe(renderToStaticMarkup(box));
    expect(() => renderToStaticMarkup(<InfoContent target={{ kind: "skill", id: "any" }} info={info} />)).toThrow("used the build of the player");
    // The page gives the view only its samples and selections, so one page with other choices is sufficient.
    const guide = { sampleId: "cyclone", act: 2 };
    const markup = page(guide, other);
    expect(text(markup)).toMatch(/Your build.*Ice Strike/);
    // React makes the IDs of the headings from their place on the page.
    const withoutIds = (part: string) => part.replaceAll(/ (id|aria-labelledby)="[^"]*"/g, "");
    expect(withoutIds(contentOf(markup))).toBe(withoutIds(view(guide)));
  });
});
