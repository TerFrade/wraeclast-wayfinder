import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { App } from "./app.js";
import { initialChoices } from "./form.js";
import { loadLocalPreviewData } from "./local-preview-data.js";
import { initialState, type GuideState, type PlannerState } from "./planner-actions.js";
import { SampleGuideView } from "./sample-guide.js";

const data = loadLocalPreviewData();
const samples = data.sampleGuides!;
/** Only the guide. The full page is slow, so a test makes it only when it needs the parts around the guide. */
const view = (guide: Partial<GuideState> = {}) =>
  renderToStaticMarkup(<SampleGuideView guide={{ samples, ...initialState.guide, ...guide, change: () => undefined }} />);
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
/** The skills of the page: the text of the header, and the text of each support row. */
const skillsOf = (markup: string) =>
  [...markup.matchAll(/<details[^>]*open="".*?<\/details>/gs)].map(([skill]) => ({
    header: text(skill.match(/<summary.*?<\/summary>/s)![0]).trim(),
    rows: [...skill.matchAll(/<li.*?<\/li>/gs)].map(([row]) => text(row).trim()),
  }));
const every = samples.flatMap(({ id, acts }) => acts.flatMap(({ act }) => (["setup", "tree"] as const).map((tab) => ({ sampleId: id, act, tab }))));

describe("the sample guide", () => {
  it("shows the notice and the heading in each sample, act and tab", () => {
    expect(every).toHaveLength(8);
    for (const guide of every) {
      const markup = view(guide);
      expect(markup).toMatch(/<h2 id="view-heading" tabindex="-1"[^>]*>Sample guide<\/h2>/i);
      expect(text(markup)).toContain("This is a sample. It is not your build. It does not use your choices.");
    }
  });

  it("shows the way back in the steps, the panel and the bar", () => {
    for (const tab of ["setup", "tree"] as const) {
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
    expect(pressed(view({ sampleId: "cyclone", act: 2, tab: "tree" }))).toEqual(["Duelist with Cyclone", "Tree", "Act 2"]);
    for (const name of ["Sample", "Part of the guide", "Act"]) expect(view()).toContain(`role="group" aria-label="${name}"`);
  });

  it("shows the class, the weapon, the skills and both supports of each row", () => {
    const names = (sampleId: string, act: number) => {
      const skills = skillsOf(view({ sampleId, act }));
      return skills.map(({ header, rows }) => [header, ...rows.map((row) => [row.match(/^Support socket \d First choice (.*?) (?:Gains|Costs)/)![1], row.match(/ or Alternative (.*?) (?:Gains|Costs)/)![1]].join(" / "))]);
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

  it("shows the gains, the costs and how a support works in its row", () => {
    const [spark, wall] = skillsOf(view());
    expect(spark!.rows[0]).toBe(
      "Support socket 1 First choice Arcane Surge Gains Gain Arcane Surge after Spending a total of 40% of your Maximum Mana on Supported Skills Costs No cost in the game text. or " +
        "Alternative Unleash Gains Supported Skills Repeat 1 time per Seal broken Costs Supported Skills deal 50% less Damage when Repeating Cost multiplier: 150% " +
        "How it works Supported Skills have a maximum of 2 Seals Supported Spells gain a Seal every 200% of cast time",
    );
    // Fortress I has no gain, so the row has no heading for it.
    expect(wall!.rows[1]).toMatch(/Alternative Fortress I Costs Supported Skills deal 40% less damage with Hits How it works Walls from/);
  });

  it("shows each pair of supports as one socket, and says one time what the choices are", () => {
    for (const { sampleId, act, tab } of every) {
      if (tab === "tree") continue;
      const markup = view({ sampleId, act });
      const skills = [...markup.matchAll(/<details.*?<\/details>/gs)].map(([skill]) => skill);
      expect(skills).toHaveLength(2);
      for (const skill of skills) {
        expect([...skill.matchAll(/<h4[^>]*>(.*?)<\/h4>/gs)].map((match) => text(match[1]!))).toEqual([1, 2].map((socket) => `Support socket ${socket}`));
        expect(text(skill)).toContain("This skill has 2 support sockets. Use one support in each socket. Support socket 1 First choice");
        // The lines beside "or" are only CSS.
        expect(skill.match(/<p[^>]*>or<\/p>/g)).toHaveLength(2);
      }
      expect(text(markup).split("The first choice is a start. The alternative can change how the skill plays. These choices do not come from a damage calculation.")).toHaveLength(2);
    }
  });

  it("shows each check with an icon and a word", () => {
    for (const { sampleId, act, tab } of every) {
      if (tab === "tree") continue;
      const content = view({ sampleId, act });
      const checks = [...content.slice(content.indexOf(">Checks<")).matchAll(/<li[^>]*><svg.*?<\/li>/gs)].map(([row]) => text(row));
      expect(checks).toHaveLength(8);
      expect(checks.filter((row) => / Yes /.test(row))).toHaveLength(7);
      expect(checks.filter((row) => / Not known /.test(row))).toEqual([expect.stringMatching(/Attribute requirement Not known The first choices need \d+/)]);
      expect(text(content)).toContain('for each combination of the choices. A "Yes" does not say that the build is strong.');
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
    expect(second).toContain("Changes from Act 1 New skills Cyclone, Rending Dash Removed skills Bloodied Blade, Earthrend New supports Brutality II");
    expect(second).not.toContain("is temporary");
    for (const act of [1, 2]) expect(text(view({ sampleId: "spark", act }))).not.toContain("temporary");
  });

  it("shows only the notice of the tree in the tab Tree", () => {
    const markup = view({ tab: "tree" });
    expect(text(markup)).toContain("The passive tree is not available yet.");
    expect(skillsOf(markup)).toEqual([]);
    expect(text(markup)).not.toContain("Checks");
  });

  it("does not use the choices of the player, and has no name that opens the information box", () => {
    const other = { mainSkill: "Ice Strike", weapon: "Quarterstaves", characterClass: "Monk" };
    for (const guide of every) {
      const content = view(guide);
      // The only buttons are the selections.
      expect(content.match(/<button/g)).toHaveLength(6);
      expect(content.match(/<button[^>]*aria-pressed/g)).toHaveLength(6);
    }
    // The page gives the view only its samples and selections, so one page with other choices is sufficient.
    const guide = { sampleId: "cyclone", act: 2 };
    const markup = page(guide, other);
    expect(text(markup)).toMatch(/Your build.*Ice Strike/);
    // React makes the IDs of the headings from their place on the page.
    const withoutIds = (part: string) => part.replaceAll(/ (id|aria-labelledby)="[^"]*"/g, "");
    expect(withoutIds(contentOf(markup))).toBe(withoutIds(view(guide)));
  });
});
