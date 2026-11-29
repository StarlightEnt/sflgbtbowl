import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LEAGUE_RULES,
  buildWeekOptions,
  defaultWeekNumber,
  prebowlOverLimit,
} from "../lib/scheduling/rules.js";
import { buildRequestEmail, OFFICERS_ADDRESS } from "../lib/scheduling/email.js";

function season(dates, positions = [], rollOffs = []) {
  return dates.map((date, i) => ({
    weekNumber: i + 1,
    date,
    isPositionRound: positions.includes(i + 1),
    isRollOff: rollOffs.includes(i + 1),
  }));
}
const year = (md) => (md >= "09" ? `2026-${md}` : `2027-${md}`);

// 2026-27 schedules as printed in each league's documents.
const LWC = season(
  ("09-09 09-16 09-23 09-30 10-07 10-14 10-21 10-28 11-04 11-11 11-18 12-02 12-09 12-16 " +
    "01-06 01-13 01-20 01-27 02-03 02-10 02-17 02-24 03-03 03-10 03-17 03-24 03-31 04-07 04-14")
    .split(" ").map(year),
  [14, 28],
);
const GG = season(
  ("09-13 09-20 09-27 10-04 10-11 10-25 11-01 11-08 11-15 11-22 11-29 12-06 12-13 12-20 " +
    "01-17 01-24 01-31 02-07 02-14 02-21 02-28 03-07 03-14 03-21 03-28")
    .split(" ").map(year),
  [5, 12, 17, 23],
  [24],
);
const lwc = LEAGUE_RULES["lgbt-wednesday-community"];
const gg = LEAGUE_RULES["gay-games"];
const early = new Date("2026-09-01T12:00:00Z");
const deadline = (weeks, rules, date) =>
  buildWeekOptions(weeks, rules, early).makeup.find((o) => o.date === date)?.maxDate ?? null;

test("LWC schedule has 29 weeks, GG 25", () => {
  assert.equal(LWC.length, 29);
  assert.equal(GG.length, 25);
});

test("LWC makeup: two sessions, skipping holidays, before the position round", () => {
  const cases = {
    "2026-11-04": "2026-11-18",
    "2026-11-11": "2026-12-02",
    "2026-11-18": "2026-12-09",
    "2026-12-02": "2026-12-09",
    "2026-12-09": null,
    "2026-12-16": null, // position round
    "2027-03-24": "2027-03-31",
    "2027-03-31": null,
    "2027-04-14": null, // sweeper
  };
  for (const [missed, expected] of Object.entries(cases)) {
    assert.equal(deadline(LWC, lwc, missed), expected, missed);
  }
});

test("GG makeup: two sessions, at least a week before a position round", () => {
  const cases = {
    "2026-10-04": null,
    "2026-11-15": "2026-11-29",
    "2026-11-22": "2026-11-29",
    "2026-11-29": null,
    "2026-12-20": "2027-01-24",
    "2027-03-07": null,
    "2027-03-21": null,
    "2027-03-28": null,
  };
  for (const [missed, expected] of Object.entries(cases)) {
    assert.equal(deadline(GG, gg, missed), expected, missed);
  }
});

test("excluded weeks for pre-bowl", () => {
  const nums = (w, r) => buildWeekOptions(w, r, early).prebowl.map((o) => o.weekNumber);
  for (const n of [14, 28, 29]) assert.ok(!nums(LWC, lwc).includes(n));
  for (const n of [5, 12, 17, 23]) assert.ok(nums(GG, gg).includes(n));
  for (const n of [24, 25]) assert.ok(!nums(GG, gg).includes(n));
});

test("pre-bowl is only for upcoming weeks, completed before the session", () => {
  const o = buildWeekOptions(LWC, lwc, new Date("2026-12-02T20:00:00Z")).prebowl[0];
  assert.deepEqual(o, { weekNumber: 13, date: "2026-12-09", minDate: "2026-12-02", maxDate: "2026-12-08", late: false });
});

test("late flag flips at 7:25pm Pacific", () => {
  const late = (iso) =>
    buildWeekOptions(LWC, lwc, new Date(iso)).makeup.find((o) => o.date === "2026-12-02").late;
  assert.equal(late("2026-12-03T03:24:00Z"), false); // 7:24pm Dec 2
  assert.equal(late("2026-12-03T03:25:00Z"), true);
});

test("a makeup stays open through its deadline day only", () => {
  const open = (iso) =>
    buildWeekOptions(LWC, lwc, new Date(iso)).makeup.some((o) => o.date === "2026-11-18");
  assert.equal(open("2026-12-09T20:00:00Z"), true);
  assert.equal(open("2026-12-10T20:00:00Z"), false);
});

test("default week is the next session", () => {
  const now = new Date("2026-11-29T20:00:00Z");
  const o = buildWeekOptions(LWC, lwc, now);
  assert.equal(defaultWeekNumber(o.makeup, now), 12);
  assert.equal(defaultWeekNumber(o.prebowl, now), 12);
});

test("pre-bowl limit warns on the 8th week of a half", () => {
  assert.equal(prebowlOverLimit(lwc, 7, [1, 2, 3, 4, 5, 6]), null);
  assert.equal(prebowlOverLimit(lwc, 8, [1, 2, 3, 4, 5, 6, 7]).count, 8);
  assert.equal(prebowlOverLimit(lwc, 15, [1, 2, 3, 4, 5, 6, 7]), null);
  assert.equal(prebowlOverLimit(lwc, 7, [1, 2, 3, 4, 5, 6, 7]), null); // repeat week
  assert.equal(prebowlOverLimit(gg, 8, [1, 2, 3, 4, 5, 6, 7]), null);
});

const sam = { id: 1, name: "Sam", email: "sam@x.test" };
const don = { id: 2, name: "Don", email: null };
const cap = { id: 3, name: "Cap", email: "cap@x.test" };
const opp = { id: 4, name: "Opp", email: "opp@x.test" };
const base = {
  leagueName: "L", teamName: "T", weekNumber: 12, weekDate: "2026-12-02",
  requestType: "prebowl", targetDate: "2026-11-30", reason: "", isEmergency: false,
  submitter: sam, bowlers: [sam, don], captains: [cap],
  opponent: { teamName: "O", captains: [opp] },
};

test("recipients, reply-to and missing addresses", () => {
  const m = buildRequestEmail(base);
  assert.deepEqual(m.to, [OFFICERS_ADDRESS, "cap@x.test", "opp@x.test"]);
  assert.deepEqual(m.cc, ["sam@x.test"]);
  assert.equal(m.replyTo, "sam@x.test");
  assert.match(m.text, /Don \(bowler\)/);
});

test("a captain who submits is not duplicated; BYE has no opposing captain", () => {
  const m = buildRequestEmail({ ...base, submitter: cap, bowlers: [sam], opponent: { note: "BYE" } });
  assert.deepEqual(m.to, [OFFICERS_ADDRESS, "cap@x.test"]);
  assert.deepEqual(m.cc, ["sam@x.test"]);
  assert.match(m.text, /Opponent: BYE/);
});

test("test mode sends only to the test address", () => {
  const m = buildRequestEmail({ ...base, testRecipient: "me@x.test" });
  assert.deepEqual(m.to, ["me@x.test"]);
  assert.deepEqual(m.cc, []);
  assert.match(m.subject, /^\[TEST\]/);
  assert.match(m.text, /To: officers@sflgbtbowl.com, cap@x.test, opp@x.test/);
});
