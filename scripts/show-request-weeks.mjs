// Read-only: prints which weeks each league accepts requests for today,
// using the same rules as the site. Writes nothing and sends nothing.
//
// node --use-system-ca --env-file=.env.local scripts/show-request-weeks.mjs

import { sql } from "../lib/db.js";
import { buildWeekOptions, LEAGUE_RULES, pacificNow } from "../lib/scheduling/rules.js";
import { getScheduleWeeks } from "../lib/scheduling/context.js";

console.log("Today (Pacific):", pacificNow().date);
for (const [slug, rules] of Object.entries(LEAGUE_RULES)) {
  const [season] = await sql`
    SELECT s.id FROM seasons s JOIN leagues l ON l.id = s.league_id
    WHERE l.slug = ${slug} ORDER BY s.id DESC LIMIT 1
  `;
  console.log(`\n=== ${slug}`);
  if (!season) {
    console.log("No season set up");
    continue;
  }
  const weeks = await getScheduleWeeks(season.id);
  const options = buildWeekOptions(weeks, rules);
  console.table(
    weeks.map((w) => {
      const pre = options.prebowl.find((o) => o.weekNumber === w.weekNumber);
      const make = options.makeup.find((o) => o.weekNumber === w.weekNumber);
      return {
        week: w.weekNumber,
        date: w.date,
        type: w.isRollOff ? "roll-off" : w.isPositionRound ? "position" : "",
        prebowlBy: pre?.maxDate ?? "-",
        makeupBy: make?.maxDate ?? "-",
        late: make?.late ? "yes" : "",
      };
    }),
  );
}
