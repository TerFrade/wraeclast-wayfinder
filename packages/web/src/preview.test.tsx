import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { previewSkills, type PreviewData } from "../../data/src/preview/browser.js";
import { orderAdditionalSkills, preferenceMatchLabels, scoreAdditionalSkills } from "./additional-skills.js";
import { mainSkillIssue } from "./feedback.js";
import { initialChoices, toBuildIntent, type BuildChoices } from "./form.js";
import { loadLocalPreviewData } from "./local-preview-data.js";
import { previewAllSkills, skillMenus, skillOptionLabels, suggestionList } from "./suggestions.js";
import { Preview } from "./preview.js";

let data: PreviewData;

function build(choices: BuildChoices) {
  const result = previewAllSkills(toBuildIntent(choices), data);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result;
}

function render(choices: BuildChoices, result = build(choices)) {
  return renderToStaticMarkup(
    <Preview
      result={result}
      requestedMainSkill={choices.mainSkill}
      mainSkillMessage={mainSkillIssue(result, data.rules.weaponRequirements)}
      variantNames={new Set()}
      skillLabels={new Map()}
    />,
  );
}

describe("preview presentation with local data", () => {
  beforeAll(() => {
    data = loadLocalPreviewData();
  });

  it("always shows the shared label of the record in the closed row", () => {
    const herald = new Set(["Herald of Ash", "Lightning Arrow"]);
    const closedRows = (weapon: string) => {
      const all = build({
        ...initialChoices,
        weapon,
        preferences: [
          { mechanic: "Fire", weight: "high" },
          { mechanic: "Lightning", weight: "low" },
        ],
      });
      const result = {
        ...all,
        ranking: { ...all.ranking, rows: all.ranking.rows.filter((row) => herald.has(row.name)) },
      };
      const html = renderToStaticMarkup(
        <Preview
          result={result}
          requestedMainSkill=""
          variantNames={new Set()}
          skillLabels={skillOptionLabels(data)}
        />,
      );
      const shown = [
        ...html.slice(html.indexOf("<ol")).matchAll(/<summary.*?<span class="font-semibold[^>]*>([^<]*)</g),
      ].map((match) => match[1]!);
      expect(shown).toHaveLength(result.ranking.rows.length);
      return new Map(result.ranking.rows.map((row, index) => [row.id, shown[index]!]));
    };
    const [gem, unique] = ["Metadata/Items/Gems/SkillGemHeraldOfAsh", "Metadata/Items/Gems/UniqueSkillGemHeraldOfAsh"];
    // With this weapon, only the unique record is in the list. The plain name would show it as the gem.
    const staves = closedRows("Staves");
    expect([staves.get(gem), staves.get(unique)]).toEqual([undefined, "Herald of Ash · Unique item, name unknown"]);
    const bows = closedRows("Bows");
    expect([bows.get(gem), bows.get(unique)]).toEqual(["Herald of Ash", "Herald of Ash · Unique item, name unknown"]);
    // This skill has one record.
    const one = data.objects.skills.filter((skill) => skill.displayName === "Lightning Arrow");
    expect(one).toHaveLength(1);
    expect(bows.get(one[0]!.id)).toBe("Lightning Arrow");
  });

  it.each(["required", "interested"] as const)(
    "keeps Holyflame Link in its %s role and reports no suggested match",
    (mode) => {
      const preferences = [{ mechanic: "Link", weight: "medium" as const }];
      const baseline = build({ ...initialChoices, preferences });
      const recordId = "Metadata/Items/Gem/SkillGemHolyflameLink";
      expect(baseline.ranking.rows.find((row) => row.id === recordId)?.matches).toEqual([
        expect.objectContaining({ preference: "Link" }),
      ]);

      const choices = {
        ...initialChoices,
        preferences,
        additionalSkills: [{ name: "Holyflame Link", mode, selection: { recordId, snapshotId: data.snapshotId } }],
      };
      const result = build(choices);
      expect(result.ranking.rows.map(({ id, score }) => [id, score])).toEqual(
        baseline.ranking.rows.filter(({ id }) => id !== recordId).map(({ id, score }) => [id, score]),
      );
      const markup = render(choices, result);
      expect(markup).toContain("Holyflame Link");
      expect(markup).toContain(mode === "required" ? "Must use" : "Interested in");
      expect(markup).toContain("Link</strong>:  No suggested skill matches.");
      expect(markup).toContain("No suggested skill matches your preferences. Change a preference or another choice.");
    },
  );

  it("distinguishes a match outside the display limit from an unscorable preference", () => {
    const choices: BuildChoices = {
      ...initialChoices,
      preferences: [
        { mechanic: "Attack", weight: "high" },
        { mechanic: "Link", weight: "low" },
        { mechanic: "Unrecognised mechanic fixture", weight: "medium" },
      ],
    };
    const all = build(choices);
    const matchesLink = (row: (typeof all.ranking.rows)[number]) =>
      row.matches.some(({ preference }) => preference === "Link");
    expect(suggestionList(all.ranking).rows.some(matchesLink)).toBe(false);
    expect(all.ranking.rows.some(matchesLink)).toBe(true);

    const markup = render(choices, all);
    expect(markup).toContain("Attack</strong>:  Matches suggested skills.");
    expect(markup).toContain("group-open:hidden");
    expect(markup).toContain("Link</strong>:  Matches suggested skills.");
    const disclosure = markup.indexOf("<details");
    expect(disclosure).toBeGreaterThan(0);
    expect(markup.slice(0, disclosure)).toContain(
      "Unrecognised mechanic fixture</strong>:  The preview cannot score this preference.",
    );
    expect(markup).toContain("(+4)");
  });

  it("shows source conditions for text-derived matches inside the skill disclosure without changing scores", () => {
    const choices: BuildChoices = {
      ...initialChoices,
      preferences: [
        { mechanic: "AoE", weight: "high" },
        { mechanic: "Fire", weight: "high" },
      ],
    };
    const result = build(choices);
    const acid = result.ranking.rows.find(({ name }) => name === "Acidic Concoction");
    if (!acid) throw new Error("Expected Acidic Concoction");
    expect(acid.score).toBe(8);
    expect(acid.matches).toEqual(
      expect.arrayContaining([expect.objectContaining({ preference: "Fire", evidence: "added", points: 4 })]),
    );
    const markup = render(choices, { ...result, ranking: { ...result.ranking, rows: [acid] } });
    expect(markup).toContain("cloud will explode if hit by a Detonator Skill");
    expect(markup).toContain(
      "A hit on a poisoned enemy can create a gas cloud. A Detonator can explode the cloud for Fire damage.",
    );
    expect(markup).toContain('matches a skill tag <span class="tabular-nums text-secondary-foreground">(+4)</span>');
    expect(markup).toContain("target that is Poisoned");
    expect(markup).toContain("Matches can have conditions. The preview does not check them");
    expect(markup.indexOf("Skill description")).toBeGreaterThan(
      markup.indexOf("</summary>", markup.indexOf("Acidic Concoction")),
    );
    expect(markup).not.toContain("[Detonator]");

    const differentSnapshot = render(choices, {
      ...result,
      ranking: {
        ...result.ranking,
        snapshot: { ...result.ranking.snapshot, snapshotId: "different-source" },
        rows: [acid],
      },
    });
    expect(differentSnapshot).not.toContain(
      "A hit on a poisoned enemy can create a gas cloud. A Detonator can explode the cloud for Fire damage.",
    );
    expect(differentSnapshot).toContain("The preview cannot confirm the conditions for this match.");

    const ball = result.ranking.rows.find(({ name }) => name === "Ball Lightning");
    if (!ball) throw new Error("Expected Ball Lightning");
    const ballMarkup = render(choices, { ...result, ranking: { ...result.ranking, rows: [ball] } });
    expect(ballMarkup).toContain("Consumes a Fire Infusion");
    expect(ballMarkup).toContain("The skill consumes a Fire Infusion to create Ignited Ground and a Fire explosion.");

    const noDescription = new Map(result.labelsById);
    noDescription.set(acid.id, { ...noDescription.get(acid.id)!, descriptions: [] });
    const missingMarkup = render(choices, {
      ...result,
      labelsById: noDescription,
      ranking: { ...result.ranking, rows: [acid] },
    });
    expect(missingMarkup).toContain("No description is available in this snapshot.");
  });

  it("does not present an unreviewed text-match reason as confirmed", () => {
    const choices: BuildChoices = { ...initialChoices, preferences: [{ mechanic: "Fire", weight: "high" }] };
    const result = build(choices);
    const row = result.ranking.rows.find(({ name }) => name === "Blazing Vortex");
    if (!row) throw new Error("Expected Blazing Vortex");
    expect(row.matches).toEqual(expect.arrayContaining([expect.objectContaining({ evidence: "added" })]));
    const markup = render(choices, { ...result, ranking: { ...result.ranking, rows: [row] } });
    expect(markup).toContain("The preview cannot confirm the conditions for this match.");
    expect(markup).not.toContain("The skill deals this damage type.");
  });

  it("shows the skill description without a text-derived preference match", () => {
    const choices: BuildChoices = { ...initialChoices, preferences: [{ mechanic: "AoE", weight: "high" }] };
    const result = build(choices);
    const acid = result.ranking.rows.find(({ name }) => name === "Acidic Concoction");
    if (!acid) throw new Error("Expected Acidic Concoction");
    expect(acid.matches).toEqual([expect.objectContaining({ preference: "AoE", evidence: "tag" })]);
    const markup = render(choices, { ...result, ranking: { ...result.ranking, rows: [acid] } });
    expect(markup).toContain("Skill description");
    expect(markup).toContain("cloud will explode if hit by a Detonator Skill");
    expect(markup).not.toContain(
      "A hit on a poisoned enemy can create a gas cloud. A Detonator can explode the cloud for Fire damage.",
    );
    expect(markup).not.toContain("The preview cannot confirm the conditions for this match.");
  });

  it("treats blank source descriptions as unavailable", () => {
    const choices: BuildChoices = { ...initialChoices, preferences: [{ mechanic: "AoE", weight: "high" }] };
    const altered: PreviewData = {
      ...data,
      objects: {
        ...data.objects,
        skills: data.objects.skills.map((skill) =>
          skill.displayName !== "Acidic Concoction"
            ? skill
            : {
                ...skill,
                grantedSkills: skill.grantedSkills.map((grant) => ({ ...grant, description: "  " })),
              },
        ),
      },
    };
    const result = previewSkills(toBuildIntent(choices), altered, 1000);
    if (!result.ok) throw new Error("Expected preview");
    const acid = result.ranking.rows.find(({ name }) => name === "Acidic Concoction");
    if (!acid) throw new Error("Expected Acidic Concoction");
    const markup = render(choices, { ...result, ranking: { ...result.ranking, rows: [acid] } });
    expect(markup).toContain("No description is available in this snapshot.");
  });

  it("retains the Main Skill on an equipment conflict and hides the ranked results", () => {
    const choices = { ...initialChoices, mainSkill: "Fulmination", weapon: "Dagger", offHand: "Wand" };
    const markup = render(choices);
    expect(markup).toContain("Required main skill");
    expect(markup).toContain("Fulmination");
    expect(markup).toContain("Blocking conflict");
    expect(markup).not.toContain("Skills to consider");
    expect(markup).not.toContain("Showing 0 of");
    expect(markup).toContain("Preview details");
    expect(markup).toContain(data.snapshotId);
  });

  it.each([
    ["Pestilent Volley", "Fire", "Knives lodged in a poisoned enemy create a gas cloud."],
    ["Rend", "Lightning", "The skill can consume a Power Charge"],
    ["Werewolf Pack", "Cold", "The summoned Werewolves deal Cold damage when they die."],
    ["Elemental Discharge", "Cold", "The recorded match has an unconfirmed condition."],
    ["Oil Barrage", "Lightning", "The skill can consume Power Charges to channel"],
    ["Fragmentation Rounds", "Cold", "when they hit a Frozen enemy or an Ice Crystal"],
    ["Concussive Trap", "Cold", "when it hits a Frozen enemy"],
    ["Concussive Trap", "Fire", "embers spread Ignite as Ignited Ground"],
    ["Comet", "Fire", "consume a Fire Infusion to cause a blast of ice and fire"],
    ["Firestorm", "Cold", "consume a Cold Infusion to rain ice bolts"],
    ["Firestorm", "Lightning", "consume a Lightning Infusion to cause lightning bolts"],
    ["Flame Wall", "Lightning", "consume a Lightning Infusion to add Lightning damage"],
    ["Frost Wall", "Lightning", "consume a Lightning Infusion to add a Lightning explosion"],
    ["Flame Breath", "Lightning", "consume a Power Charge to gain extra Lightning damage"],
    ["Blade Plunge", "Lightning", "Chaining Lightning beams can charge the blades"],
    ["Gas Arrow", "Detonator", "A Detonator can explode the gas cloud."],
    ["Oil Grenade", "Detonator", "A Detonator or Ignited Ground can ignite the Oil."],
  ])("explains the recorded %s match for %s", (skill, mechanic, explanation) => {
    const choices: BuildChoices = { ...initialChoices, preferences: [{ mechanic, weight: "high" }] };
    const result = build(choices);
    const row = result.ranking.rows.find(({ name }) => name === skill);
    if (!row) throw new Error(`Expected ${skill}`);
    expect(row.matches.some((match) => match.preference === mechanic)).toBe(true);
    expect(render(choices, { ...result, ranking: { ...result.ranking, rows: [row] } })).toContain(explanation);
  });

  it("shows separate acquisition badges for Alchemist's Boon without a generic weapon warning", () => {
    const choices: BuildChoices = {
      ...initialChoices,
      weapon: "Dagger",
      preferences: [{ mechanic: "Buff", weight: "high" }],
    };
    const result = build(choices);
    const boon = result.ranking.rows.find(({ name }) => name === "Alchemist's Boon");
    if (boon === undefined) throw new Error("Expected Alchemist's Boon in the ranked skills");
    expect(boon.weapon).toBe("unknown");
    expect(result.labelsById.get(boon.id)).toMatchObject({
      sources: ["Uncut Spirit Gem (Level 4)", "Lament Amulet"],
      needs: [],
      showUnknownWeapon: false,
    });

    const markup = render(choices, { ...result, ranking: { ...result.ranking, rows: [boon] } });
    expect(markup).toContain("Uncut Spirit Gem (Level 4)</span>");
    expect(markup).toContain("Lament Amulet</span>");
    expect(markup).not.toContain("Weapon compatibility unknown");
    expect(markup).not.toContain("weapon: not stated");
  });

  it("keeps a stated weapon requirement even when a skill has a gem source", () => {
    const choices: BuildChoices = {
      ...initialChoices,
      weapon: "Quarterstaff",
      preferences: [{ mechanic: "Attack", weight: "high" }],
    };
    const result = build(choices);
    const ice = result.ranking.rows.find(({ name }) => name === "Ice Strike");
    if (ice === undefined) throw new Error("Expected Ice Strike in the ranked skills");

    const markup = render(choices, { ...result, ranking: { ...result.ranking, rows: [ice] } });
    expect(markup).toContain("Quarterstaff</span>");
    expect(markup).toContain("Skill gem</span>");
  });

  it("uses a generic gem label when the uncut family has no source evidence", () => {
    const choices = { ...initialChoices, mainSkill: "Skeletal Frost Mage" };
    const result = build(choices);
    const markup = render(choices, { ...result, ranking: { ...result.ranking, rows: [] } });
    expect(markup).toContain("Skeletal Frost Mage");
    expect(markup).toContain("Skill gem</span>");
    expect(markup).not.toContain("Uncut Spirit Gem");
  });

  it("keeps the required Main Skill visible and blocks suggestions for a conflicting character", () => {
    const choices = { ...initialChoices, characterClass: "Duelist", ascendancy: "Knight", mainSkill: "Demon Form" };
    const result = build(choices);
    expect(result.characterSources.blocking).toEqual(["Demon Form requires Witch / Infernalist."]);
    expect(result.characterSources.common).toEqual([{ characterClass: "Witch", ascendancy: "Infernalist" }]);
    const markup = render(choices, result);
    expect(markup).toContain("Required main skill");
    expect(markup).toContain("Demon Form requires Witch / Infernalist.");
    expect(markup).not.toContain("Skills to consider");
    const fixed = { ...choices, characterClass: "Witch", ascendancy: "Infernalist" };
    expect(build(fixed).characterSources.blocking).toEqual([]);
    expect(render(fixed)).toContain("Skills to consider");
  });

  it.each(["required", "interested"] as const)("reports an exclusive source for an additional %s skill", (mode) => {
    const choices = {
      ...initialChoices,
      characterClass: "Duelist",
      ascendancy: "Knight",
      additionalSkills: [{ name: "Demon Form", mode }],
    };
    const result = build(choices);
    const markup = render(choices, result);
    expect(markup).toContain("Demon Form requires Witch / Infernalist.");
    expect(result.characterSources.blocking.length).toBe(mode === "required" ? 1 : 0);
    expect(markup.includes("Skills to consider")).toBe(mode === "interested");
  });

  it("blocks mutually exclusive required sources even when character choices are open", () => {
    const choices = {
      ...initialChoices,
      mainSkill: "Demon Form",
      additionalSkills: [{ name: "Hollow Form", mode: "required" as const }],
    };
    const result = build(choices);
    expect(result.characterSources.common).toEqual([]);
    expect(result.characterSources.blocking).toEqual([
      "The required skills need different ascendancies. Remove a conflicting skill or change an additional skill to Interested in.",
    ]);
    expect(render(choices, result)).not.toContain("Skills to consider");
  });

  /** The page after "Preview skills": the names in the list and the visible text. */
  function page(choices: BuildChoices) {
    const markup = render(choices);
    return {
      markup,
      rows: [...markup.matchAll(/<summary.*?<span class="font-semibold[^>]*>([^<]*)</g)].map((match) => match[1]!),
    };
  }

  it("asks for a preference and shows no ranked list when there is none", () => {
    const { markup, rows } = page(initialChoices);
    expect(markup).toContain("Add a preference to see matching skills.");
    expect(rows).toEqual([]);
    for (const text of ["<ol", "Show more", "Showing", "alphabetical", "Required main skill"])
      expect(markup).not.toContain(text);
  });

  it("keeps the result for the main skill when there is no preference", () => {
    const { markup, rows } = page({ ...initialChoices, mainSkill: "Spark" });
    expect(markup).toContain("Add a preference to see matching skills.");
    expect(rows).toEqual([]);
    expect(markup).toMatch(/Required main skill<\/h3><p[^>]*>Spark<\/p>/);
    const conflict = page({ ...initialChoices, mainSkill: "Ice Strike", weapon: "Dagger" }).markup;
    expect(conflict).toContain("Blocking conflict");
    expect(conflict).toContain("Ice Strike can’t be used with the selected equipment.");
    expect(conflict).not.toContain("Add a preference");
  });

  it("says so when the preview cannot score any preference", () => {
    const { markup, rows } = page({
      ...initialChoices,
      mainSkill: "Spark",
      preferences: [{ mechanic: "Unrecognised mechanic fixture", weight: "high" }],
    });
    expect(markup).toContain(
      "The preview cannot score your preferences. Add a different preference to see matching skills.",
    );
    expect(markup).toContain("Required main skill");
    expect(markup).not.toContain("Showing");
    expect(rows).toEqual([]);
  });

  it("says for a known tag that the tool cannot use it, and for another name that it does not know it", () => {
    const result = (mechanic: string) =>
      page({ ...initialChoices, preferences: [{ mechanic, weight: "high" }] }).markup;
    for (const name of ["Cast", "vaal"]) {
      expect(result(name)).toContain(
        "The preview cannot score this preference. The data has a skill tag with this name, but the tool cannot use it.",
      );
      expect(result(name)).not.toContain("does not know this name");
    }
    expect(result("Unrecognised mechanic fixture")).toContain(
      "The preview cannot score this preference. The tool does not know this name.",
    );
  });

  it("shows 15 skills for Fire and the correct number of further matches", () => {
    const { markup, rows } = page({ ...initialChoices, preferences: [{ mechanic: "Fire", weight: "high" }] });
    expect(rows).toHaveLength(15);
    expect(markup).toContain("Skills with the same score are in alphabetical order.");
    expect(markup).toContain("99 more skills match. All of them have the same score as the last skill shown.");
    expect(markup).toContain("Showing 15 of 114 matching skills.");
    expect(markup).toMatch(/<button[^>]*type="button"[^>]*>Show more<\/button>/);
  });

  it("has no Show more button when all matches are shown", () => {
    const { markup, rows } = page({ ...initialChoices, preferences: [{ mechanic: "Link", weight: "high" }] });
    expect(rows).toEqual(["Holyflame Link"]);
    expect(markup).toContain("Showing 1 of 1 matching skills.");
    expect(markup).not.toContain("Show more");
  });

  it("shows the full label of the selected record in the main skill box and in the additional skills", () => {
    const recordId = data.objects.skills.find(
      (skill) => skillOptionLabels(data).get(skill.id) === "Spark · Triggered by Earthbound",
    )!.id;
    const selection = { recordId, snapshotId: data.snapshotId };
    const labelled = (choices: BuildChoices) =>
      renderToStaticMarkup(
        <Preview
          result={build(choices)}
          requestedMainSkill={choices.mainSkill}
          variantNames={new Set()}
          skillLabels={skillOptionLabels(data)}
        />,
      );
    expect(labelled({ ...initialChoices, mainSkill: "Spark", mainSkillSelection: selection })).toMatch(
      /Required main skill<\/h3><p[^>]*>Spark · Triggered by Earthbound<\/p>/,
    );
    expect(
      labelled({ ...initialChoices, additionalSkills: [{ name: "Spark", mode: "interested", selection }] }),
    ).toMatch(/Additional skills<\/h3>.*<span class="font-semibold">Spark · Triggered by Earthbound<\/span>/);
  });

  it("shows the same match labels in the closed row and in the additional skill menu", () => {
    const choices: BuildChoices = {
      ...initialChoices,
      preferences: [
        { mechanic: "Fire", weight: "high" },
        { mechanic: "AoE", weight: "medium" },
        { mechanic: "Bleeding", weight: "low" },
      ],
    };
    const closed = new Map(
      [...render(choices).matchAll(/<li class="min-w-0">.*?<\/summary>/g)].map(([row]) => [
        row.match(/<span class="font-semibold[^>]*>([^<]*)</)![1]!.replaceAll("&#x27;", "'"),
        [...row.matchAll(/<span class="rounded-sm bg-card[^>]*>([^<]*)</g)].map((match) => match[1]!),
      ]),
    );
    expect(closed.size).toBe(15);
    // The menu of the page: the options, their scores and the labels.
    const { rows } = scoreAdditionalSkills(data, choices.preferences);
    for (const { skill } of orderAdditionalSkills(skillMenus(data).additional, new Set(), rows)) {
      const labels = closed.get(skill.displayName);
      if (
        labels === undefined ||
        !build(choices)
          .ranking.rows.slice(0, 15)
          .some(({ id }) => id === skill.id)
      )
        continue;
      expect(labels, skill.displayName).toEqual(
        preferenceMatchLabels(rows.get(skill.id)!.matches).map(({ shortLabel }) => shortLabel),
      );
      closed.delete(skill.displayName);
    }
    expect([...closed.keys()]).toEqual([]);
    expect(page(choices).markup).toMatch(/>Fire\* · High</);
  });

  it("explains the star only when a shown row has a text match", () => {
    const note = "* means a text match with unconfirmed conditions.";
    const starred = (mechanic: string) =>
      page({ ...initialChoices, preferences: [{ mechanic, weight: "high" }] }).markup;
    expect(starred("Bleeding")).toContain(note);
    expect(starred("Bleeding")).toContain(">Bleeding* · High<");
    const tagOnly = starred("Attack Speed");
    expect(tagOnly).toContain(">Attack Speed · High<");
    expect(tagOnly).not.toContain(note);
    // A text match on a hidden row does not count.
    const { ranking } = build({ ...initialChoices, preferences: [{ mechanic: "Bleeding", weight: "high" }] });
    const tagged = ranking.rows
      .slice(0, 15)
      .map((row) => ({ ...row, matches: row.matches.map((match) => ({ ...match, evidence: "tag" as const })) }));
    const hidden = { preferences: ranking.preferences, rows: [...tagged, ranking.rows[15]!] };
    expect(suggestionList(hidden).hasTextMatch).toBe(false);
    expect(suggestionList(hidden, 16).hasTextMatch).toBe(true);
  });

  it("shows the GGG notice at the bottom before the data is there", async () => {
    vi.stubGlobal("document", { getElementById: () => null });
    try {
      const { App } = await import("./main.js");
      const text = renderToStaticMarkup(<App />).replaceAll("&#x27;", "'");
      expect(text).toContain("Loading the game data snapshot.");
      expect(text).toMatch(
        /<footer[^>]*>This product isn't affiliated with or endorsed by Grinding Gear Games in any way\.<\/footer><\/main>$/,
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
