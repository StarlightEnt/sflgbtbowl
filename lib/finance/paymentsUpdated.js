// PATH: lib/finance/paymentsUpdated.js
//
// The date the treasurer's payment data last changed, as "Nov 19", for
// public pages. Only the date leaves here, never any amounts. Null when
// the season has no finance data.

import { sql } from "../db.js";

export async function getPaymentsUpdatedDate(seasonId) {
  const rows = await sql`
    SELECT to_char(as_of, 'FMMon FMDD') AS updated
    FROM finance_meta WHERE season_id = ${seasonId}
  `;
  return rows[0]?.updated ?? null;
}
