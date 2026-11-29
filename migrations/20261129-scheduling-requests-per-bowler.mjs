// Migration: Pre-bowl/makeup requests per bowler
// Run date: (not yet run)
// Status: NOT YET RUN
//
// Any team bowler can now submit a request for one or more teammates, so
// each row records the bowler it is for, who submitted it, and whether it
// was a late (emergency) request. captain_bowler_id becomes optional; old
// rows keep it.
//
// ADDITIVE / LOOSENING ONLY: three new columns and one dropped NOT NULL,
// so the code already in production (shared DB) keeps working.
//
// To run:
// node --use-system-ca --env-file=.env.local migrations/20261129-scheduling-requests-per-bowler.mjs

import { neon } from '@neondatabase/serverless';
const sql = neon(process.env.DATABASE_URL);

await sql`
  ALTER TABLE scheduling_requests
    ADD COLUMN IF NOT EXISTS bowler_id INTEGER REFERENCES bowlers(id),
    ADD COLUMN IF NOT EXISTS submitted_by_bowler_id INTEGER REFERENCES bowlers(id),
    ADD COLUMN IF NOT EXISTS is_emergency BOOLEAN NOT NULL DEFAULT false
`;

await sql`ALTER TABLE scheduling_requests ALTER COLUMN captain_bowler_id DROP NOT NULL`;

const columns = await sql`
  SELECT column_name, data_type, is_nullable
  FROM information_schema.columns
  WHERE table_name = 'scheduling_requests'
  ORDER BY ordinal_position
`;
console.log('scheduling_requests columns:', columns);
console.log('Migration complete');
