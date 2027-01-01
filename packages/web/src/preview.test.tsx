import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PreviewData } from "../../data/src/preview/browser.js";
import { makeFilters } from "../../data/src/blueprint/filters.js";
import { additionalWeaponCheck, preferenceMatchLabels, scoreAdditionalSkills } from "./additional-skills.js";
import { App } from "./app.js";
import { initialChoices, MUST, toBuildIntent, type BuildChoices } from "./form.js";
import { MechanicInfoContent, SkillInfoContent } from "./info-box.js";
import { loadLocalPreviewData } from "./local-preview-data.js";
import {
  addFromList,
  addPreference,
  addSkill,
  initialState,
  removeFromList,
  removePreference,
  setPreferenceWeight,
  withPatch,
  type ListState,
  type Patch,
  type PlannerState,
} from "./planner-actions.js";
import { previewSkillList, rowWarnings } from "./skill-list.js";
import { skillMenus } from "./suggestions.js";
import { usePlanner } from "./use-planner.js";

const data = loadLocalPreviewData();
const menus = skillMenus(data);

const pick = (mechanic: string, weight: BuildChoices["preferences"][number]["weight"] = "high") => ({
  mechanic,
  weight,
});
const three = [pick("Chaining"), pick("Lightning", "medium"), pick("Repeatable")];
const arc: Partial<BuildChoices> = {
  mainSkill: "Arc",
  characterClass: "Monk",
  ascendancy: "Martial Artist",
  weapon: "Quarterstaves",
  preferences: three,
};
const optionOf = (label: string) => menus.additional.find((option) => option.label === label)!;
const add = (label: string, mode: "required" | "interested" = "required") => ({
  name: optionOf(label).skill.displayName,
  mode,
  selection: { recordId: optionOf(label).skill.id, snapshotId: data.snapshotId },
});

const stateWith = (choices: Partial<BuildChoices>, list: Partial<ListState> = {}): PlannerState => ({
  ...initialState,
  view: "list",
  choices: { ...initialChoices, ...choices },
  // The list starts closed. Most checks need its content.
  list: { ...initialState.list, isOpen: true, ...list },
});
const html = (state: Patch) => renderToStaticMarkup(<App start={{ snapshot: { status: "ready", data }, ...state }} />);
const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&#x27;", "'")
    .replaceAll("&quot;", '"')
    .replace(/\s+/g, " ");
/** The page with the list, or with the conflict that hides it. */
const listPage = (choices: Partial<BuildChoices>, list?: Partial<ListState>) => html(stateWith(choices, list));
const panelOf = (markup: string) => markup.match(/<aside.*?<\/aside>/s)![0];
const contentOf = (markup: string) => markup.match(/<section aria-labelledby="view-heading".*?(?=<aside)/s)![0];

const ascendancyPart = /<section aria-labelledby="ascendancy-skills".*?<\/section>/s;
/** The rows of the open groups. */
const rowsOf = (markup: string) => allRows(markup.replace(ascendancyPart, ""));
function allRows(markup: string) {
  return [...markup.matchAll(/<li class="flex flex-wrap items-center gap-x-4.*?<\/li>/gs)].map(([row]) => ({
    name: text(row.match(/<button[^>]*>([^<]*)<\/button>/)![1]!).trim(),
    chips: [...row.matchAll(/<span class="rounded-sm bg-card[^>]*>([^<]*)</g)].map((match) => match[1]!),
    button: row.match(/<button[^>]*aria-label="(?:Added: |Add )[^>]*>/)![0],
    text: text(row),
  }));
}

/** The values that the sections of the page get. */
function planner(state: Patch, snapshot: PreviewData = data) {
  let values: ReturnType<typeof usePlanner> | undefined;
  function Probe() {
    values = usePlanner({ status: "ready", data: snapshot }, state);
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return values!;
}
/** The information box of one record. */
/** One or more skills of each group with a specific text (D-105). */
const SPECIFIC: readonly (readonly [string, string])[] = [
  ["Shield Wall", "Requires: Armoured Shield"],
  ["Shield Throw", "Requires: Buckler, Targe (Path of Building); Bucklers, Thrown Shield, Targes (poe2db, unconfirmed datamine)"],
  ["Purity of Fire", "Comes from: Sceptre, item modifier"],
  ["Herald of Ash · Unique item, name unknown", "The normal version requires: Any Martial Weapon. Not confirmed for this version."],
  ["Rhoa Mount", 'The skill text says: "while you\'re wielding a Bow or Spear"'],
  ["Punch", 'The skill text says: "Perform an Unarmed Strike."'],
  ["Arcane Parry", 'The skill text says: "your next successful Parry will Trigger Arcane Wave"'],
  ["Scrap Collector", 'The skill text says: "your Traps and Grenades leave behind Scrap Remnants when they detonate"'],
  ["Keeper of the Flame", 'The skill text says: "The Keeper will use socketed Quarterstaff Skills."'],
];
const boxOf = (choices: Partial<BuildChoices>, label: string, snapshot: PreviewData = data) =>
  text(
    renderToStaticMarkup(
      <SkillInfoContent info={planner(stateWith(choices), snapshot).info.skill(optionOf(label).skill.id)!} />,
    ),
  );

describe("the steps, the panel and the bar", () => {
  const form = html({ ...stateWith(arc), view: "form" });
  const list = listPage(arc);

  it("shows the position, and says that the player has no guide of their own yet", () => {
    expect(form).toMatch(/<span aria-current="step"[^>]*>1\. Your choices<\/span>/);
    expect(form).toMatch(/<button[^>]*type="submit"[^>]*form="build-choices"[^>]*>2\. Skills<\/button>/);
    expect(list).toMatch(/<button[^>]*>1\. Your choices<\/button>/);
    expect(list).toMatch(/<span aria-current="step"[^>]*>2\. Skills<\/span>/);
    for (const page of [form, list]) {
      expect(text(page)).toContain("Your own guide is not available yet.");
      expect(page).toMatch(/<button[^>]*>3\. Tree<\/button>/);
    }
  });

  it("has the button for the sample guide on the list, also with a conflict, and not on the form", () => {
    const button = /<button[^>]*data-variant="outline"[^>]*>Open the sample guide<\/button>/;
    expect(list).toMatch(button);
    const conflict = listPage({ ...arc, neverUse: ["Lightning"], preferences: [] });
    expect(conflict).not.toContain('id="list-heading"');
    expect(conflict).toMatch(button);
    expect(form).not.toContain("sample guide");
  });

  it("disables step 2 and the button only for a reason that the page shows", () => {
    const blocked = html({ ...stateWith({ ...arc, neverUse: ["Lightning"], preferences: [] }), view: "form" });
    for (const name of ["2\\. Skills", "3\\. Tree", "Preview skills"]) {
      expect(blocked).toMatch(
        new RegExp(`<button(?=[^>]*disabled="")(?=[^>]*aria-describedby="never-use-conflict")[^>]*>${name}<`),
      );
      expect(form).not.toMatch(new RegExp(`<button[^>]*disabled=""[^>]*>${name}<`));
    }
    expect(blocked).toContain('id="never-use-conflict"');
  });

  it("has the additional skills above the preferences, so a new mechanic button is below the pressed button (D-101)", () => {
    const legends = [...form.matchAll(/<legend[^>]*>(.*?)<\/legend>/gs)].map((match) => text(match[1]!).trim());
    const place = (name: string) => legends.findIndex((legend) => legend.startsWith(name));
    expect(place("Additional skills")).toBeGreaterThan(0);
    expect(place("Preferences")).toBe(place("Additional skills") + 1);
  });

  it("replaces the form with the list, and shows the build beside both", () => {
    expect(form).toContain('<form id="build-choices"');
    expect(list).not.toContain("<form");
    expect(text(panelOf(form))).toContain("Preview skills");
    expect(text(panelOf(list))).toContain("Edit choices");
    for (const page of [form, list]) {
      const panel = text(panelOf(page));
      for (const part of ["Your build", "Arc", "Monk / Martial Artist", "Quarterstaves", "Chaining High", "Lightning Medium"])
        expect(panel).toContain(part);
    }
  });

  it("has the status with an icon in the panel and in the bar, above the part that scrolls", () => {
    const panel = panelOf(list);
    expect(panel.slice(0, panel.indexOf("<dl"))).toMatch(
      /Your build<\/h2>.*id="preview-status" role="status"[^>]*><svg.*No conflict found\..*Edit choices/s,
    );
    expect(panel).toMatch(/<dl class="[^"]*min-\[900px\]:overflow-y-auto/);
    const bar = list.slice(list.indexOf("</aside>"));
    expect(bar).toMatch(/<div class="sticky bottom-0[^"]*min-\[900px\]:hidden"><p role="status"[^>]*><svg.*Edit choices/s);
  });

  it("uses each ID one time", () => {
    const conflict = { ...arc, characterClass: "Duelist", ascendancy: "Knight", mainSkill: "Demon Form" };
    for (const page of [form, list, listPage({}), listPage(conflict), listPage({ ...arc, neverUse: ["Lightning"] })]) {
      const ids = [...page.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]!);
      expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
    }
  });

  it("shows the GGG notice at the bottom, also before the data is there", () => {
    const footer =
      /<footer[^>]*>This product isn't affiliated with or endorsed by Grinding Gear Games in any way\.<\/footer><\/main>/;
    expect(list.replaceAll("&#x27;", "'")).toMatch(footer);
    vi.stubGlobal("document", { getElementById: () => null });
    try {
      const loading = renderToStaticMarkup(<App />).replaceAll("&#x27;", "'");
      expect(loading).toContain("Loading the game data snapshot.");
      expect(loading).toMatch(footer);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("the skill list", () => {
  it("shows the groups of the Arc example, the first two open with 15 skills", () => {
    const page = listPage(arc);
    const headings = [...page.matchAll(/aria-expanded="(true|false)" aria-controls="group-(\w+)"/g)].map((match) => [
      match[2],
      match[1],
    ]);
    expect(headings).toEqual([
      ["full", "true"],
      ["strong", "true"],
      ["partial", "false"],
      ["none", "false"],
    ]);
    const words = text(page);
    expect(words).toContain("87 skills match what you like 325 skills in the list.");
    expect(words).toContain("It shows how well a skill matches, not how strong it is.");
    for (const heading of ["Matches all 3 5 skills", "Strong match 14 skills", "Partial match 68 skills"])
      expect(words).toContain(heading);
    expect(words).toContain("No match, but you can add them 238 skills · score 0");
    expect(rowsOf(page)).toHaveLength(19);
    expect(words).not.toContain("Show 15 more");
    expect(words).toContain("220 skills are not in the list, because you cannot use them with Quarterstaves.");
  });

  it("starts closed, with its title, between the skills of the ascendancy and what the player likes", () => {
    const page = contentOf(html({ view: "list", choices: { ...initialChoices, ...arc } }));
    expect(page).toMatch(/<button id="list-heading"[^>]*aria-expanded="false" aria-controls="list-content"/);
    expect(page).toContain('<div id="list-content" hidden=""');
    const words = text(page);
    expect(words).toContain("87 skills match what you like");
    for (const absent of ["Show only skills with", "Matches all 3", "Preview details", "325 skills in the list"])
      expect(words).not.toContain(absent);
    expect(rowsOf(page)).toEqual([]);
    const places = ["Your main skill", "Martial Artist skills", "skills match what you like", "Change what you like"].map(
      (part) => words.indexOf(part),
    );
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(places[0]).toBeGreaterThan(-1);
    // "Change what you like" starts closed too.
    expect(page).toMatch(/<details class="[^"]*"><summary[^>]*>(?:(?!<\/summary>).)*Change what you like/s);
  });

  it("shows a preference that gives no points also when it is closed", () => {
    const words = text(listPage({ preferences: [pick("Fire"), pick("Cast")] }, { isOpen: false }));
    expect(words).toContain("Cast gives no points. ");
    expect(words).not.toContain("Has Fire");
  });

  it("says that a filter is on when it is closed", () => {
    const line = "Filters are on. Open the list to change them.";
    const page = (filters: Partial<ListState["filters"]>, isOpen = false) =>
      text(listPage(arc, { isOpen, filters: { ...initialState.list.filters, ...filters } }));
    expect(page({ source: "item" })).toContain(line);
    expect(page({ mechanics: ["Chaining"] })).toContain(line);
    expect(page({ source: "item" }, true)).not.toContain(line);
    expect(page({})).not.toContain(line);
  });

  it("has no search field for a skill, and shows why a skill was not added", () => {
    const page = contentOf(listPage(arc, { error: "Choose a different skill." }));
    expect(page).not.toContain("Find and add a skill");
    expect(page).not.toContain("Search skills");
    expect(page).toMatch(/role="alert"(?:(?!<\/ul>).)*Choose a different skill\./s);
  });

  it("shows more skills, and says how many are left", () => {
    const start = listPage(arc, { open: { full: false, strong: false, partial: true } });
    expect(rowsOf(start)).toHaveLength(15);
    expect(text(start)).toContain("Showing 15 of 68 skills. 53 more skills in this group. Show 15 more");
    const all = listPage(arc, { open: { full: false, strong: false, partial: true }, limits: { partial: 75 } });
    expect(rowsOf(all)).toHaveLength(68);
    expect(text(all)).toContain("Showing 68 of 68 skills.");
    expect(text(all)).not.toMatch(/Show \d+ more/);
  });

  it("shows an added skill at its place, in the panel, and to a screen reader", () => {
    const [first] = rowsOf(listPage(arc));
    const option = optionOf(first!.name);
    const added = { id: option.skill.id, label: option.label };
    const choices = { ...arc, additionalSkills: [add(first!.name)] };
    const page = listPage(choices, { added });
    const [row] = rowsOf(page);
    expect(row).toMatchObject({ name: first!.name, button: expect.stringContaining(`Added: ${first!.name}`) });
    expect(text(panelOf(page))).toContain(`${first!.name} Must use`);
    expect(text(page)).toContain(`${first!.name} is in your build.`);
    // The row itself says "Added". The text is there for a screen reader.
    expect(page).toMatch(/<div role="status" class="sr-only"><span/);
    expect(text(page)).not.toContain("Undo");
  });

  it("shows the skills of other ascendancies with their name and a disabled button", () => {
    expect(text(listPage(arc))).toContain("Show 80 skills of other ascendancies");
    const filters = { mechanics: [], source: "ascendancy" as const, otherAscendancies: true };
    const open = { full: true, strong: true, partial: true, none: true };
    const page = listPage(arc, { filters, open, limits: { partial: 600, none: 600 } });
    const other = rowsOf(page).filter((row) => row.text.includes("Needs "));
    expect(other.length).toBeGreaterThan(0);
    for (const row of rowsOf(page)) expect(row.button.includes('disabled=""')).toBe(row.text.includes("Needs "));
    expect(text(page)).toContain("Hide skills of other ascendancies");
  });

  it("has no list without a preference, and the reason is there without a button to open", () => {
    const words = text(listPage({}, { isOpen: false }));
    expect(listPage({}, { isOpen: false })).toContain('<span id="list-heading" tabindex="-1">No skills to show</span>');
    expect(words).toContain("Add a preference to see matching skills.");
    expect(words).toContain("You did not select a main skill yet.");
    for (const absent of ["Showing", "not in the list, because", "Show only skills with", "Matches all"])
      expect(words).not.toContain(absent);
    expect(rowsOf(listPage({}))).toEqual([]);
  });

  it("shows no part of a list with an ascendancy and a weapon but no preference", () => {
    const filters = { mechanics: ["Chaining"], source: "item" as const, otherAscendancies: true };
    for (const list of [{}, { filters }]) {
      const words = text(contentOf(listPage({ ...arc, preferences: [] }, list)));
      expect(words).toContain("Add a preference to see matching skills.");
      for (const absent of ["other ascendancies", "Where it comes from", "Show only skills with", "in the list", "current filters", "Weapon compatibility:"])
        expect(words, absent).not.toContain(absent);
    }
    // A list that hides each skill still offers the button.
    expect(text(listPage(arc, { filters: { ...filters, source: "all", otherAscendancies: false } }))).toMatch(
      /Show \d+ skills? of other ascendancies/,
    );
  });

  it("does not say that it removed skills when no weapon is selected", () => {
    expect(text(listPage({ ...arc, weapon: "" }))).not.toContain("because you cannot use");
  });

  it("names a preference that gives no points, with the reason", () => {
    const unknown = "Unrecognised mechanic fixture";
    const words = text(listPage({ preferences: [pick("Fire"), pick(unknown), pick("Cast")] }));
    const page = listPage({ preferences: [pick("Cast")] });
    expect(page).toMatch(/<button[^>]*aria-haspopup="dialog"[^>]*>Cast<\/button> gives no points\./);
    expect(words).toContain(`${unknown} gives no points. `);
    expect(words).toContain("The tool does not know this name.");
    expect(words).toContain("Cast gives no points. ");
    expect(words).toContain("The data has a skill tag with this name, but the tool cannot use it.");
    expect(words).toContain("Has Fire");
    expect(text(listPage({ preferences: [pick(unknown)] }))).toContain("The preview cannot score your preferences.");
  });

  it("explains the star only when the list has a text match", () => {
    const note = "* means a text match with unconfirmed conditions. ";
    const head = (mechanic: string) => {
      const words = text(contentOf(listPage({ preferences: [pick(mechanic)] })));
      return words.slice(words.indexOf("Skills with the same score"), words.indexOf("Show only skills with"));
    };
    expect(head("Bleeding")).toContain(note);
    expect(head("Attack Speed")).not.toContain(note);
  });

  it("shows the match labels of the additional-skill menu, four at most", () => {
    const preferences = [...three, pick("AoE"), pick("Projectile", "medium"), pick("Duration", "low"), pick("Spell")];
    const { rows } = scoreAdditionalSkills(data, preferences);
    const shown = rowsOf(listPage({ ...arc, preferences }));
    expect(shown.length).toBeGreaterThan(10);
    for (const row of shown) {
      const labels = preferenceMatchLabels(rows.get(optionOf(row.name).skill.id)!.matches).map((label) => label.shortLabel);
      expect(row.chips, row.name).toEqual(labels.slice(0, 4));
      if (labels.length > 4) expect(row.text).toContain(`+${labels.length - 4} more`);
    }
    expect(shown.some(({ text: words }) => /\+\d more/.test(words))).toBe(true);
  });

  it("keeps the evidence of a match in the box, not in the row", () => {
    const page = contentOf(listPage({ preferences: [pick("Attack Speed")] }));
    expect(page).not.toContain("increased Attack Speed”");
    expect(text(page)).not.toContain("Description");
    expect(boxOf({ preferences: [pick("Attack Speed")] }, "War Banner")).toContain("increased Attack Speed”");
  });

  it("has the snapshot and the counts at the end, closed", () => {
    const page = listPage(arc);
    expect(page).toMatch(/<details class="[^"]*"><summary[^>]*>(?:(?!<\/summary>).)*Preview details/s);
    expect(text(page)).toMatch(/Weapon compatibility: \d+ usable, 220 not usable, \d+ unknown\./);
    expect(text(contentOf(page))).toContain(`Snapshot ${data.snapshotId}`);
  });
});

describe("the menus", () => {
  it("opens the main skill menu with the records of a name that has more than one source (C1)", () => {
    const first = (mainSkill: string) => planner({ ...stateWith({ mainSkill }), view: "form" }).skills.mainSkill.firstOptions;
    expect(first("Parry")!.length).toBeGreaterThan(1);
    expect(first("Parry")!.every((label) => label.startsWith("Parry"))).toBe(true);
    expect(first("Arc")).toBeUndefined();
  });
});

describe("a change in the list", () => {
  it("uses the controls and the state of the form for the preferences", () => {
    const state = stateWith(arc);
    // React makes some IDs from the position on the page.
    const controls = (page: string) =>
      page.match(/id="preference-0-weight".*?(?=id="never-use-draft")/s)![0].replace(/_R_\w+_/g, "");
    expect(controls(html(state))).toBe(controls(html({ ...state, view: "form" })));
  });

  it("gives a new list for the choices of now, without an update", () => {
    // The state has no result of its own, or an old one.
    for (const submission of [{ status: "initial" as const }, { status: "edited" as const }]) {
      const words = text(html({ ...stateWith({ ...arc, preferences: [pick("Chaining")] }), submission }));
      expect(words).toContain("Has Chaining");
      expect(words).not.toContain("Update preview");
      expect(words).not.toMatch(/Strong match \d|Partial match \d/);
    }
  });

  it("keeps only the skills with a selected mechanic, and does not change the build", () => {
    const state = stateWith(arc, { filters: { mechanics: ["Chaining"], source: "all", otherAscendancies: false } });
    const page = html(state);
    const rows = rowsOf(page);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every(({ chips }) => chips.some((chip) => chip.startsWith("Chaining")))).toBe(true);
    expect(page).toMatch(/<button[^>]*aria-pressed="true"[^>]*>(?:(?!<\/button>).)*Chaining/);
    expect(panelOf(page)).toBe(panelOf(listPage(arc)));
    // The preference goes away, so the filter does also.
    const without = withPatch(state, { choices: { ...state.choices, preferences: three.slice(1) } });
    expect(without.list.filters.mechanics).toEqual([]);
  });
});

describe("a conflict in the list", () => {
  it.each([
    {
      name: "the weapon",
      choices: { mainSkill: "Fulmination", weapon: "Dagger", offHand: "Wand", preferences: three },
      texts: ["Fulmination"],
    },
    {
      name: "the weapon of the main skill",
      choices: { mainSkill: "Ice Strike", weapon: "Dagger", preferences: three },
      texts: ["Ice Strike can’t be used with the selected equipment."],
    },
    {
      name: "the ascendancy",
      choices: { characterClass: "Duelist", ascendancy: "Knight", mainSkill: "Demon Form", preferences: three },
      texts: ["Demon Form requires Witch / Infernalist.", "Switch to Witch / Infernalist"],
    },
    {
      name: "two ascendancies",
      choices: { mainSkill: "Demon Form", additionalSkills: [add("Hollow Form")], preferences: three },
      texts: ["The required skills need different ascendancies."],
    },
    {
      name: "a Never use",
      choices: { ...arc, neverUse: ["Lightning"], preferences: [pick("Chaining")] },
      texts: ["Arc has the mechanic Lightning, but you said “Never use”.", "Allow Lightning", "Change main skill"],
    },
  ])("hides the list and shows the reason and its actions for $name", ({ choices, texts }) => {
    const page = listPage(choices);
    const words = text(contentOf(page));
    for (const reason of texts) expect(words).toContain(reason);
    for (const absent of ["skills match what you like", "Where it comes from", "Preview details"])
      expect(words).not.toContain(absent);
    expect(rowsOf(page)).toEqual([]);
    expect(words).toContain("Change what you like");
    expect(text(panelOf(page))).toContain("Preview blocked. Review the conflicts.");
    expect(text(panelOf(page))).toContain(choices.mainSkill!);
  });

  it("names each conflict one time", () => {
    const cases: [Partial<BuildChoices>, string][] = [
      [{ mainSkill: "Ice Strike", weapon: "Dagger" }, "Ice Strike can’t be used with"],
      [{ ...arc, neverUse: ["Lightning"], preferences: [] }, "Arc has the mechanic Lightning"],
      [{ characterClass: "Duelist", ascendancy: "Knight", mainSkill: "Demon Form" }, "Demon Form requires Witch"],
    ];
    for (const [choices, reason] of cases)
      expect(text(contentOf(listPage(choices))).split(reason), reason).toHaveLength(2);
  });

  it("offers Undo for the added skill that made the conflict", () => {
    const option = optionOf("Hollow Form");
    const page = listPage(
      { mainSkill: "Demon Form", additionalSkills: [add("Hollow Form")] },
      { added: { id: option.skill.id, label: option.label } },
    );
    expect(text(contentOf(page))).toContain("Hollow Form is in your build. Undo");
  });

  it("keeps the list for a skill that the player is only interested in, with a warning in the panel", () => {
    const page = listPage({
      characterClass: "Duelist",
      ascendancy: "Knight",
      additionalSkills: [add("Demon Form", "interested")],
      preferences: three,
    });
    expect(rowsOf(page).length).toBeGreaterThan(0);
    expect(text(panelOf(page))).toContain("Demon Form Interested in Warning: Demon Form requires Witch / Infernalist.");
  });
});

describe("the main skill above the list", () => {
  it("shows the full label of the selected record in the list and in the panel", () => {
    const label = "Spark · Triggered by Earthbound";
    const { name, selection } = add(label);
    const page = listPage({ mainSkill: name, mainSkillSelection: selection, preferences: three });
    const words = text(contentOf(page));
    expect(words).toContain(`Your main skill ${label}`);
    expect(text(panelOf(page))).toContain(`Main skill ${label}`);
    expect(text(panelOf(listPage({ additionalSkills: [add(label, "interested")] })))).toContain(`${label} Interested in`);
  });

  it("gives the state of the weapon and of the off-hand", () => {
    expect(text(contentOf(listPage(arc)))).toContain("Your main skill Arc Skill gem Works with your equipment");
    const pair = text(contentOf(listPage({ mainSkill: "Arc", weapon: "Wands", offHand: "Foci" })));
    expect(pair).toContain("Off-hand applied.");
  });
});

describe("the information box", () => {
  it.each([
    ["Pestilent Volley", "Fire", "Knives lodged in a poisoned enemy create a gas cloud."],
    ["Rend", "Lightning", "The skill can consume a Power Charge"],
    ["Werewolf Pack", "Cold", "The summoned Werewolves deal Cold damage when they die."],
    ["Elemental Discharge", "Cold", "The recorded match has an unconfirmed condition."],
    ["Oil Barrage", "Lightning", "The skill can consume Power Charges to channel"],
    ["Fragmentation Rounds", "Cold", "when they hit a Frozen enemy or an Ice Crystal"],
    ["Concussive Trap", "Cold", "when it hits a Frozen enemy"],
    ["Concussive Trap", "Fire", "Projectiles explode and spread Ignite as Ignited Ground"],
    ["Comet", "Fire", "consume a Fire Infusion to cause a blast of ice and fire"],
    ["Firestorm", "Cold", "consume a Cold Infusion to rain ice bolts"],
    ["Firestorm", "Lightning", "consume a Lightning Infusion to cause lightning bolts"],
    ["Flame Wall", "Lightning", "consume a Lightning Infusion to add Lightning damage"],
    ["Frost Wall", "Lightning", "consume a Lightning Infusion to add a Lightning explosion"],
    ["Flame Breath", "Lightning", "consume a Power Charge to gain extra Lightning damage"],
    ["Blade Plunge", "Lightning", "Chaining Lightning beams can charge the blades"],
    ["Gas Arrow", "Detonator", "A Detonator can explode the gas cloud."],
    ["Oil Grenade", "Detonator", "A Detonator or Ignited Ground can ignite the Oil."],
    ["Ball Lightning", "Fire", "The skill consumes a Fire Infusion to create Ignited Ground and a Fire explosion."],
  ])("explains the match of %s with %s", (label, mechanic, explanation) => {
    expect(boxOf({ preferences: [pick(mechanic)] }, label)).toContain(explanation);
  });

  it("shows the reason of a text match, and says when the reason is not reviewed", () => {
    const REASON = "A hit on a poisoned enemy can create a gas cloud. A Detonator can explode the cloud for Fire damage.";
    const UNCONFIRMED = "The preview cannot confirm the conditions for this match.";
    const choices = { preferences: [pick("AoE"), pick("Fire"), pick("Cold")] };
    const box = boxOf(choices, "Acidic Concoction");
    expect(box).toContain("AoE +4: matches a skill tag.");
    expect(box).toContain(REASON);
    expect(box).toContain("cloud will explode if hit by a Detonator Skill");
    expect(box).toContain("Matches can have conditions.");
    expect(box).toContain("Does not match Cold");
    expect(box).not.toContain("[Detonator]");
    const unreviewed = boxOf({ preferences: [pick("Fire")] }, "Blazing Vortex");
    expect(unreviewed).toContain(UNCONFIRMED);
    expect(unreviewed).not.toContain("The skill deals this damage type.");
  });

  it("says so when the snapshot has no description", () => {
    const { id } = optionOf("Acidic Concoction").skill;
    const skills = data.objects.skills.map((skill) =>
      skill.id !== id
        ? skill
        : { ...skill, grantedSkills: skill.grantedSkills.map((grant) => ({ ...grant, description: "  " })) },
    );
    const NONE = "No description is available in this snapshot.";
    expect(boxOf({}, "Acidic Concoction", { ...data, objects: { ...data.objects, skills } })).toContain(NONE);
    expect(boxOf({}, "Acidic Concoction")).not.toContain(NONE);
  });

  it("shows each source, the gem level and a stated weapon need, and no unknown need", () => {
    const boon = boxOf({ weapon: "Dagger" }, "Alchemist's Boon");
    expect(boon).toContain("Uncut Spirit Gem (Level 4), Lament Amulet");
    expect(boon).not.toContain("not stated");
    expect(boxOf({}, "Ice Strike")).toMatch(/Skill gem · Gem level \d+ .*Needs Quarterstaff/);
    const mage = boxOf({}, "Skeletal Frost Mage");
    expect(mage).toContain("Skill gem");
    expect(mage).not.toContain("Uncut Spirit Gem");
    expect(boxOf({}, "Spark · Triggered by Earthbound")).toContain("You do not press it.");
  });

  it("shows the definition of a mechanic, the number of skills and the main skill", () => {
    const { info } = planner(stateWith(arc));
    const box = (name: string) => text(renderToStaticMarkup(<MechanicInfoContent info={info.mechanic(name)!} />));
    expect(box("Chaining")).toMatch(/Chaining Effects that Chain .* \d+ skills have it\. Your main skill Arc has Chaining\./);
    expect(box("Link")).toContain("No definition is available in this snapshot.");
    expect(box("Cast")).toContain("The preview cannot check which skills have this mechanic.");
  });

  it("says when the data states no weapon need, by the rule of the list row", () => {
    const { info } = planner(stateWith({ mainSkill: "Arc", characterClass: "Monk", ascendancy: "Martial Artist" }));
    const unstated = menus.additional.filter(({ skill }) => skill.displayName !== "Arc" && info.skill(skill.id)!.weaponNotStated);
    expect(unstated).toHaveLength(116);
    const NOT_STATED = "The data does not state a weapon need.";
    expect(boxOf({}, unstated[0]!.label)).toContain(NOT_STATED);
    expect(boxOf({}, "Alchemist's Boon")).not.toContain(NOT_STATED);
    expect(boxOf({}, "Infernal Cry")).not.toContain(NOT_STATED);
    expect(boxOf({}, "Ice Strike")).not.toContain(NOT_STATED);
    // Each row of a list with a weapon that has an unknown answer agrees with its box.
    const list = planner(stateWith(arc));
    const { ranking, labelsById } = list.list!.result!;
    const stated = ranking.rows.filter(({ weapon, needs }) => weapon === "unknown" && needs.includes("weapon: not stated"));
    expect(stated.length).toBeGreaterThan(0);
    for (const { id, name } of stated)
      expect(list.info.skill(id)!.weaponNotStated, name).toBe(labelsById.get(id)!.weaponWarning === "Weapon compatibility unknown");
  });

  it("says that no source lists a weapon requirement, with each weapon", () => {
    const NOT_LISTED =
      "Needs No weapon requirement listed in Path of Building or poe2db (unconfirmed datamine). This does not prove that each weapon works.";
    for (const weapon of ["", "Quarterstaves", "One Hand Maces", "Unarmed"]) {
      const { info } = planner(stateWith({ weapon }));
      const box = (name: string) => text(renderToStaticMarkup(<SkillInfoContent info={info.skill(optionOf(name).skill.id)!} />));
      for (const name of ["Infernal Cry", "Alchemist's Boon", "Leylines · Infiltrator skill", "Thunderous Impact"])
        expect(box(name), `${name} ${weapon}`).toContain(NOT_LISTED);
      for (const name of ["Ice Strike", "Arc", "Rhoa Mount", "Punch", "Arcane Parry", "Scrap Collector", "Purity of Fire"])
        expect(box(name), name).not.toContain("No weapon requirement listed");
    }
  });

  it("shows the specific text one time, with each weapon", () => {
    for (const weapon of ["", "Quarterstaves", "Sceptres"]) {
      const { info } = planner(stateWith({ weapon }));
      for (const [name, shown] of SPECIFIC) {
        const box = text(renderToStaticMarkup(<SkillInfoContent info={info.skill(optionOf(name).skill.id)!} />));
        expect(box.split(`Needs ${shown}`), `${name} ${weapon}`).toHaveLength(2);
        expect(box, name).not.toContain("The data does not state a weapon need.");
      }
    }
    // The other needs stay, and the need of the text is not there again.
    expect(boxOf({}, "Shield Wall").match(/Armoured Shield/g)).toHaveLength(1);
  });

  it("has the same content in the form and in the list", () => {
    const boxes = (view: "form" | "list") => {
      const { info } = planner({ ...stateWith({ ...arc, neverUse: ["Minion"] }), view });
      return menus.additional.map(({ skill }) => info.skill(skill.id)!);
    };
    const form = boxes("form");
    expect(form).toEqual(boxes("list"));
    const herald = form.find(({ label }) => label === "Herald of Ash · Unique item, name unknown")!;
    expect(herald.notes).toContain("The snapshot records a unique-item source. Its availability is unverified.");
    expect(form.some(({ warnings }) => warnings.length > 0)).toBe(true);
  });

  it("keeps the notes and the rule warnings while the choices are not valid", () => {
    const herald = "Herald of Ash · Unique item, name unknown";
    // Fire stops nothing here, because the player is only interested in the skill.
    const choices = { ...arc, additionalSkills: [add(herald, "interested")], neverUse: ["Fire"] };
    const twice = { ...choices, preferences: [...three, pick("Lightning")] };
    const formOf = (now: Partial<BuildChoices>) => planner({ ...stateWith(now), view: "form" });
    const id = optionOf(herald).skill.id;
    expect(formOf(twice).preferences.rows.at(-1)!.message).toMatch(/^Already selected above/);
    const ice = optionOf("Herald of Ice · Unique item, name unknown").skill.id;
    expect(formOf(twice).info.skill(ice)!.notes).toContain("The snapshot records a unique-item source. Its availability is unverified.");
    const { notes, warnings } = formOf(twice).info.skill(id)!;
    expect(warnings).toEqual(expect.arrayContaining(formOf(choices).additional.rows[0]!.warnings));
    expect(warnings.length).toBeGreaterThan(0);
    const valid = formOf(choices).info.skill(id)!;
    expect({ notes, warnings }).toEqual({ notes: valid.notes, warnings: valid.warnings });
  });

  it("opens from each skill name and mechanic of the form, the list and the panel", () => {
    const isTrigger = (page: string, name: string) =>
      new RegExp(`<button[^>]*aria-haspopup="dialog"[^>]*decoration-dotted[^>]*>${name}</button>`).test(page);
    const choices = { ...arc, additionalSkills: [add("Ice Strike")], neverUse: ["Minion"] };
    const form = html({ ...stateWith(choices), view: "form" });
    const list = listPage(choices);
    for (const name of ["Ice Strike", "Chaining", "Minion"]) expect(isTrigger(form, name), name).toBe(true);
    for (const name of ["Arc", "Ice Strike", "Chaining", "Minion", rowsOf(list)[0]!.name])
      expect(isTrigger(list, name), name).toBe(true);
    expect(isTrigger(panelOf(list), "Arc")).toBe(true);
  });
});

describe("a skill with no listed weapon requirement", () => {
  const NOT_LISTED = "No weapon requirement listed";
  const NOT_CHECKED = "Weapon compatibility not checked";
  const UNKNOWN = "Weapon compatibility unknown";
  const withCry = (choices: Partial<BuildChoices> = {}) => ({ ...arc, additionalSkills: [add("Infernal Cry")], ...choices });
  const formOf = (choices: Partial<BuildChoices>) => html({ ...stateWith(choices), view: "form" });
  const fieldsOf = (page: string) => page.match(/<form id="build-choices".*?<\/form>/s)![0];
  const all = { open: { full: true, strong: true, partial: true, none: true }, limits: { full: 700, strong: 700, partial: 700, none: 700 } };
  const reasonIn = (page: string, reason: string) => page.match(new RegExp(`<p class="([^"]*)">${reason}</p>`))?.[1];

  it("has grey text in the form and nothing in the panel", () => {
    const page = formOf(withCry());
    const content = fieldsOf(page);
    expect(reasonIn(content, NOT_LISTED)).toContain("text-muted-foreground");
    expect(reasonIn(content, NOT_LISTED)).not.toContain("text-warning");
    expect(content).not.toContain(NOT_CHECKED);
    expect(text(panelOf(page))).toContain("Infernal Cry");
    for (const reason of [NOT_LISTED, NOT_CHECKED]) expect(panelOf(page)).not.toContain(reason);
    expect(planner({ ...stateWith(arc), view: "form" }).additional.details.get("Infernal Cry")!.reason).toBe(NOT_LISTED);
  });

  it("keeps the warning for the other skills", () => {
    for (const name of ["Elemental Expression", "Dart Traps", "Savage Fury"]) {
      const page = formOf({ ...arc, additionalSkills: [add(name)] });
      expect(reasonIn(fieldsOf(page), NOT_CHECKED), name).toContain("text-warning");
      expect(panelOf(page), name).toContain(NOT_CHECKED);
      expect(page, name).not.toContain(NOT_LISTED);
    }
  });

  it("has the specific text for each of the other 29 skills, and not checked for 24", () => {
    const { additional, info } = planner({ ...stateWith(arc), view: "form" });
    const filters = makeFilters(data.objects, data.rules);
    const others = menus.additional.filter(({ skill }) => filters.answerOf(skill, "Warstaff", null, null)!.state === "unknown" && !data.noWeaponRequirement.has(skill.id));
    const specific = others.filter(({ skill }) => data.weaponTexts.has(skill.id));
    expect([others.length, specific.length]).toEqual([53, 29]);
    for (const { skill, label } of others) {
      const known = data.weaponTexts.get(skill.id);
      expect(additional.details.get(label)!.reason, label).toBe(known ?? NOT_CHECKED);
      expect(info.skill(skill.id)!.weaponText?.text, label).toBe(known);
    }
  });

  it.each(SPECIFIC)("has the text of %s as a warning in the form, the panel and the list, and as main skill", (name, shown) => {
    const page = formOf({ ...arc, additionalSkills: [add(name)] });
    const markup = shown.replaceAll('"', "&quot;").replaceAll("'", "&#x27;").replace(/[()]/g, "\\$&");
    expect(reasonIn(fieldsOf(page), markup)).toContain("text-warning");
    expect(text(panelOf(page))).toContain(shown);
    expect(page).not.toContain(NOT_CHECKED);
    expect(rowsOf(listPage({ ...arc, ascendancy: "" }, all)).find((row) => row.name === name)!.text).toContain(shown);
    // The menu of the main skill does not have each unique record.
    if (!menus.mainSkillIds.has(optionOf(name).skill.id)) return;
    expect(text(formOf({ ...arc, mainSkill: name }))).toContain(shown);
    expect(planner(stateWith({ ...arc, mainSkill: name })).list!.mainSkill!.weapon).toEqual({ ok: false, text: shown });
  });

  it("has no warning with equipment that can use the skill", () => {
    for (const [name, equipment] of [["Purity of Fire", { weapon: "Sceptres" }], ["Shield Wall", { weapon: "One Hand Maces", offHand: "Shield" }]] as const) {
      const page = formOf({ ...arc, ...equipment, additionalSkills: [add(name)] });
      expect(planner({ ...stateWith({ ...arc, ...equipment }), view: "form" }).additional.details.get(name)!.reason, name).toBeUndefined();
      expect(text(page), name).not.toMatch(/Comes from: |Requires: |Weapon compatibility/);
    }
  });

  it("keeps the general warnings when the off-hand item meets the shield need", () => {
    const met = [["Raise Shield", { weapon: "One Hand Maces", offHand: "Shield" }], ["Shield Wall", { weapon: "Two Hand Maces", offHand: "Shield" }]] as const;
    const base = { ...initialChoices, preferences: arc.preferences };
    for (const [name, equipment] of met) {
      const page = formOf({ ...base, ...equipment, additionalSkills: [add(name)] });
      expect(reasonIn(fieldsOf(page), NOT_CHECKED), name).toContain("text-warning");
      expect(panelOf(page), name).toContain(NOT_CHECKED);
      expect(text(page), name).not.toContain("Requires: ");
      const rows = rowsOf(listPage({ ...base, ...equipment }, all));
      const rowOf = (skill: string) => rows.find((row) => row.name === skill)!.text;
      expect(rowOf(name), name).toContain(UNKNOWN);
      expect(rowOf(name), name).not.toContain("Requires: ");
      expect(planner(stateWith({ ...base, ...equipment, mainSkill: name })).list!.mainSkill!.weapon, name).toEqual({ ok: false, text: UNKNOWN });
      expect(boxOf(equipment, name), name).toContain("Needs Requires: Armoured Shield");
      // The gem text and poe2db do not agree about a "Shield", so the answer is unknown (D-122).
      expect(rowOf("Shield Throw"), name).toContain("Requires: Buckler, Targe");
    }
    // A Buckler does not meet the need.
    const buckler = planner(stateWith({ ...base, weapon: "Two Hand Maces", offHand: "Buckler", mainSkill: "Shield Wall" }));
    expect(buckler.list!.mainSkill!.weapon).toEqual({ ok: false, text: "Requires: Armoured Shield" });
  });

  it("keeps the general warnings when the off-hand item grants the skill", () => {
    const met = [["Bone Blast", "One Hand Maces", "Wands", "Comes from: Wand"], ["Purity of Fire", "Two Hand Maces", "Sceptres", "Comes from: Sceptre, item modifier"]] as const;
    for (const [name, weapon, offHand, source] of met) {
      const base = { ...initialChoices, preferences: arc.preferences, weapon, offHand };
      const page = formOf({ ...base, additionalSkills: [add(name)] });
      expect(reasonIn(fieldsOf(page), NOT_CHECKED), name).toContain("text-warning");
      expect(panelOf(page), name).toContain(NOT_CHECKED);
      expect(text(page), name).not.toContain("Comes from: ");
      const rows = rowsOf(listPage(base, all));
      const row = rows.find((shown) => shown.name === name)!.text;
      expect(row, name).toContain(UNKNOWN);
      expect(row, name).not.toContain("Comes from: ");
      expect(planner(stateWith({ ...base, mainSkill: name })).list!.mainSkill!.weapon, name).toEqual({ ok: false, text: UNKNOWN });
      expect(boxOf(base, name), name).toContain(`Needs ${source}`);
    }
  });

  it("keeps the general warnings of a specific skill with equipment that is incomplete or in conflict", () => {
    for (const offHand of ["Shield", "No such item"]) {
      const page = formOf({ ...arc, offHand, additionalSkills: [add("Shield Wall"), add("Purity of Fire")] });
      expect(fieldsOf(page).split(NOT_CHECKED).length, offHand).toBeGreaterThan(2);
      expect(text(page)).not.toMatch(/Comes from: |Requires: /);
      const result = previewSkillList(toBuildIntent({ ...initialChoices, ...arc, offHand }), data);
      if (!result.ok) throw new Error("Expected valid input");
      expect(rowWarnings(result, result.ranking.rows.find(({ name }) => name === "Purity of Fire")!), offHand).toEqual([UNKNOWN]);
    }
  });

  it("is not in a menu or in the list when the record is empty", () => {
    expect(menus.additional).toHaveLength(626);
    for (const menu of [menus.main, menus.additional]) expect(menu.map(({ label }) => label)).not.toContain("Removed Skill");
    expect(rowsOf(listPage({ ...arc, ascendancy: "" }, all)).map(({ name }) => name)).not.toContain("Removed Skill");
  });

  it("has no weapon warning on the skill screen, as main skill, in the list and for the ascendancy", () => {
    const row = rowsOf(listPage(arc, all)).find(({ name }) => name === "Infernal Cry")!;
    expect(row.text).not.toMatch(/Weapon compatibility|No weapon requirement/);
    const { list } = planner(stateWith({ ...arc, mainSkill: "Infernal Cry" }));
    expect(list!.mainSkill!.weapon).toBeNull();
    const demon = { weapon: "Quarterstaves", characterClass: "Witch", ascendancy: "Infernalist" };
    expect(planner(stateWith(demon)).list!.ascendancy!.skills.find(({ label }) => label === "Demon Form")!.warnings).toEqual([]);
    // An unknown answer of a different skill still has its warning.
    expect(rowsOf(listPage({ ...arc, weapon: "Bow" }, all)).find(({ name }) => name === "Detonate Minion")!.text).toContain(UNKNOWN);
  });

  it("keeps the present warnings with equipment that is incomplete or in conflict", () => {
    for (const equipment of [{ offHand: "Shields" }, { offHand: "Shield" }, { offHand: "No such item" }, { weapon: "No such item" }]) {
      const page = formOf(withCry(equipment));
      expect(reasonIn(fieldsOf(page), NOT_CHECKED), JSON.stringify(equipment)).toContain("text-warning");
      expect(panelOf(page)).toContain(NOT_CHECKED);
      expect(page).not.toContain(NOT_LISTED);
    }
    for (const offHand of ["Shield", "No such item"]) {
      const result = previewSkillList(toBuildIntent({ ...initialChoices, ...arc, offHand }), data);
      if (!result.ok) throw new Error("Expected valid input");
      expect(rowWarnings(result, result.ranking.rows.find(({ name }) => name === "Infernal Cry")!), offHand).toEqual([UNKNOWN]);
    }
  });

  it("does not change the answer or the refusal of Ice Strike with a Dagger", () => {
    const { ranking } = planner(stateWith(arc)).list!.result!;
    expect(ranking.rows.find(({ name }) => name === "Infernal Cry")).toMatchObject({ weapon: "unknown", weaponSource: null });
    const filters = makeFilters(data.objects, data.rules);
    expect(additionalWeaponCheck(optionOf("Ice Strike").skill, data, filters, "Dagger", null, null, false)).toEqual({
      unavailable: true,
      reason: "Requires weapon change: Quarterstaff",
    });
  });
});

describe("the skills of the ascendancy", () => {
  const ownRows = (page: string) => allRows(page.match(ascendancyPart)?.[0] ?? "");
  const names = ["Hollow Focus", "Hollow Form", "Hollow Resonance"];

  it("are above the list with each filter and without a preference", () => {
    const filters = { mechanics: ["Chaining"], source: "gem" as const, otherAscendancies: false };
    const unarmed = { ...arc, mainSkill: "Ice Strike", weapon: "Unarmed" };
    for (const page of [listPage(arc), listPage(arc, { filters }), listPage({ ...arc, preferences: [] }), listPage(unarmed)]) {
      expect(ownRows(page).map(({ name }) => name).sort()).toEqual(names);
      expect(ownRows(page).some(({ button }) => button.includes('disabled=""'))).toBe(false);
      expect(page.indexOf('id="ascendancy-skills"')).toBeLessThan(page.indexOf('id="list-heading"'));
    }
    expect(ownRows(listPage(unarmed))[0]!.text).toContain("Weapon compatibility not checked");
    expect(listPage({ preferences: three })).not.toContain('id="ascendancy-skills"');
  });

  /** The state after "Add" in the part, with the weapon check of the form. */
  function addOwn(choices: Partial<BuildChoices>, name: string, weaponId: string) {
    const before = stateWith(choices);
    const skill = planner(before).list!.ascendancy!.skills.find(({ label }) => label === name)!;
    const filters = makeFilters(data.objects, data.rules);
    const check = additionalWeaponCheck(optionOf(name).skill, data, filters, weaponId, null, null, false);
    const patch = addFromList(before, skill, { data, menus }, new Map([[name, check]]));
    return { reason: skill.reason, after: planner(withPatch(before, patch)).list! };
  }

  it("cannot be added with a weapon that the form refuses", () => {
    const { reason, after } = addOwn({ ...arc, weapon: "Bow" }, "Hollow Focus", "Bow");
    expect(reason).toBe("Not usable with Bows");
    expect(after.error).toMatch(/^Selected equipment cannot use this skill\. Requires: /);
    expect(after.ascendancy!.skills.find(({ label }) => label === "Hollow Focus")!.added).toBe(false);
  });

  it("can be added with Unarmed and against a Must, without a conflict", () => {
    const choices = { ...arc, mainSkill: "Ice Strike", weapon: "Unarmed", preferences: [...three, pick("Cold", MUST)] };
    for (const name of names) {
      const { reason, after } = addOwn(choices, name, "Unarmed");
      expect(reason).toBeNull();
      expect(after).toMatchObject({ hidden: false, conflicts: [], error: "" });
      expect(after.ascendancy!.skills.find(({ label }) => label === name)).toMatchObject({ added: true, reason: null });
    }
  });
});

describe("the button of a mechanic", () => {
  it("takes the pointer only on the name, and stays a button for the keyboard", () => {
    const page = listPage(arc);
    const chip = page.slice(page.indexOf('id="mechanic-filter"')).match(/<span class="group\/chip[^>]*><button[^>]*>.*?<\/button><\/span>/s)![0];
    expect(chip).toMatch(/<button[^>]*class="[^"]*pointer-events-none/);
    expect(chip.match(/pointer-events-auto[^>]*>([^<]*)</)![1]).toBe("Chaining");
    // A click only selects the mechanic, so the button does not say that it opens a dialog.
    expect(chip).toMatch(/<button[^>]*aria-pressed="false"/);
    expect(chip).not.toMatch(/aria-(haspopup|expanded|controls)/);
    expect(chip).not.toContain('tabindex="-1"');
    expect(text(chip)).toMatch(/Chaining \(\s*\d+\s*\)/);
  });
});

describe("a Must in the list", () => {
  it("has one alphabetical group without scores", () => {
    const words = text(listPage({ ...arc, preferences: [pick("Lightning", MUST)] }));
    expect(words).toMatch(/\d+ skills have your Must mechanics/);
    expect(words).toMatch(/Has Lightning \d+ skills /);
    expect(words).not.toMatch(/Score \d/);
    expect(words).toContain("Must Lightning : removed");
  });
});

describe("the skills that work well with the main skill", () => {
  const arrow: Partial<BuildChoices> = { mainSkill: "Lightning Arrow" };
  const formState = (choices: Partial<BuildChoices>): PlannerState => ({ ...stateWith(choices), view: "form" });
  const formPage = (choices: Partial<BuildChoices>) => html(formState(choices));
  const part = (markup: string) => markup.match(/<section aria-labelledby="works-well".*?<\/section>/s)?.[0];
  const LABEL = "Works well with Lightning Arrow";

  it("have a list in the form with three skills first, and none without a main skill", () => {
    for (const choices of [{}, { additionalSkills: [add("Lightning Arrow")] }, { mainSkill: "Not a skill" }]) {
      expect(part(formPage(choices))).toBeUndefined();
      expect(planner(formState(choices)).additional.combinations).toBeUndefined();
    }
    const list = part(formPage(arrow))!;
    expect(text(list)).toContain(`${LABEL} Ideas from the game data. They do not show how strong a combination is.`);
    const rows = allRows(list);
    expect(rows.map(({ name }) => name)).toEqual(["Lightning Rod", "Azmerian Swarms", "Cast on Elemental Ailment"]);
    expect(rows[0]!.text).toContain("Skill gem Lightning Arrow makes the bursts of its rods start faster. Add");
    const { skills } = planner(formState(arrow)).additional.combinations!;
    expect(skills.length).toBeGreaterThan(18);
    expect(text(list)).toContain(`Showing 3 of ${skills.length} skills. Show 15 more`);
    // The list view has its own label for these skills.
    expect(part(listPage(arrow))).toBeUndefined();
  });

  it("name the skill in each button, and keep the row and its place after a press", () => {
    const rowsIn = (state: PlannerState) => allRows(part(html(state))!);
    const start = formState(arrow);
    const plannerData = { data, menus };
    const button = (row: { button: string }) => row.button.match(/aria-label="([^"]*)"/)![1];
    expect(rowsIn(start).map(button)).toEqual(["Add Lightning Rod", "Add Azmerian Swarms", "Add Cast on Elemental Ailment"]);
    const added = withPatch(start, addSkill(start, "Azmerian Swarms", plannerData, new Map()));
    expect(added.choices.additionalSkills).toEqual([add("Azmerian Swarms")]);
    expect(rowsIn(added).map(button)).toEqual([
      "Add Lightning Rod",
      "Added: Azmerian Swarms. Remove it.",
      "Add Cast on Elemental Ailment",
    ]);
    for (const { button: markup } of rowsIn(added)) expect(markup).not.toMatch(/disabled=""|tabindex="-1"/);
    // The selected skills come below the list, so a new one does not move the button.
    const page = html(added);
    expect(page.indexOf('aria-labelledby="works-well"')).toBeLessThan(page.indexOf("Role for Azmerian Swarms"));
    const removed = withPatch(added, removeFromList(added, optionOf("Azmerian Swarms").skill.id, plannerData));
    expect(removed.choices).toEqual(start.choices);
    expect(rowsIn(removed)).toEqual(rowsIn(start));
  });

  it.each([
    [
      "moves below the shown rows",
      { ...arrow, additionalSkills: [add("Galvanic Field")], preferences: [{ ...pick("Duration"), source: "skill" as const }] },
      "Galvanic Field",
      true,
    ],
    [
      "leaves the list",
      { ...arrow, characterClass: "Monk", ascendancy: "Invoker", inferredCharacter: { characterClass: true, ascendancy: true }, additionalSkills: [add("Unbound Avatar")] },
      "Unbound Avatar",
      false,
    ],
  ])("keep a title that can take the focus when the pressed row %s", (_, choices, label, stays) => {
    const before = formState(choices);
    const removed = withPatch(before, removeFromList(before, optionOf(label).skill.id, { data, menus }));
    const rowsNow = (state: PlannerState) => planner(state).additional.combinations!.skills.map((skill) => skill.label);
    expect(rowsNow(before)).toContain(label);
    expect(rowsNow(removed).includes(label)).toBe(stays);
    const page = html(removed);
    const list = part(page)!;
    expect(allRows(list).map(({ name }) => name)).not.toContain(label);
    expect(list).toMatch(/<h3 id="works-well" tabindex="-1"/);
    // The other place that focusAfterPress gives, for a page without the list.
    expect(page).toMatch(/<input[^>]*id="additional-skill"/);
    if (stays) expect(allRows(part(html(before))!).map(({ name }) => name)).toContain(label);
  });

  it("show the warnings of the skill list", () => {
    // Galvanic Field is in the first rows, because it has the Duration tag.
    const choices = { ...arrow, weapon: "Bow", preferences: [pick("Duration")] };
    const row = allRows(part(formPage(choices))!).find(({ name }) => name === "Galvanic Field")!;
    expect(row.text).toContain("Comes from: Wand");
  });

  it("have a line in the box when the two skills have no weapon in common", () => {
    const LINE = "These two skills have no weapon in common.";
    expect(boxOf(arrow, "Tempest Bell")).toContain(`${LINE} Description`);
    expect(boxOf({ ...arrow, weapon: "Bow" }, "Tempest Bell")).toContain(LINE);
    for (const label of ["Lightning Rod", "Galvanic Field", "Seismic Cry", "Earthquake"]) expect(boxOf(arrow, label), label).not.toContain(LINE);
  });

  it("have a label before the preferences in the skill list, also with four preferences", () => {
    const preferences = ["AoE", "Attack", "Lightning", "Buff", "Persistent", "Herald"].map((name) => pick(name));
    const page = listPage({ ...arrow, preferences }, { open: { strong: true, partial: true, none: true }, limits: { strong: 700, partial: 700, none: 700 } });
    const rows = rowsOf(page);
    const row = (name: string) => rows.find((item) => item.name === name)!;
    expect(row("Herald of Thunder").chips).toHaveLength(4);
    expect(row("Herald of Thunder").text).toMatch(new RegExp(`${LABEL} Matched preferences: .* \\+2 more`));
    expect(row("War Banner").text).toContain(LABEL);
    for (const name of ["Seismic Cry", "Contagion"]) expect(row(name).text).not.toContain(LABEL);
    expect(text(listPage({ preferences }))).not.toContain("Works well with");
  });

  it("do not change a score, the order or the number of skills in the list", () => {
    const choices = { ...arrow, preferences: [pick("Shock"), pick("Projectile", "medium")] };
    const open = { open: { full: true, strong: true, partial: true, none: true }, limits: { full: 700, strong: 700, partial: 700, none: 700 } };
    const without = { ...data, combinationSkills: new Map() };
    const page = listPage(choices, open);
    const plain = renderToStaticMarkup(
      <App start={{ snapshot: { status: "ready", data: without }, ...stateWith(choices, open) }} />,
    );
    const words = (markup: string) => text(markup).replaceAll(`${LABEL} `, "");
    expect(text(page).split(LABEL).length).toBeGreaterThan(20);
    expect(text(plain)).not.toContain(LABEL);
    expect(rowsOf(page).length).toBeGreaterThan(300);
    expect(words(page)).toBe(words(plain));
  });

  it.each([
    [
      "Herald of Thunder",
      `With Lightning Arrow Works well. Herald of Thunder: It releases lightning bolts after you kill a Shocked enemy. Lightning Arrow can cause Shock. Condition: An attack hit that is not from a Herald must kill a Shocked enemy.`,
    ],
    [
      "Seismic Cry",
      "With Lightning Arrow No direct link. Seismic Cry: It Empowers your next Slams with one more Aftershock. Lightning Arrow is not a Slam. The skill can still be useful, and another skill can meet this need.",
    ],
    ["Contagion", "With Lightning Arrow Not known. The tool found no link. It does not check each kind of link yet."],
  ])("give the result in the box of %s, before the description", (label, words) => {
    const box = boxOf(arrow, label);
    expect(box).toContain(`${words} Description`);
    expect(boxOf({}, label)).not.toContain("With Lightning Arrow");
  });

  it("have no such part in the box of the main skill", () => {
    const box = boxOf(arrow, "Lightning Arrow");
    expect(box).not.toContain("With Lightning Arrow");
    expect(box).toContain("Shock (can cause) Lightning Arrow can cause Shock, by itself. Supports, passives and items can change this.");
  });
});

describe("the ailments that the selected skills can cause", () => {
  const arrow: Partial<BuildChoices> = { mainSkill: "Lightning Arrow" };
  const formState = (choices: Partial<BuildChoices>): PlannerState => ({ ...stateWith(choices), view: "form" });
  const buttons = (markup: string) =>
    [...(markup.match(/<div role="group" aria-labelledby="caused-mechanics"[^>]*>(.*?)<\/div>/s)?.[1] ?? "").matchAll(/<span class="group\/chip.*?<\/button><\/span>/gs)].map(
      ([chip]) => chip,
    );

  it("have a button that selects the mechanic, sets its weight and removes it", () => {
    const start = formState(arrow);
    const [chip, ...others] = buttons(html(start));
    expect(others).toEqual([]);
    expect(text(chip!).trim()).toBe("Shock");
    // The same button as the other mechanics: a click selects, and only the word opens the box (D-098).
    expect(chip).toMatch(/<button[^>]*aria-pressed="false"/);
    expect(chip).toMatch(/<button[^>]*class="[^"]*pointer-events-none/);
    expect(chip!.match(/pointer-events-auto[^>]*>([^<]*)</)![1]).toBe("Shock");
    expect(chip).not.toMatch(/aria-(haspopup|expanded|controls)/);

    const selected = withPatch(start, addPreference(start, "Shock", "skill", [], data));
    expect(selected.choices.preferences).toMatchObject([{ mechanic: "Shock", source: "skill" }]);
    expect(buttons(html(selected))[0]).toMatch(/<button[^>]*aria-pressed="true"/);
    const low = withPatch(selected, setPreferenceWeight(selected, 0, "low"));
    expect(planner(low).preferences.rows).toMatchObject([{ mechanic: "Shock", weight: "low" }]);
    const removed = withPatch(low, removePreference(low, planner(low).preferences.causes[0]!.index));
    expect(removed.choices.preferences).toEqual([]);
  });

  it("have a group with a name, as the other suggested mechanics", () => {
    const page = html(formState(arrow));
    for (const [id, title] of [["suggested-mechanics", "Suggested from your selected skills"], ["caused-mechanics", "Your skills can cause"]]) {
      expect(page).toMatch(new RegExp(`<p id="${id}"[^>]*>${title}</p>`));
      expect(page).toContain(`<div role="group" aria-labelledby="${id}"`);
    }
  });

  it("show the condition in the box and in the match, and by itself only without one", () => {
    const howl = boxOf({ preferences: [pick("Freeze")] }, "Arctic Howl");
    const FREEZE = "Condition: Another skill must first bring the enemy to Primed for Freeze.";
    expect(howl).toContain(`Arctic Howl can cause Chill, by itself. Arctic Howl can cause Freeze. ${FREEZE} Supports, passives and items can change this.`);
    expect(howl).toContain(`Freeze +4: can cause it. ${FREEZE}`);
    const gas = boxOf({ preferences: [pick("Ignite"), pick("Poison")] }, "Gas Arrow");
    const IGNITE = "Condition: A Detonator Skill must make the gas explode.";
    expect(gas).toContain(`Gas Arrow can cause Ignite. ${IGNITE}`);
    expect(gas).toContain(`Ignite +4: can cause it. ${IGNITE}`);
    expect(gas).toContain("Gas Arrow can cause Poison, by itself.");
    expect(gas).toMatch(/Poison \+4: can cause it\. (?!Condition)/);
  });

  it("have no button when no selected skill can cause one", () => {
    for (const choices of [{}, { mainSkill: "Earthquake" }, { mainSkill: "Herald of Thunder" }]) {
      expect(planner(formState(choices)).preferences.causes).toEqual([]);
      expect(text(html(formState(choices)))).not.toContain("Your skills can cause");
    }
    const { causes } = planner(formState({ mainSkill: "Earthquake", additionalSkills: [add("Spark")] })).preferences;
    expect(causes).toEqual([{ name: "Shock", index: -1, neverUse: false }]);
  });

  it("give a match without a star for a skill that causes one, and with a star for a skill that uses one", () => {
    const page = listPage({ mainSkill: "Arc", preferences: [pick("Shock")] }, { limits: { full: 700 } });
    const chips = (name: string) => rowsOf(page).find((row) => row.name === name)!.chips;
    expect(chips("Lightning Arrow")).toEqual(["Shock · High"]);
    expect(chips("Herald of Thunder")).toEqual(["Shock* · High"]);
    const preferences = [pick("Shock")];
    expect(boxOf({ preferences }, "Lightning Arrow")).toContain("Shock +4: can cause it.");
    expect(boxOf({ preferences }, "Herald of Thunder")).toContain(
      "It releases lightning bolts after you kill a Shocked enemy. Condition: An attack hit that is not from a Herald must kill a Shocked enemy.",
    );
  });
});

describe("the notes of a skill that the choices remove", () => {
  const NOTE = "The snapshot records a unique-item source. Its availability is unverified.";
  const ash = menus.additional.find(({ label, skill }) => skill.displayName === "Herald of Ash" && label !== "Herald of Ash")!.label;

  it.each([
    ["Never use", { neverUse: ["Fire"] }],
    ["Must", { preferences: [pick("AoE"), pick("Cold", MUST)] }],
  ])("are the same in the box as before the %s", (_, rule) => {
    const choices = { ...arc, preferences: [pick("AoE")] };
    const inList = (value: Partial<BuildChoices>) =>
      planner(stateWith(value)).list!.content!.groups.some(({ skills }) => skills.some(({ label }) => label === ash));
    expect([inList(choices), inList({ ...choices, ...rule })]).toEqual([true, false]);
    expect(boxOf(choices, ash)).toContain(NOTE);
    expect(boxOf({ ...choices, ...rule }, ash)).toContain(NOTE);
  });
});

describe("a warning about a preference", () => {
  it("stays in the box of a skill that Never use removes, also with a repeated preference", () => {
    const WARNING = "unsure: Projectile";
    const warningsOf = (choices: Partial<BuildChoices>) =>
      planner({ ...stateWith(choices), view: "form" }).info.skill(optionOf("Skeletal Arsonist").skill.id)!.warnings;
    const choices = { preferences: [pick("Projectile")] };
    expect(warningsOf(choices)).toEqual([WARNING]);
    expect(warningsOf({ ...choices, neverUse: ["Fire"] })).toEqual([WARNING]);
    expect(warningsOf({ preferences: [pick("Projectile"), pick("Projectile")], neverUse: ["Fire"] })).toEqual([WARNING]);
    expect(warningsOf({ neverUse: ["Fire"] })).toEqual([]);
  });
});

describe("the row of an added skill of another ascendancy", () => {
  it("stays with a disabled button after the player removes the skill, so the focus needs its name", () => {
    // Blood Boil needs the Ritualist.
    const filters = { mechanics: [], source: "all" as const, otherAscendancies: true };
    const state = stateWith({ ...arc, additionalSkills: [add("Blood Boil", "interested")] }, { filters, open: { none: true }, limits: { none: 700 } });
    const rowIn = (now: PlannerState) => rowsOf(html(now)).find(({ name }) => name === "Blood Boil")!;
    expect(rowIn(state).button).toContain('aria-label="Added: Blood Boil. Remove it."');
    expect(rowIn(state).button).not.toContain('disabled=""');
    const removed = withPatch(state, removeFromList(state, optionOf("Blood Boil").skill.id, { data, menus }));
    expect(rowIn(removed).button).toContain('aria-label="Add Blood Boil"');
    expect(rowIn(removed).button).toContain('disabled=""');
  });
});
