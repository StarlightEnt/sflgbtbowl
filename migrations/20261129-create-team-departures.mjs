// Migration: Team departures (bowlers who leave a team mid-season)
// Run date: (not yet run)
// Status: NOT YET RUN
//
// A departed bowler becomes a substitute (league_memberships.team_id is
// cleared); this table keeps the team they bowled for, their last week
// and whether that team's spot is still open (shown as VACANT).
//
// ADDITIVE ONLY: one new table, so the code already in production
// (shared DB) keeps working. Run BEFORE testing or deploying the code:
// the roster page reads this table.
//
// To run:
// node --use-system-ca --env-file=.env.local migrations/20261129-create-team-departures.mjs

import { neon } from '@neondatabase/serverless';
const sql = neon(process.env.DATABASE_URL);

await sql`
  CREATE TABLE IF NOT EXISTS team_departures (
    id SERIAL PRIMARY KEY,
    season_id INTEGER NOT NULL REFERENCES seasons(id),
    bowler_id INTEGER NOT NULL REFERENCES bowlers(id),
    team_id INTEGER NOT NULL REFERENCES teams(id),
    last_bowled DATE NOT NULL,
    was_captain BOOLEAN NOT NULL DEFAULT false,
    vacancy_open BOOLEAN NOT NULL DEFAULT true,
    recorded_by_email TEXT NOT NULL,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (season_id, bowler_id, team_id)
  )
`;

const columns = await sql`
  SELECT column_name, data_type, is_nullable
  FROM information_schema.columns
  WHERE table_name = 'team_departures'
  ORDER BY ordinal_position
`;
console.table(columns);
console.log('Migration complete');
