// Tests with Path of Building (PoB). They run one after the other, because only one PoB process may run at a time.

import { existsSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadSnapshotSet, readSnapshotSetFile } from "../set.js";
import { createAdapter, rememberAnswers } from "./adapter.js";
import { DOWNLOAD_COMMAND, engineDir } from "./engine-files.js";
import { ENGINE_LIMITS, startEngine, type Engine } from "./engine.js";
import type { SetupResult } from "./format.js";
import { REVIEWED_LIST } from "./left-out.js";
import { trialRuns } from "./setups.js";
import { BUILD_FILE, BUILD_FILE_INPUT, COIN_SLOTS, readBuildFile, readXmlFile, XML_FILE, XML_INPUT } from "./trial.js";

const installed = existsSync(engineDir());
const TIME = 120_000;
const pobFolders = (): string[] => readdirSync(tmpdir()).filter((name) => name.startsWith("wayfinder-pob-"));

describe.skipIf(!installed)(`with the PoB files (skipped when they are absent, get them with: ${DOWNLOAD_COMMAND})`, () => {
  const set = loadSnapshotSet(readSnapshotSetFile(), { allowUnverified: true });
  const runs = trialRuns(set);
  const input = (id: string) => runs.find((run) => run.id === id)!.input;
  const sample = input("spark/2/SkillGemSpark+SupportGemConsideredCasting");
  let engine: Engine;
  let first: SetupResult;

  beforeAll(async () => {
    engine = await startEngine();
    first = await createAdapter(set, engine).calculate(sample);
  }, TIME);
  afterAll(() => engine.stop());

  it("calculates the sample setup", () => {
    expect(first).toMatchObject({ state: "partial", values: { hit: { lightning: { min: 3, max: 61 } }, critChance: 9, manaCost: 17 }, versions: { pobVersion: "0.28.1" } });
  });

  it("gives the same result after a different build in the same process", async () => {
    await createAdapter(set, engine).calculate(input("cyclone/2/SkillGemRendingDash+SupportGemSecondWind"));
    expect(await createAdapter(set, engine).calculate(sample)).toEqual(first);
  }, TIME);

  it("adds one passive node at a time, and does not change the setup", async () => {
    const adapter = createAdapter(set, engine);
    const [proficiency, bruteStrength] = [58397, 50392];
    const { before, nodes } = await adapter.comparePassives({ ...sample, modifierLines: [...sample.modifierLines, "+100 to Strength"] }, [bruteStrength, proficiency, bruteStrength]);
    expect(nodes.map(({ name }) => name)).toEqual(["Brute Strength", "Proficiency", "Brute Strength"]);
    expect(nodes[0]!.values.averageHit).toBeGreaterThan(before.averageHit!);
    expect(nodes[1]!.values.averageHit).toBe(before.averageHit);
    expect(nodes[2]).toEqual(nodes[0]);
    expect(nodes.flatMap(({ unread }) => unread)).toEqual([]);
    await expect(adapter.comparePassives(sample, [1])).rejects.toThrow("PoB does not know the passive node 1.");
    expect(await adapter.calculate(sample)).toEqual(first);
  }, TIME);

  // The sample is already partial. adapter.test.ts shows the change from complete to partial.
  it("names an effect as missing when its entry of the reviewed list goes away", async () => {
    const { spark_min_time_between_target_clearing_ms: _, ...stats } = REVIEWED_LIST.stats;
    const isEntry = ({ effect }: { effect: string }) => effect.startsWith("spark_min_time_between_target_clearing_ms");
    expect(first.leftOut.some(isEntry)).toBe(false);
    expect((await createAdapter(set, engine, { ...REVIEWED_LIST, stats }).calculate(sample)).leftOut.find(isEntry)).toMatchObject({ answer: "missing" });
  }, TIME);

  it("gives no complete result for Sharpened Blades, Galvanising Blades I and Impaling Blade I", async () => {
    const adapter = createAdapter(set, rememberAnswers(engine));
    const affected = runs.filter((run) => run.input.skill.supports.some((id) => /SupportGem(SharpenedBlades|GalvanisingBlades|ImpalingBlade)$/.test(id)));
    expect(affected).toHaveLength(9);
    for (const run of affected) expect((await adapter.calculate(run.input)).state).toBe("partial");
  }, TIME);

  it.skipIf(!existsSync(BUILD_FILE))("gives a partial result for the build file (skipped when Git does not have it), and names Darkness, the Shades and the Ambush", async () => {
    const { result, imported } = await createAdapter(set, engine).calculateBuildFile(BUILD_FILE_INPUT, readBuildFile());
    expect(result.state).toBe("partial");
    expect(result.values).toMatchObject({ hit: null, averageHit: null, allDps: null });
    const text = result.leftOut.map(({ effect, reason }) => `${effect} ${reason}`).join("\n");
    for (const word of ["Darkness", "Shade", "Ambush"]) expect(text).toContain(word);
    expect(imported).toMatchObject({ ascendancy: "Assassin", items: [], unknownPassives: [], unknownGems: [] });
  }, TIME);

  it.skipIf(!existsSync(XML_FILE))("names each item of the PoB export that PoB does not equip (skipped when Git does not have the file)", async () => {
    const adapter = createAdapter(set, rememberAnswers(engine));
    const { result, imported } = await adapter.calculateXml(XML_INPUT, readXmlFile());
    expect(result.state).toBe("partial");
    expect(imported!.items).toHaveLength(20);
    const lost = (own: typeof result) => own.leftOut.filter(({ source }) => source.startsWith("file item")).map(({ source }) => source);
    expect(lost(result)).toEqual(["file item Coin 1", "file item Coin 2"]);
    expect(result.values!.resistancesBeforeCap).toEqual({ fire: 86, cold: 96, lightning: 78, chaos: 24 });
    const text = result.leftOut.map(({ effect }) => effect).join("\n");
    for (const line of ["Damage with Ambushing Skills", "Damage of Ambushing Hits with this weapon is Lucky", "Strikes deal Splash Damage", "Darkness", "Shade", "When Ambushing"]) expect(text).toContain(line);
    // The export has private IDs.
    expect(JSON.stringify(result)).not.toMatch(/UniqueID|Unique ID|Word IDs|Hash/);
    const coins = await adapter.calculateXml(XML_INPUT, readXmlFile(), { renameSlots: COIN_SLOTS });
    expect(lost(coins.result)).toEqual([]);
    expect(coins.result.values!.averageHit!).toBeGreaterThan(result.values!.averageHit!);
    // PoB does not know Dodge Roll, and it removes the group.
    const others = (answer: string) => result.leftOut.filter((entry) => entry.source.startsWith("file skill") && entry.answer === answer).map(({ source }) => source);
    expect(others("missing")).toEqual(["file skill DodgeRollPlayer"]);
    expect(others("not known")).toHaveLength(9);
    expect(others("not known")).toContain("file skill GrimBargainPlayer");
  }, TIME);

  it.skipIf(!existsSync(XML_FILE))("names each passive of the PoB export that PoB does not allocate (skipped when Git does not have the file)", async () => {
    const adapter = createAdapter(set, rememberAnswers(engine));
    const lost = async (file: string, withoutQuestRewards = false) => (await adapter.calculateXml(XML_INPUT, file, { withoutQuestRewards })).result.leftOut.filter(({ source }) => source === "file passive");
    const file = readXmlFile();
    expect(await lost(file)).toEqual([]);
    expect(await lost(file, true)).toEqual([]);
    // The file does not change. This copy has no node 535, and it has a node that does not exist.
    const changed = file.replace(/(<Spec [^>]*nodes=")([^"]*)"/, (_, start: string, nodes: string) => `${start}${[...nodes.split(",").filter((id) => id !== "535"), "99999999"].join(",")}"`);
    const entries = await lost(changed);
    expect(entries.filter(({ reason }) => reason === "PoB does not know this passive.").map(({ effect }) => effect)).toEqual(["99999999"]);
    expect(entries.filter(({ reason }) => reason === "PoB does not allocate this passive.")).toHaveLength(16);
  }, TIME);

  it.skipIf(!existsSync(XML_FILE))("names each choice of a passive that PoB does not use (skipped when Git does not have the PoB export)", async () => {
    const adapter = createAdapter(set, rememberAnswers(engine));
    const choices = async (file: string) => (await adapter.calculateXml(XML_INPUT, file)).result.leftOut.filter(({ source }) => source === "file passive").map(({ effect }) => effect);
    const file = readXmlFile();
    const attributes = await choices(file.replace(/intNodes="[^"]*"/, 'intNodes=""'));
    expect(attributes).toHaveLength(7);
    expect(attributes).toContain("Attribute (3463): no choice in the file, Attribute in PoB");
    expect(await choices(file.replace('effectId="59392"', 'effectId="1"'))).toEqual(["Clan Relics (22820): choice 1 in the file, none in PoB"]);
    expect(await choices(file.replace("Allocates Deceptive Coin", "Allocates Nothing Known"))).toEqual(["nothing known (from an item)"]);
    // PoB also reads a skill that has only a gem ID.
    const { result } = await adapter.calculateXml(XML_INPUT, file.replace('skillId="GrimBargainPlayer"', 'gemId="Metadata/Items/Gems/SkillGemGrimBargain"'));
    expect(result.leftOut).toContainEqual(expect.objectContaining({ source: "file skill GrimBargainPlayer", answer: "not known" }));
  }, TIME);

  // Each case changes a copy in memory. The adapter must refuse it, because PoB would use a different build and give no error.
  it.skipIf(!existsSync(XML_FILE))("refuses an unusual PoB export and says why (skipped when Git does not have the file)", async () => {
    const adapter = createAdapter(set, engine);
    const file = readXmlFile();
    const group = file.match(/<Skill (?:(?!<\/Skill>)[\s\S])*"ShadowAssaultPlayer"[\s\S]*?<\/Skill>/)![0];
    const inGroup = (from: string | RegExp, to: string) => file.replace(group, group.replace(from, to));
    const second = group.replace('level="19"', 'level="5"');
    const cases: [string, string][] = [
      [file.replace(group, group + second), "The file has the skill ShadowAssaultPlayer more than one time"],
      [file.replace(group, group + second.replace('enabled="true"', 'enabled="false"')), "The file has the skill ShadowAssaultPlayer more than one time"],
      [inGroup('enabled="true"', 'enabled="false"'), "The group of the skill ShadowAssaultPlayer is off"],
      [inGroup('set1="true"', 'set1="false"'), "is not in weapon set 1"],
      [inGroup(/(nameSpec="Heft"[^>]*) enabled="true"/, '$1 enabled="false"'), "The gem Heft in the group of the skill ShadowAssaultPlayer is off"],
      [inGroup('statSetIndex="1"', 'statSetIndex="2"'), "selects a different part"],
      [inGroup('level="19"', 'level="99"'), "has level 99 in the file, and PoB uses 40"],
      [inGroup('corrupted="false"', 'corrupted="true"'), 'supports only corrupted="false" in the part Gem'],
      [file.replace('className="Shadow"', 'className="Witch"'), "The file has className Witch, and PoB uses Shadow"],
      [file.replace('ascendClassName="Assassin"', 'ascendClassName="Nothing"'), "The file has ascendClassName Nothing"],
      [file.replace('treeVersion="1_0"', 'treeVersion="0_4"'), 'supports only treeVersion="1_0"'],
      [file.replace(/<Spec [\s\S]*<\/Spec>/, (spec) => spec + spec), "exactly one part Spec. It has 2"],
      [file.replace("<Sockets>", '<WeaponSet1 nodes="535"/><Sockets>'), "does not know the part WeaponSet1 in Spec"],
      [file.replaceAll('weaponSet="1"', 'weaponSet="2"'), 'supports only weaponSet="1"'],
      [file.replace(/(name="Flask 1"[^>]*)active="false"/, '$1active="true"'), 'supports only active="false" in the part Slot'],
      [file.replace("Item Level: 81", "Selected Variant: 2\nItem Level: 81"), "does not know the line Selected Variant"],
      [file.replace("{desecrated}", "{variant:2}"), "does not know the tag variant"],
      [file.replace(/^(\s*)Quality: 20$/m, "$1Quality: 5\n$&"), "has quality 5 in the file, and PoB uses 20"],
      [file.replace(/^(\s*Base ID: ).*$/m, "$1Nothing"), "has a different base in PoB"],
      [file.replace("</Tree>", ""), "The file is not correct XML"],
      [file.replace(/<Party ([^>]*)\/>/, '<Party $1><ImportedBuffs name="Aura">x</ImportedBuffs></Party>'), "does not know the part ImportedBuffs in Party"],
    ];
    for (const [changed, problem] of cases) {
      expect(changed).not.toBe(file);
      const { result } = await adapter.calculateXml(XML_INPUT, changed);
      expect.soft(result, problem).toMatchObject({ state: "not_evaluated", values: null, problem: expect.stringContaining(problem) });
    }
  }, TIME);

  it.skipIf(!existsSync(BUILD_FILE))("refuses a build file with two copies of the skill (skipped when Git does not have the file)", async () => {
    const file = JSON.parse(readBuildFile()) as { skills: { id: string }[] };
    const own = file.skills.find(({ id }) => id === BUILD_FILE_INPUT.skill.id)!;
    const { result } = await createAdapter(set, engine).calculateBuildFile(BUILD_FILE_INPUT, JSON.stringify({ ...file, skills: [...file.skills, own] }));
    expect(result).toMatchObject({ state: "not_evaluated", problem: expect.stringContaining("more than one time") });
  }, TIME);

  it.skipIf(!existsSync(BUILD_FILE))("names an attribute passive with no note in the build file, and accepts a note on a different passive (skipped when Git does not have the file)", async () => {
    const adapter = createAdapter(set, rememberAnswers(engine));
    const file = JSON.parse(readBuildFile()) as { passives: { id: string; additional_text?: string }[] };
    const passives = async (change: (passive: { id: string; additional_text?: string }) => object | string) =>
      (await adapter.calculateBuildFile(BUILD_FILE_INPUT, JSON.stringify({ ...file, passives: file.passives.map(change) }))).result.leftOut.filter(({ source }) => source === "file passive").map(({ effect }) => effect);
    const before = await passives((passive) => passive);
    const noNote = await passives(({ additional_text: _, ...passive }) => passive);
    expect(noNote).toHaveLength(file.passives.filter(({ additional_text }) => additional_text !== undefined).length);
    expect(noNote).toContain("dexterity46: no choice in the file, Strength in PoB");
    // The format permits a plain ID in place of an object.
    expect(await passives(({ id }) => id)).toEqual(noNote);
    // Each passive with no note in the file is a normal passive.
    expect(await passives((passive) => ({ additional_text: "Take this first", ...passive }))).toEqual(before);
  }, TIME);

  it("names the damage over time that PoB lowers with a text about Hits", async () => {
    const { leftOut, values } = await createAdapter(set, engine).calculate(input("spark/1/SkillGemFlameWall+SupportGemFortress"));
    expect(values!.damageOverTimeDps).toBeCloseTo(3.2);
    expect(leftOut).toContainEqual(expect.objectContaining({ effect: "Supported Skills deal 40% less damage with Hits", reason: "damageOverTimeDps must stay 5.333, and PoB gives 3.2." }));
  }, TIME);

  it("gives an error for a gem ID that PoB does not know", async () => {
    await expect(engine.request("calculate", { characterClass: "Sorceress", characterLevel: 1, gems: [{ id: "Metadata/Items/Gems/Nothing", skillId: "SparkPlayer", level: 1 }], modifierLines: [], settings: {} })).rejects.toThrow("PoB does not know the ID Metadata/Items/Gems/Nothing");
  }, TIME);

  it("lets PoB write only in its temporary folder", async () => {
    const outside = join(tmpdir(), "wayfinder-pob-write-test.txt").replaceAll("\\", "/");
    rmSync(outside, { force: true });
    for (const path of [outside, `${engine.userDir}/../wayfinder-pob-write-test.txt`]) await expect(engine.request("testWrite", { path })).rejects.toThrow("PoB tried to write outside the temporary folder");
    expect(existsSync(outside)).toBe(false);
    await engine.request("testWrite", { path: `${engine.userDir}/inside.txt` });
    expect(existsSync(`${engine.userDir}/inside.txt`)).toBe(true);
  }, TIME);

  it("ends the process and deletes its folder when a calculation is over the limit", async () => {
    await engine.stop();
    const slow = await startEngine({ ...ENGINE_LIMITS, calculationMs: 1 });
    expect(existsSync(slow.userDir)).toBe(true);
    const result = await createAdapter(set, slow).calculate(sample);
    expect(result).toMatchObject({ state: "not_evaluated", values: null });
    expect(result.problem).toContain("the time limit of 0.001 seconds is over");
    expect(existsSync(slow.userDir)).toBe(false);
    await expect(slow.request("calculate", {})).rejects.toThrow("the PoB process has ended");
    await slow.stop();
  }, TIME);

  it("ends the process and deletes its folder when the start is over the limit", async () => {
    const before = pobFolders();
    await expect(startEngine({ ...ENGINE_LIMITS, startMs: 1 })).rejects.toThrow("PoB start: the time limit of 0.001 seconds is over");
    expect(pobFolders()).toEqual(before);
  }, TIME);

  it("gives the same result in two more new processes", async () => {
    for (let count = 0; count < 2; count += 1) {
      const next = await startEngine();
      try {
        expect(await createAdapter(set, next).calculate(sample)).toEqual(first);
      } finally {
        await next.stop();
      }
    }
  }, TIME);
});
