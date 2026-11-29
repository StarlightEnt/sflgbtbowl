// PATH: lib/finance/financeScope.js
//
// Who may see the money details on a bowler's card, and how much:
//   "all"      every season: the bowler themself, officers and admins
//   <seasonId> that season only: a captain looking at a teammate
//   null       nothing
// Checked by the bowler API, which is the privacy boundary.
//
// viewerMembership/targetMembership: { teamId, isCaptain } | null, both
// for the season being viewed (seasonId).

export function financeScope({ isAdmin, isOfficer, isOwnCard, viewerMembership, targetMembership, seasonId }) {
  if (isOwnCard || isAdmin || isOfficer) return "all";
  const captainOfTeammate =
    seasonId != null &&
    viewerMembership?.isCaptain === true &&
    viewerMembership.teamId != null &&
    viewerMembership.teamId === targetMembership?.teamId;
  return captainOfTeammate ? seasonId : null;
}
