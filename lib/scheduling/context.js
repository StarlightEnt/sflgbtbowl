// PATH: lib/scheduling/context.js
//
// DB reads shared by the League Dashboard (to draw the form) and the API
// route (to validate a submission), so both agree on who is eligible.

import { sql } from "../db.js";
import { bowlerDisplayName } from "../displayName.js";

function toPerson(row) {
  return { id: row.id, name: bowlerDisplayName(row), email: row.email };
}

// The signed-in bowler's team this season, or null. Substitutes and
// anyone without a team are not eligible.
export async function getSubmitterTeam(email, seasonId) {
  if (!email) return null;
  const rows = await sql`
    SELECT b.id AS bowler_id, t.id AS team_id, t.team_name
    FROM bowlers b
    JOIN league_memberships lm ON lm.bowler_id = b.id AND lm.season_id = ${seasonId}
    JOIN teams t ON t.id = lm.team_id
    WHERE lower(b.email) = lower(${email})
      AND lm.is_substitute = false
      AND t.is_bye = false
  `;
  const row = rows[0];
  return row ? { bowlerId: row.bowler_id, teamId: row.team_id, teamName: row.team_name } : null;
}

export async function getTeamMembers(teamId, seasonId) {
  const rows = await sql`
    SELECT b.id, b.first_name AS "firstName", b.last_name AS "lastName", b.nickname,
           b.nickname_use_in_display AS "nicknameUseInDisplay", b.email,
           lm.is_captain AS "isCaptain"
    FROM league_memberships lm
    JOIN bowlers b ON b.id = lm.bowler_id
    WHERE lm.season_id = ${seasonId}
      AND lm.team_id = ${teamId}
      AND lm.is_substitute = false
    ORDER BY b.first_name, b.last_name
  `;
  return rows.map((r) => ({ ...toPerson(r), isCaptain: r.isCaptain }));
}

export async function getScheduleWeeks(seasonId) {
  const rows = await sql`
    SELECT week_number, to_char(week_date, 'YYYY-MM-DD') AS date,
           is_position_round, is_roll_off, lane_positions
    FROM schedule
    WHERE season_id = ${seasonId}
    ORDER BY week_number
  `;
  return rows.map((r) => ({
    weekNumber: r.week_number,
    date: r.date,
    isPositionRound: r.is_position_round,
    isRollOff: r.is_roll_off,
    lanePositions: r.lane_positions,
  }));
}

// The team opposite teamId in that week: { teamName, captains }, or
// { note } when there is nobody to email.
export async function getOpponent(week, teamId, seasonId) {
  const pos = week.lanePositions?.find((p) => p.team_a_id === teamId || p.team_b_id === teamId);
  const opponentId = pos ? (pos.team_a_id === teamId ? pos.team_b_id : pos.team_a_id) : null;
  if (!opponentId) return { note: "Not yet set on the schedule" };

  const [team] = await sql`
    SELECT team_name, is_bye FROM teams WHERE id = ${opponentId} AND season_id = ${seasonId}
  `;
  if (!team) return { note: "Not yet set on the schedule" };
  if (team.is_bye) return { note: "BYE" };

  const members = await getTeamMembers(opponentId, seasonId);
  return { teamName: team.team_name, captains: members.filter((m) => m.isCaptain) };
}
