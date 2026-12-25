// The history of the ranking version (phase 4.1C). Each record holds the version, the snapshot commits and a fingerprint
// of the ranking results for a fixed set of intents (version-history.test.ts). A changed comment does not change it.
// When a rule or a pinned commit changes the results:
// 1. For a rule change, increase RANKING_SCHEMA_VERSION (rank.ts).
// 2. Add a new record at the end. Do not change an old record.
// Limit: a person can overwrite the last fingerprint without a new version. The test cannot see that, so a review must.

export interface RankingVersionRecord {
  version: string;
  /** Source ID to the pinned commit. */
  commits: Readonly<Record<string, string>>;
  /** SHA-256 of the results. */
  fingerprint: string;
}

/** The oldest record is first. No record exists for version 2g.1, because its results are from other data. */
export const RANKING_VERSION_HISTORY: readonly RankingVersionRecord[] = [
  {
    version: "4.1c.1",
    commits: {
      "ggg-skilltree": "73854d1d3484e99dac5a4f82f3b6e0ab9ee45c18",
      "pob-data-poe2": "879a078b4b592e8429820197e26218cac3194600",
      "repoe-poe2": "70f3cab9de23ffec9f1f514741074f02380405ab",
    },
    fingerprint: "f7ec28b864010dcbb067b307d505f3c6632d75fa61654a78db09fd2e1d07a4b6",
  },
  {
    // A modifier matches by the stats of a skill, not by the tags in its name (D-090). The fixed intents have one more entry, "effects".
    version: "4.1c.2",
    commits: {
      "ggg-skilltree": "73854d1d3484e99dac5a4f82f3b6e0ab9ee45c18",
      "pob-data-poe2": "879a078b4b592e8429820197e26218cac3194600",
      "repoe-poe2": "70f3cab9de23ffec9f1f514741074f02380405ab",
    },
    fingerprint: "dd3cfd4cf1fe3b1aa9bc510e5b27f37016cfedfbfaa56c5351febe15dd0de9e7",
  },
  {
    // Skill names are in normal English alphabetical order, not in the order of the character codes (D-087). No score changed.
    version: "4.1c.3",
    commits: {
      "ggg-skilltree": "73854d1d3484e99dac5a4f82f3b6e0ab9ee45c18",
      "pob-data-poe2": "879a078b4b592e8429820197e26218cac3194600",
      "repoe-poe2": "70f3cab9de23ffec9f1f514741074f02380405ab",
    },
    fingerprint: "3339bd40843e08ffea14a2436df0a3dbb7aaa85e0f99c44a398518724359d4d8",
  },
  {
    // A preference for one of the six ailments matches the skills that can cause it and the skills that use it, not each skill text with the word (D-099, D-100).
    version: "4.1c.4",
    commits: {
      "ggg-skilltree": "73854d1d3484e99dac5a4f82f3b6e0ab9ee45c18",
      "pob-data-poe2": "879a078b4b592e8429820197e26218cac3194600",
      "repoe-poe2": "70f3cab9de23ffec9f1f514741074f02380405ab",
    },
    fingerprint: "28d4dcddb71abb96ce308985d470663b639737035810d837bc1e3bf3617f3bab",
  },
  {
    // The data of patch 1.0.1, with no new rule version. Concussive Trap has the tag Projectile, and PoB has the text "Buckler, Targe" for Parry and Shield Throw.
    // When PoB and poe2db both state a need, both together give the weapon answer (D-122). A PoB text that names an off-hand item type itself decides that type
    // when only some of its base items grant the skill (Parry with a Targe). The need of Shield Throw shows both texts. The fixed intents keep their rows.
    version: "4.1c.4",
    commits: {
      "ggg-skilltree": "1a72b08b75823aae3110523a81f164a99511e7e7",
      "pob-data-poe2": "5e942cdbbdeda580e3569b14e1715343387374c2",
      "repoe-poe2": "a81cb43314612d1f577f0ad08f413cc8a6f92f64",
    },
    fingerprint: "7b549693d3baa772bebb21bbd912cdcb5dec9b6a34faa42de2dde625b3a33920",
  },
  {
    // The build tags: 15 new names with their own evidence kind "build" (D-126). There is one new fixed intent with these names.
    // The results of the other fixed intents did not change: without the new intent, the fingerprint is the one of the record before.
    version: "4.1c.5",
    commits: {
      "ggg-skilltree": "1a72b08b75823aae3110523a81f164a99511e7e7",
      "pob-data-poe2": "5e942cdbbdeda580e3569b14e1715343387374c2",
      "repoe-poe2": "a81cb43314612d1f577f0ad08f413cc8a6f92f64",
    },
    fingerprint: "17f76bdad3ee1029f694987d75407524bef207878a2f5b31c73254b74db4a918",
  },
];

const commitText = (commits: RankingVersionRecord["commits"]): string => Object.entries(commits).map(([id, commit]) => `${id}@${commit}`).sort().join("|");

/** The problems of the history. An empty list means that the last record describes the current results. */
export function rankingHistoryProblems(history: readonly RankingVersionRecord[], current: RankingVersionRecord): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const record of history) {
    const key = `${record.version} ${commitText(record.commits)}`;
    if (seen.has(key)) problems.push(`Two records have the version ${record.version} and the same commits. Increase RANKING_SCHEMA_VERSION for a rule change.`);
    seen.add(key);
  }
  const last = history.at(-1);
  if (last === undefined) return ["The history has no record."];
  if (last.version !== current.version) problems.push(`The last record has the version ${last.version}. The code has ${current.version}.`);
  if (commitText(last.commits) !== commitText(current.commits)) problems.push("The last record has other snapshot commits than the current data.");
  if (last.fingerprint !== current.fingerprint) problems.push(`The ranking results changed. The last record has the fingerprint ${last.fingerprint}. The current fingerprint is ${current.fingerprint}.`);
  return problems;
}
