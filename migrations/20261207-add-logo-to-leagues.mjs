// Migration: League logos
// Run date: 2026-12-08 (written 2026-12-07)
// Status: ALREADY RUN — do not run again without checking first
//
// Adds a nullable logo_url to leagues, set from League Setup (the image
// itself lives in Vercel Blob under leagues/). Shown on /leagues and on
// each league's dashboard header.
//
// ADDITIVE ONLY: one nullable column, so the code already in production
// (shared DB) keeps working. Run BEFORE testing or deploying the code:
// the League Setup save route writes this column.
//
// To run:
// node --use-system-ca --env-file=.env.local migrations/20261207-add-logo-to-leagues.mjs

import { neon } from '@neondatabase/serverless';
const sql = neon(process.env.DATABASE_URL);

await sql`ALTER TABLE leagues ADD COLUMN IF NOT EXISTS logo_url TEXT`;

const columns = await sql`
  SELECT column_name, data_type, is_nullable
  FROM information_schema.columns
  WHERE table_name = 'leagues' AND column_name = 'logo_url'
`;
console.table(columns);
console.log('Migration complete');
