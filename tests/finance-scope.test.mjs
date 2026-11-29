import { test } from "node:test";
import assert from "node:assert/strict";
import { financeScope } from "../lib/finance/financeScope.js";

const member = (teamId, isCaptain = false) => ({ teamId, isCaptain });
const view = (over) =>
  financeScope({
    isAdmin: false,
    isOfficer: false,
    isOwnCard: false,
    viewerMembership: member(1),
    targetMembership: member(1),
    seasonId: 7,
    ...over,
  });

test("own card, officers and admins see every season", () => {
  for (const key of ["isOwnCard", "isOfficer", "isAdmin"]) {
    assert.equal(view({ [key]: true, targetMembership: member(2) }), "all", key);
  }
});

test("a captain sees a teammate, for the viewed season only", () => {
  assert.equal(view({ viewerMembership: member(1, true) }), 7);
});

test("a captain sees nothing for another team, even its captain", () => {
  const viewerMembership = member(1, true);
  assert.equal(view({ viewerMembership, targetMembership: member(2) }), null);
  assert.equal(view({ viewerMembership, targetMembership: member(2, true) }), null);
});

test("a regular teammate sees nothing, even looking at the captain", () => {
  assert.equal(view({}), null);
  assert.equal(view({ targetMembership: member(1, true) }), null);
});

test("no team, no membership or no season means nothing", () => {
  const viewerMembership = member(1, true);
  assert.equal(view({ viewerMembership: member(null, true), targetMembership: member(null) }), null);
  assert.equal(view({ viewerMembership, targetMembership: null }), null);
  assert.equal(view({ viewerMembership: null }), null);
  assert.equal(view({ viewerMembership, seasonId: null }), null);
});
