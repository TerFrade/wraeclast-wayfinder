import { describe, expect, it } from "vitest";
import { makeFilters } from "../blueprint/filters.js";
import type { SkillObject } from "../objects/schemas.js";
import { loadToolData } from "./load-tool-data.js";
import { noWeaponRequirementIds } from "./needs.js";
import { POE2DB_NO_WEAPON_NAMES } from "./poe2db-no-weapon-names.js";
import { POE2DB_REQUIREMENT_LINES } from "./poe2db-requirements.js";
import { weaponAnswer, type WeaponData } from "./weapons.js";

/** The approved skills of C35 (D-104). A changed snapshot or rule must not change them without a review. */
const APPROVED = `
Alchemist's Boon; Align Fate; Ancestral Spirits; Animus Splinters; Archmage; Assassin's Mark; Attrition;
Azmerian Swarms; Azmerian Wolf; Barkskin; Bastion of Light; Beetle Swarm; Berserk; Bind Spectre;
Black Powder Blitz; Blasphemy; Blessing of Lunaris; Blink; Blood Boil; Blood Pool; Blood Rage; Blood Reservoir;
Blood Sacrifice; Blood of the Arena; Bloodhound's Mark; Bolstered Bulwark; Bone Offering; Cackling Companions;
Cadigan's Masterwork; Charge Regulation; Chargedflame; Cloak of Darkness; Combat Frenzy; Convalescence;
Dark Effigy; Dead Ringer; Defiance Banner; Demon Form; Demon Magus; Dominate; Dread Banner; Elemental Conflux;
Enduring Legacy; Eternal Rage; Explosive Transmutation; Ezomyte Standard; Feasting Blade; Fervent Cry;
Flamewalker; Freezing Mark; Frostflame; Future-Past; Ghost Dance; Grim Bargain; Grim Feast;
Harbinger of Madness; His Grave Command; His Winnowing Flame; Honourbound Blade; Idle Hands; Infernal Cry;
Intimidate; Into the Breach; Iron Ward; Izaro's Prototype; Kalguuran Standard; Karui Standard;
Kelari's Deception; Kelari's Judgement; Kelari's Malediction; Kelari, the Tainted Sands; Life Remnants;
Lightless Stalker; Lingering Illusion; Mana Remnants; Maraketh Standard; Midnight Zenith; Mist Raven;
Navira's Fracturing; Navira's Oasis; Navira's Well; Navira, the Last Mirage; Oaksworn Flame;
Overwhelming Presence; Pain Offering; Plague Bearer; Power Leylines; Primal Avatar; Primal Bounty;
Pyromantic Pact; Radiance; Raging Spirits; Raise Husk; Raise Zombie; Rapid Reposition; Ravenous Swarm;
Repulsion; Ritual Sacrifice; Runic Tempering; Ruzhan's Fury; Ruzhan's Gambit; Ruzhan's Reckoning;
Ruzhan, the Blazing Sword; Sacrifice; Sanguine Revelry; Scapegoat; Scavenged Plating; Seismic Cry;
Self Sacrifice; Serpent Bearer; Siphon Elements; Siren's Scales; Skeletal Arsonist; Skeletal Brute;
Skeletal Cleric; Skeletal Frost Mage; Skeletal Reaver; Skeletal Storm Mage; Skittering Stone; Sniper's Mark;
Soul Offering; Spell Totem; Spirit Vessel; Stone Ward; Summon Infernal Hound; Summon Squire; Supporting Fire;
Suspend in Time; Tame Beast; Time of Need; Trail of Caltrops; Trinity; Unbound Avatar; Vaal Standard;
Verisium Manifestations; Virtuous Barrier; Voltaic Mark; War Banner; Warmth; Werewolf Pack;
Whispers of the Damned; Wild Protector; Wildwood's Gifts; Withering Presence; Wolf Pack
`.trim().split(/;\s+/);

/**
 * The records that the two extensions add (D-105). Queen's Procession is not here from patch 1.0.1 on. Its type "NonWeaponAttack" and its text
 * "which is not based on your Weapon's damage" are gone, so the data does not show that it needs no weapon.
 */
const ADDED = [
  "Gem/SkillGemAscendancyLeylines", "Gem/SkillGemAscendancyRemnantsOfKalguur",
  "Gem/SkillGemExplodingPoisonToad", "Gems/SkillGemAscendancyConductiveRunes", "Gems/SkillGemByrnabasTornadoCold",
  "Gems/SkillGemByrnabasTornadoLightning", "Gems/SkillGemConductiveRunes", "Gems/SkillGemLeylines", "Gems/SkillGemMountainsWake",
  "Gems/SkillGemRemnantsOfKalguur", "Gems/SkillGemSkeletalSniper", "Gems/SkillGemSkeletalWarrior",
  "Gems/SkillGemTriggeredBloodNovaFromLifeFlask", "Gems/SkillGemTriggeredThunderousImpact", "Gems/SkillGemUniqueAtziriHerald",
  "Gems/UniqueSkillGemWitheringPresence", "Gems/UniqueSkillGemWitheringPresence2",
].map((id) => `Metadata/Items/${id}`);

const { objects, rules, offered } = loadToolData({ allowUnverified: true });
const { weaponData } = makeFilters(objects, rules);
const ids = noWeaponRequirementIds(objects, weaponData, POE2DB_NO_WEAPON_NAMES);
const named = (name: string) => objects.skills.filter((skill) => skill.displayName === name);

describe("no weapon requirement listed (C35, C38)", () => {
  it("applies to exactly the approved skills of the menu", () => {
    const menu = objects.skills.filter((skill) => offered.refusal(skill) === null);
    expect(menu).toHaveLength(626);
    expect(APPROVED).toHaveLength(145);
    expect(ADDED).toHaveLength(17);
    const found = menu.filter(({ id }) => ids.has(id));
    expect(found).toHaveLength(162);
    expect(ids.size).toBe(162);
    const added = new Set(ADDED);
    expect(found.filter(({ id }) => added.has(id)).map(({ id }) => id).sort()).toEqual(ADDED);
    const others = found.filter(({ id }) => !added.has(id));
    expect(others.map(({ displayName }) => displayName).sort()).toEqual([...APPROVED].sort());
    // Two unique records have the same name as the normal gem of C35.
    expect(others.find(({ displayName }) => displayName === "Withering Presence")!.isUnique).toBe(false);
  });

  it("does not apply to Queen's Procession, which can now use the damage of the weapon", () => {
    const [queen] = named("Queen's Procession");
    expect(ids.has(queen!.id)).toBe(false);
    expect(weaponAnswer(queen!, "Warstaff", weaponData)).toEqual({ state: "unknown", source: null });
  });

  it.each([
    ["a, a weapon list", "Savage Fury"],
    ["b, a poe2db weapon line", "Spinning Inferno"],
    ["d, a weapon grants it", "Purity of Fire"],
    ["e, an attack", "Punch"],
    ["f, a shield skill", "Arcane Parry"],
    ["g, Bow and Spear in the text", "Rhoa Mount"],
    ["g, Trap in the text", "Scrap Collector"],
    ["h, the Spell rule", "Arc"],
    ["h, the owner statement", "Cast on Critical"],
  ])("does not apply for the condition %s: %s", (_, name) => {
    expect(named(name).length).toBeGreaterThan(0);
    expect(named(name).some(({ id }) => ids.has(id))).toBe(false);
  });

  describe("needs each condition", () => {
    const cry = named("Infernal Cry")[0]!;
    /** Infernal Cry with one change. The other conditions stay true. */
    const idsWith = (change: { skill?: Partial<SkillObject>; data?: Partial<WeaponData>; others?: SkillObject[]; reviewed?: string[] } = {}): ReadonlySet<string> => {
      const skill = { ...cry, ...change.skill };
      const { others = [], reviewed = [cry.displayName] } = change;
      return noWeaponRequirementIds({ ...objects, skills: [skill, ...others] }, { ...weaponData, ...change.data }, reviewed);
    };
    const applies = (change: Parameters<typeof idsWith>[0] = {}) => idsWith(change).has(cry.id);
    const withTypes = (...types: (string[] | null)[]) =>
      cry.grantedSkills.map((part, index) => ({ ...part, activeSkillTypes: types[index] === undefined ? part.activeSkillTypes : types[index]! }));
    const withText = (description: string) => cry.grantedSkills.map((part, index) => (index === 1 ? { ...part, description } : part));
    const [main, explosion] = cry.grantedSkills.map(({ activeSkillTypes }) => activeSkillTypes!) as [string[], string[]];

    it("applies to Infernal Cry, also with its triggered attack", () => {
      expect(explosion).toEqual(expect.arrayContaining(["Attack", "Triggered"]));
      expect(applies()).toBe(true);
    });

    it("a: PoB has no text and no list", () => {
      expect(applies({ data: { requirements: new Map([[cry.id, "Any Shield"]]) } })).toBe(false);
      // "Other" has no mapping, so the answer stays unknown and only this condition removes the skill.
      expect(applies({ data: { lists: new Map([[cry.grantsSkills[1]!, ["Other"]]]) } })).toBe(false);
    });

    it("b: a person read the page. A new skill stays without the text", () => {
      expect(applies({ reviewed: [] })).toBe(false);
      expect(applies({ reviewed: ["Seismic Cry"] })).toBe(false);
    });

    it.each([false, true])("c: each record of a name passes the other conditions, or none gets the text (second record unique: %s)", (isUnique) => {
      const second = { ...cry, id: "second record", isUnique };
      expect([...idsWith({ others: [second] })].sort()).toEqual([cry.id, second.id].sort());
      const attack = { ...second, craftingTypes: [], grantedSkills: withTypes([...main, "Attack"]) };
      expect([...idsWith({ others: [attack] })]).toEqual([]);
      // A record with a different name does not count.
      expect([...idsWith({ others: [{ ...attack, displayName: "Other" }] })]).toEqual([cry.id]);
    });

    it("d: no weapon grants it", () => {
      expect(applies({ data: { grants: new Map([[cry.id, new Set(["Sceptre"])]]) } })).toBe(false);
    });

    it("e: the main part has types, and it is no attack that uses the damage of the weapon", () => {
      // Without a crafting type, the answer of an attack stays unknown.
      expect(applies({ skill: { craftingTypes: [], grantedSkills: withTypes(main) } })).toBe(true);
      expect(applies({ skill: { craftingTypes: [], grantedSkills: withTypes([...main, "Attack"]) } })).toBe(false);
      expect(applies({ skill: { craftingTypes: [], grantedSkills: withTypes([...main, "Attack", "NonWeaponAttack"]) } })).toBe(true);
      // The type of a later part does not count for the main part.
      expect(applies({ skill: { craftingTypes: [], grantedSkills: withTypes([...main, "Attack"], [...explosion, "NonWeaponAttack"]) } })).toBe(false);
      expect(applies({ skill: { grantedSkills: withTypes([]) } })).toBe(false);
      expect(applies({ skill: { grantedSkills: withTypes(null) } })).toBe(false);
      expect(applies({ skill: { grantedSkills: [] } })).toBe(false);
    });

    it.each(["ShieldSkill", "RequiresBothHands", "DualWieldOnly"])("f: no part has the type %s", (type) => {
      expect(applies({ skill: { grantedSkills: withTypes(main, [...explosion, type]) } })).toBe(false);
    });

    it.each(["wielding a Bow", "your [Trap|Traps] and", "Two Hand Maces only", "with Quarterstaves", "a [Buckler]", "Targes", "while Unarmed"])(
      "g: no text names a weapon: %s", (text) => {
        expect(applies({ skill: { grantedSkills: withText(text) } })).toBe(false);
      });

    it.each(["recharges [EnergyShield|Energy Shield]", "Shield yourself", "a [MartialWeapon|Martial Weapon]", "an elbow, an entrapped enemy"])(
      "g: other words do not count: %s", (text) => {
        expect(applies({ skill: { grantedSkills: withText(text) } })).toBe(true);
      });

    it("h: one weapon type has an unknown answer", () => {
      expect(applies({ skill: { craftingTypes: [], grantedSkills: withTypes(["Spell"], ["Spell"]) } })).toBe(false);
    });
  });

  it("has a reviewed list without repeated names, and without a name that has a weapon line", () => {
    expect(POE2DB_NO_WEAPON_NAMES).toHaveLength(337);
    expect(new Set(POE2DB_NO_WEAPON_NAMES).size).toBe(337);
    const withLine = new Set(POE2DB_REQUIREMENT_LINES.map(([name]) => name));
    expect(POE2DB_NO_WEAPON_NAMES.filter((name) => withLine.has(name))).toEqual([]);
  });
});
