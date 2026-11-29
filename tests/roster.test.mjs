import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveDuplicateNames } from "../lib/pdf/duplicateNames.js";
import { keepFullTeamName } from "../lib/pdf/keepFullTeamName.js";

const bowler = (name, avg) => {
  const [first_name, ...rest] = name.split(" ");
  return { first_name, last_name: rest.join(" "), full_name: name, real_average: avg, is_captain: false };
};
const sheet = () => ({
  teams: [
    { team_number: 13, bowlers: [bowler("Erric White", 172), bowler("Todd Barrett", 145), bowler("Todd Barrett", 147)] },
    { team_number: 12, bowlers: [{ first_name: "VACANT", last_name: "" }, { first_name: "VACANT", last_name: "" }] },
  ],
  subs: [bowler("Paul Chung", 173)],
});

test("a repeated name is reported until decided; VACANT is never a duplicate", () => {
  const result = resolveDuplicateNames(sheet());
  assert.equal(result.duplicates.length, 1);
  assert.equal(result.duplicates[0].name, "Todd Barrett");
  assert.deepEqual(result.duplicates[0].entries.map((e) => e.realAverage), [145, 147]);
  assert.equal(result.teams[0].bowlers.length, 3);
});

test("same person keeps only the chosen listing", () => {
  const result = resolveDuplicateNames({ ...sheet(), decisions: { toddbarrett: 1 } });
  assert.deepEqual(result.duplicates, []);
  assert.deepEqual(result.teams[0].bowlers.map((b) => b.real_average), [172, 147]);
});

test("two different people keeps both; a bad answer stays undecided", () => {
  const two = resolveDuplicateNames({ ...sheet(), decisions: { toddbarrett: "two" } });
  assert.deepEqual(two.duplicates, []);
  assert.equal(two.teams[0].bowlers.length, 3);
  assert.equal(resolveDuplicateNames({ ...sheet(), decisions: { toddbarrett: 9 } }).duplicates.length, 1);
});

test("a name on a team and in the substitutes is also caught", () => {
  const s = sheet();
  s.subs.push(bowler("Erric White", 172));
  const result = resolveDuplicateNames({ ...s, decisions: { toddbarrett: 0, erricwhite: 0 } });
  assert.deepEqual(result.subs.map((b) => b.full_name), ["Paul Chung"]);
});

test("a cut-off team name keeps the stored full name; other renames apply", () => {
  assert.equal(keepFullTeamName("O'Malley & The Sallys", "O'Malley & The S"), "O'Malley & The Sallys");
  assert.equal(keepFullTeamName("O'Malley & The S", "O'Malley & The Sallys"), "O'Malley & The Sallys");
  assert.equal(keepFullTeamName("Striking Young Lads", "2 Men & a Lady"), "2 Men & a Lady");
  assert.equal(keepFullTeamName(null, "Dawg Pound"), "Dawg Pound");
});
