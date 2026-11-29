// PATH: lib/scheduling/rules.js
//
// The pre-bowl/makeup rules for each league, as pure functions (no DB,
// no framework) so the dashboard, the API route and the tests all use
// the same code. Dates are "YYYY-MM-DD" strings, compared as calendar
// days in Pacific time.
//
// "Bowling session" = a row in the season's schedule, so holidays and
// other no-bowl weeks are skipped automatically.
//
// Sources: LGBT Wednesday Community By-Laws Rule 14, as corrected by the
// officers (two bowling sessions, not two calendar weeks; to be codified
// in the mid-year revision), and Gay Games By-Laws Rule 10 (two sessions
// per the officers).

export const TIME_ZONE = "America/Los_Angeles";
export const REASON_MAX = 128;
const MAKEUP_SESSIONS = 2;

export const LEAGUE_RULES = {
  "lgbt-wednesday-community": {
    startTime: "19:25",
    startTimeLabel: "7:25pm",
    // Position rounds and roll-offs can be neither pre-bowled nor made up.
    prebowlPositionRounds: false,
    // Week 29, the sweeper.
    excludedFinalWeeks: 1,
    // A makeup must be bowled at least this many days before the next
    // position round.
    positionRoundBufferDays: 1,
    teamMakeupOnly: false,
    // More than `limit` pre-bowl weeks in one half warns the officers.
    prebowlHalfLimit: { limit: 7, halves: [[1, 14], [15, 28]] },
  },
  "gay-games": {
    startTime: "18:30",
    startTimeLabel: "6:30pm",
    prebowlPositionRounds: true,
    // Week 24 (roll-off) and week 25.
    excludedFinalWeeks: 2,
    positionRoundBufferDays: 7,
    teamMakeupOnly: true,
    prebowlHalfLimit: null,
  },
};

export function getLeagueRules(slug) {
  return Object.hasOwn(LEAGUE_RULES, slug) ? LEAGUE_RULES[slug] : null;
}

export function addDays(isoDate, days) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Current Pacific calendar date and 24-hour time.
export function pacificNow(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

// weeks: [{ weekNumber, date, isPositionRound, isRollOff }]
function classify(weeks, rules) {
  const sorted = [...weeks].sort((a, b) => a.weekNumber - b.weekNumber);
  return sorted.map((w, i) => {
    const isFinal = i >= sorted.length - rules.excludedFinalWeeks;
    const isSpecial = Boolean(w.isPositionRound || w.isRollOff);
    return { ...w, isFinal, isSpecial };
  });
}

// Last date a missed week can be made up, or null when it can't be.
function makeupDeadline(list, index, rules) {
  const missed = list[index];
  if (missed.isSpecial || missed.isFinal) return null;

  const nextSpecial = list.slice(index + 1).find((w) => w.isSpecial);
  const cap = nextSpecial ? addDays(nextSpecial.date, -rules.positionRoundBufferDays) : null;

  let deadline = null;
  for (const w of list.slice(index + 1, index + 1 + MAKEUP_SESSIONS)) {
    if (w.isSpecial || w.isFinal || (cap && w.date > cap)) break;
    deadline = w.date;
  }
  return deadline;
}

// The weeks that can be requested right now, with the allowed completion
// dates for each.
export function buildWeekOptions(weeks, rules, now = new Date()) {
  const { date: today, time } = pacificNow(now);
  const list = classify(weeks, rules);
  const prebowl = [];
  const makeup = [];

  list.forEach((w, i) => {
    const prebowlAllowed = !w.isFinal && (!w.isSpecial || rules.prebowlPositionRounds);
    // Pre-bowl: completed from today up to the day before the session.
    if (prebowlAllowed && w.date > today) {
      prebowl.push({
        weekNumber: w.weekNumber,
        date: w.date,
        minDate: today,
        maxDate: addDays(w.date, -1),
        late: false,
      });
    }

    const deadline = makeupDeadline(list, i, rules);
    if (deadline && deadline >= today) {
      makeup.push({
        weekNumber: w.weekNumber,
        date: w.date,
        minDate: w.date,
        maxDate: deadline,
        late: today > w.date || (today === w.date && time >= rules.startTime),
      });
    }
  });

  return { prebowl, makeup };
}

// The option to preselect: the next session on or after today if it is
// available, otherwise the first available one.
export function defaultWeekNumber(options, now = new Date()) {
  const { date: today } = pacificNow(now);
  return (options.find((o) => o.date >= today) ?? options[0])?.weekNumber ?? null;
}

// Number of distinct pre-bowl weeks in the half containing weekNumber,
// counting this request, when that exceeds the league's limit.
export function prebowlOverLimit(rules, weekNumber, previousWeekNumbers) {
  const cfg = rules.prebowlHalfLimit;
  if (!cfg) return null;
  const half = cfg.halves.find(([a, b]) => weekNumber >= a && weekNumber <= b);
  if (!half) return null;
  const inHalf = new Set(
    [...previousWeekNumbers, weekNumber].filter((n) => n >= half[0] && n <= half[1]),
  );
  return inHalf.size > cfg.limit ? { count: inHalf.size, limit: cfg.limit, half } : null;
}
