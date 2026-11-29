// PATH: lib/roster/departures.js
//
// The writes behind "Mark as left team", "Spot filled" and "Undo". The
// API route owns the admin check. Each function takes a client with a
// pg-style query(text, params) that is already inside a transaction.

export class DepartureError extends Error {}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function assertDate(value, today) {
  const real =
    typeof value === "string" &&
    DATE_RE.test(value) &&
    !Number.isNaN(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
  if (!real) throw new DepartureError("Enter the last week bowled");
  if (value > today) throw new DepartureError("The last week bowled can't be in the future");
}

// The bowler becomes a substitute and loses any captain flag.
export async function markDeparted(client, { seasonId, bowlerId, lastBowled, email, today }) {
  assertDate(lastBowled, today);
  const { rows } = await client.query(
    `SELECT team_id, is_captain FROM league_memberships
     WHERE bowler_id = $1 AND season_id = $2 FOR UPDATE`,
    [bowlerId, seasonId]
  );
  const membership = rows[0];
  if (!membership?.team_id) {
    throw new DepartureError("This bowler isn't on a team this season");
  }
  await client.query(
    `INSERT INTO team_departures
       (season_id, bowler_id, team_id, last_bowled, was_captain, recorded_by_email)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (season_id, bowler_id, team_id) DO UPDATE SET
       last_bowled = EXCLUDED.last_bowled, was_captain = EXCLUDED.was_captain,
       vacancy_open = true, recorded_by_email = EXCLUDED.recorded_by_email, recorded_at = now()`,
    [seasonId, bowlerId, membership.team_id, lastBowled, membership.is_captain, email]
  );
  await client.query(
    `UPDATE league_memberships SET team_id = NULL, is_substitute = true, is_captain = false
     WHERE bowler_id = $1 AND season_id = $2`,
    [bowlerId, seasonId]
  );
}

async function findDeparture(client, { seasonId, departureId }) {
  const { rows } = await client.query(
    `SELECT id, bowler_id, team_id, was_captain FROM team_departures
     WHERE id = $1 AND season_id = $2 FOR UPDATE`,
    [departureId, seasonId]
  );
  if (!rows[0]) throw new DepartureError("That departure record no longer exists");
  return rows[0];
}

// Removes the VACANT spot; the history stays.
export async function fillSpot(client, { seasonId, departureId }) {
  const departure = await findDeparture(client, { seasonId, departureId });
  await client.query(`UPDATE team_departures SET vacancy_open = false WHERE id = $1`, [departure.id]);
}

// Puts a bowler who is still a substitute back on the former team.
export async function undoDeparture(client, { seasonId, departureId }) {
  const departure = await findDeparture(client, { seasonId, departureId });
  const { rowCount } = await client.query(
    `UPDATE league_memberships SET team_id = $1, is_substitute = false, is_captain = $2
     WHERE bowler_id = $3 AND season_id = $4 AND team_id IS NULL`,
    [departure.team_id, departure.was_captain, departure.bowler_id, seasonId]
  );
  if (rowCount === 0) {
    throw new DepartureError("This bowler is on a team now, so the departure can't be undone");
  }
  await client.query(`DELETE FROM team_departures WHERE id = $1`, [departure.id]);
}
