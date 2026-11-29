// One-time cleanup (November 29, 2026).
// Gay Games:
//   - delete six substitute records made from the "Last Week's Top Scores"
//     lines under the substitute list
// LGBT Wednesday Community:
//   - delete the second Todd Barrett record (217; the Week 9 sheet listed
//     him twice). Record 131 is kept.
//   - delete five records made from web-link lines on the Week 11 sheet
//     (218-222)
//   - restore the team name "O'Malley & The Sallys"
//
// PREVIEW ONLY unless --apply is given. Deletion is permanent, and dev and
// production share this database. Everything runs in one transaction and
// stops without changes if any record is not exactly as expected.
//
// node --use-system-ca --env-file=.env.local scripts/cleanup-roster-20261129.mjs
// node --use-system-ca --env-file=.env.local scripts/cleanup-roster-20261129.mjs --apply

import { Pool } from "@neondatabase/serverless";

const SEASON_ID = 2;
const KEEP_ID = 131;
const REMOVE = [
  { id: 217, first: "Todd", last: "Barrett" },
  { id: 218, first: "View", last: "Standings on the Web" },
  { id: 219, first: "Visit", last: "" },
  { id: 220, first: "-", last: "This league's ID number is" },
  { id: 221, first: "Visit", last: "" },
  { id: 222, first: "-", last: "This league's ID number is" },
];
const TEAM = { number: 5, from: "O'Malley & The S", to: "O'Malley & The Sallys" };

// Matched by exact name among Gay Games substitutes; `count` is the most
// records that may carry that name.
const GG_LEAGUE = "Gay Games%";
const GG_JUNK = [
  { first: "Last", last: "Week's Top Scores", count: 1 },
  { first: "Team", last: "Scratch Game", count: 1 },
  { first: "Div", last: "(160-300)", count: 1 },
  { first: "Div", last: "(0-159)", count: 1 },
  { first: "Scratch", last: "Game", count: 2 },
];

const REFERENCES = [
  ["finance_rows", "bowler_id"],
  ["scheduling_requests", "bowler_id"],
  ["scheduling_requests", "submitted_by_bowler_id"],
  ["scheduling_requests", "captain_bowler_id"],
  ["officers", "bowler_id"],
  ["announcements", "posted_by_bowler_id"],
  ["team_departures", "bowler_id"],
];

async function references(client, id) {
  const found = [];
  for (const [table, column] of REFERENCES) {
    const used = await client.query(`SELECT COUNT(*)::int AS n FROM ${table} WHERE ${column} = $1`, [id]);
    if (used.rows[0].n > 0) found.push(`Record ${id} is used in ${table}.${column}`);
  }
  return found;
}

export async function cleanupRoster(client, { apply, log = console.log }) {
  const problems = [];

  const keep = await client.query(`SELECT first_name, last_name FROM bowlers WHERE id = $1`, [KEEP_ID]);
  if (keep.rows[0]?.first_name !== "Todd" || keep.rows[0]?.last_name !== "Barrett") {
    problems.push(`Record ${KEEP_ID} (the one to keep) is not Todd Barrett`);
  }

  const removable = [];
  for (const target of REMOVE) {
    const { rows } = await client.query(
      `SELECT first_name, last_name, email, phone, usbc_id FROM bowlers WHERE id = $1`,
      [target.id]
    );
    const bowler = rows[0];
    if (!bowler) {
      log(`  ${target.id}: already gone`);
      continue;
    }
    if (bowler.first_name !== target.first || bowler.last_name !== target.last) {
      problems.push(`Record ${target.id} is "${bowler.first_name} ${bowler.last_name}", not as expected`);
      continue;
    }
    if (bowler.email || bowler.phone || bowler.usbc_id) {
      problems.push(`Record ${target.id} has contact details`);
    }
    problems.push(...(await references(client, target.id)));
    const memberships = await client.query(
      `SELECT lm.season_id, lm.real_average, t.team_name
       FROM league_memberships lm LEFT JOIN teams t ON t.id = lm.team_id
       WHERE lm.bowler_id = $1`,
      [target.id]
    );
    if (memberships.rows.some((m) => m.season_id !== SEASON_ID)) {
      problems.push(`Record ${target.id} belongs to another season too`);
    }
    for (const m of memberships.rows) {
      log(
        `  delete ${target.id}: "${`${bowler.first_name} ${bowler.last_name}`.trim()}"` +
          ` (${m.team_name ?? "substitute"}, avg ${m.real_average})`
      );
    }
    if (memberships.rows.length === 0) log(`  delete ${target.id}: no season membership`);
    removable.push(target.id);
  }

  const league = await client.query(`SELECT id FROM leagues WHERE name ILIKE $1`, [GG_LEAGUE]);
  if (league.rows.length !== 1) {
    problems.push(`Expected one Gay Games league, found ${league.rows.length}`);
  }
  for (const target of league.rows.length === 1 ? GG_JUNK : []) {
    const name = `${target.first} ${target.last}`;
    const { rows } = await client.query(
      `SELECT DISTINCT b.id, b.email, b.phone, b.usbc_id
       FROM bowlers b
       JOIN league_memberships lm ON lm.bowler_id = b.id
       JOIN seasons s ON s.id = lm.season_id
       WHERE s.league_id = $1 AND b.first_name = $2 AND b.last_name = $3
       ORDER BY b.id`,
      [league.rows[0].id, target.first, target.last]
    );
    if (rows.length === 0) log(`  Gay Games "${name}": already gone`);
    if (rows.length > target.count) {
      problems.push(`Found ${rows.length} Gay Games records named "${name}", expected ${target.count}`);
    }
    for (const bowler of rows) {
      if (bowler.email || bowler.phone || bowler.usbc_id) {
        problems.push(`Record ${bowler.id} has contact details`);
      }
      problems.push(...(await references(client, bowler.id)));
      const memberships = await client.query(
        `SELECT lm.team_id, s.league_id FROM league_memberships lm
         JOIN seasons s ON s.id = lm.season_id WHERE lm.bowler_id = $1`,
        [bowler.id]
      );
      if (memberships.rows.some((m) => m.league_id !== league.rows[0].id || m.team_id !== null)) {
        problems.push(`Record ${bowler.id} is on a team or in another league`);
      }
      log(`  delete ${bowler.id}: "${name}" (Gay Games substitute)`);
      removable.push(bowler.id);
    }
  }

  const team = await client.query(
    `SELECT id, team_name FROM teams WHERE season_id = $1 AND team_number = $2`,
    [SEASON_ID, TEAM.number]
  );
  const current = team.rows[0]?.team_name;
  if (current === TEAM.from) log(`  rename team ${TEAM.number}: "${TEAM.from}" -> "${TEAM.to}"`);
  else if (current === TEAM.to) log(`  team ${TEAM.number}: already "${TEAM.to}"`);
  else problems.push(`Team ${TEAM.number} is named "${current}", not as expected`);

  if (problems.length > 0) {
    throw new Error(`Nothing was changed:\n- ${problems.join("\n- ")}`);
  }
  if (!apply) return { removed: 0, renamed: false };

  for (const id of removable) {
    await client.query(`DELETE FROM league_memberships WHERE bowler_id = $1`, [id]);
    await client.query(`DELETE FROM bowlers WHERE id = $1`, [id]);
  }
  if (current === TEAM.from) {
    await client.query(`UPDATE teams SET team_name = $1 WHERE id = $2`, [TEAM.to, team.rows[0].id]);
  }
  return { removed: removable.length, renamed: current === TEAM.from };
}

async function main() {
  const apply = process.argv.includes("--apply");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    console.log(apply ? "APPLYING:" : "PREVIEW (nothing will be changed):");
    const result = await cleanupRoster(client, { apply });
    await client.query(apply ? "COMMIT" : "ROLLBACK");
    console.log(
      apply
        ? `Done: ${result.removed} records deleted${result.renamed ? ", team renamed" : ""}.`
        : "Preview complete. Run again with --apply to make these changes."
    );
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err.message);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

if (process.argv[1]?.endsWith("cleanup-roster-20261129.mjs")) await main();
