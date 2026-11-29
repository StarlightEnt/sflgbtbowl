// PATH: lib/pdf/duplicateNames.js
//
// A standing sheet can list one name twice (LWC Week 9 listed a bowler
// twice on the same team), which used to create a second bowler record.
// The admin decides before matching runs:
//   { [key]: "two" }        two different people: both lines are kept
//   { [key]: <index> }      same person: keep only that listing
// Pure functions, used by the weekly parse route.

const nameKey = (b) =>
  (b.full_name ?? `${b.first_name ?? ""} ${b.last_name ?? ""}`).replace(/\s+/g, "").toLowerCase();

// Returns { teams, subs, duplicates }. duplicates lists the names still
// waiting for a decision; their lines are left in place until then.
export function resolveDuplicateNames({ teams, subs, decisions = {} }) {
  const listings = new Map();
  const note = (bowler, teamNumber) => {
    if (bowler.first_name === "VACANT") return;
    const key = nameKey(bowler);
    if (!listings.has(key)) listings.set(key, []);
    listings.get(key).push({ bowler, teamNumber });
  };
  for (const team of teams) for (const b of team.bowlers) note(b, team.team_number);
  for (const b of subs) note(b, null);

  const dropped = new Set();
  const duplicates = [];
  for (const [key, entries] of listings) {
    if (entries.length < 2) continue;
    const decision = Object.hasOwn(decisions, key) ? decisions[key] : undefined;
    if (decision === "two") continue;
    if (Number.isInteger(decision) && decision >= 0 && decision < entries.length) {
      entries.forEach((entry, i) => i !== decision && dropped.add(entry.bowler));
      continue;
    }
    duplicates.push({
      key,
      name: `${entries[0].bowler.first_name} ${entries[0].bowler.last_name}`.trim(),
      entries: entries.map((e) => ({
        teamNumber: e.teamNumber,
        realAverage: e.bowler.real_average,
        isCaptain: e.bowler.is_captain,
      })),
    });
  }

  return {
    teams: teams.map((t) => ({ ...t, bowlers: t.bowlers.filter((b) => !dropped.has(b)) })),
    subs: subs.filter((b) => !dropped.has(b)),
    duplicates,
  };
}
