// Each setting of Path of Building (PoB) that has a value when no person changes it (PoB commit in engine-files.ts, src/Modules/ConfigOptions.lua).
// The adapter gives each fixed value to PoB. If PoB uses a setting that is not in these lists, the adapter gives an error.

export type SettingValue = string | number | boolean;

/** The adapter calculates these settings from the setup. */
export const INPUT_SETTINGS = ["enemyIsBoss", "enemyLevel", "resistancePenalty"] as const;

/** PoB calculates these settings from the enemy type and the enemy level. */
export const DERIVED_SETTINGS: readonly string[] = [
  "enemyArmour",
  "enemyEvasion",
  "enemyPhysicalDamage",
  "enemyLightningDamage",
  "enemyColdDamage",
  "enemyFireDamage",
  "enemyChaosDamage",
  "enemyLightningResist",
  "enemyColdResist",
  "enemyFireResist",
  "enemyChaosResist",
];

/** The value is the value that PoB uses when no person changes it. */
export const FIXED_SETTINGS: Readonly<Record<string, SettingValue>> = {
  // The enemy.
  enemyDistance: 20,
  enemySizePreset: "Medium",
  enemySpeed: 700,
  enemyCritChance: 5,
  enemyCritDamage: 30,
  enemyDamageRollRange: 70,
  presetBossSkills: "None",
  // How PoB counts a chance.
  ChanceToIgnoreEnemyPhysicalDamageReductionMode: "AVERAGE",
  repeatMode: "AVERAGE",
  resourceGainMode: "AVERAGE",
  // Conditions and stages of other skills and items.
  ChillStacks: 1,
  ConcPathBypassCD: true,
  FlickerStrikeBypassCD: true,
  GamblesprintMovementSpeed: 20,
  ScorchStacks: 1,
  SecondsSinceInevitableCrit: 10,
  ShockStacks: 1,
  VigilantStrikeBypassCD: true,
  companionInPresence: true,
  conditionChampionIntimidate: true,
  demonFormStacks: 10,
  elementalConfluxElement: 1,
  enemyCriticalWeaknessStacks: 10,
  inDemonForm: true,
  monsterPower: 20,
  multiplierCurrentEnergyShield: 100,
  multiplierCurrentLifePercentage: 100,
  multiplierCurrentManaPercentage: 100,
  multiplierDarkWhisper: 10,
  multiplierDifferentAmmoFired: 1,
  multiplierDifferentGrenadeFired: 1,
  multiplierLeviathanScale: 10,
  multiplierSacrificialFlame: 3,
  multiplierStunnedRecently: 1,
  multiplierWarcryUsedRecently: 1,
  multiplierWitheredStackCountSelf: 10,
  purpleFlameStacks: 10,
  raiseSpectreEnableBuffs: true,
  raiseSpectreEnableCurses: true,
  sigilOfPowerStages: 1,
  summonCompanionEnableBuffs: true,
  summonCompanionEnableCurses: true,
  summonElementalRelicEnableAngerAura: true,
  summonElementalRelicEnableHatredAura: true,
  summonElementalRelicEnableWrathAura: true,
  targetBrandedEnemy: true,
  touchedDebuffsCount: 10,
};
