// PATH: lib/schedulingRequests.js
//
// Validates a pre-bowl/makeup request against the league's rules, saves
// one row per selected bowler, and emails the notification. The route
// owns sign-in; everything about who may request what is re-derived here
// from the DB, never trusted from the request body.

import { Resend } from "resend";
import { sql } from "./db.js";
import { REASON_MAX, buildWeekOptions, getLeagueRules, prebowlOverLimit } from "./scheduling/rules.js";
import { buildRequestEmail, OFFICERS_ADDRESS } from "./scheduling/email.js";
import { getOpponent, getScheduleWeeks, getSubmitterTeam, getTeamMembers } from "./scheduling/context.js";

export class ValidationError extends Error {}
export class ForbiddenError extends Error {}

export async function submitSchedulingRequest({
  email,
  seasonId,
  weekNumber,
  requestType,
  targetDate,
  reason,
  bowlerIds,
  isEmergency,
}) {
  // Only a league's current (newest) season accepts requests.
  const [league] = await sql`
    SELECT l.slug, l.name
    FROM seasons s
    JOIN leagues l ON l.id = s.league_id
    WHERE s.id = ${seasonId}
      AND s.id = (SELECT MAX(id) FROM seasons WHERE league_id = s.league_id)
  `;
  const rules = league ? getLeagueRules(league.slug) : null;
  if (!rules) throw new ValidationError("Requests aren't available for this league");

  const mine = await getSubmitterTeam(email, seasonId);
  if (!mine) {
    throw new ForbiddenError("Only bowlers on a team in this league can submit requests");
  }

  if (requestType !== "prebowl" && requestType !== "makeup") {
    throw new ValidationError("Request type must be 'prebowl' or 'makeup'");
  }

  const weeks = await getScheduleWeeks(seasonId);
  const option = buildWeekOptions(weeks, rules)[requestType].find((o) => o.weekNumber === weekNumber);
  if (!option) throw new ValidationError("That week isn't open for this type of request");

  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(targetDate ?? "") ||
    targetDate < option.minDate ||
    targetDate > option.maxDate
  ) {
    throw new ValidationError(`Completion date must be from ${option.minDate} through ${option.maxDate}`);
  }

  const trimmedReason = String(reason ?? "").trim();
  if (trimmedReason.length > REASON_MAX) {
    throw new ValidationError(`Reason must be ${REASON_MAX} characters or fewer`);
  }
  if (option.late && (isEmergency !== true || !trimmedReason)) {
    throw new ValidationError(
      "League start time has passed: check Emergency and give a reason",
    );
  }
  const emergency = option.late;

  const members = await getTeamMembers(mine.teamId, seasonId);
  let selected;
  if (requestType === "makeup" && rules.teamMakeupOnly) {
    selected = members;
  } else {
    const wanted = new Set(Array.isArray(bowlerIds) ? bowlerIds : []);
    selected = members.filter((m) => wanted.has(m.id));
    if (wanted.size === 0 || selected.length !== wanted.size) {
      throw new ValidationError("Select at least one bowler from your team");
    }
  }

  const limitWarnings = [];
  if (requestType === "prebowl" && rules.prebowlHalfLimit) {
    for (const b of selected) {
      const previous = await sql`
        SELECT DISTINCT week_number FROM scheduling_requests
        WHERE season_id = ${seasonId} AND bowler_id = ${b.id} AND request_type = 'prebowl'
      `;
      const over = prebowlOverLimit(rules, weekNumber, previous.map((r) => r.week_number));
      if (over) {
        limitWarnings.push(
          `${b.name} has now requested ${over.count} pre-bowl weeks in weeks ` +
            `${over.half[0]}-${over.half[1]} (limit ${over.limit}).`,
        );
      }
    }
  }

  const week = weeks.find((w) => w.weekNumber === weekNumber);
  const message = buildRequestEmail({
    leagueName: league.name,
    teamName: mine.teamName,
    weekNumber,
    weekDate: week.date,
    requestType,
    targetDate,
    reason: trimmedReason,
    isEmergency: emergency,
    submitter: { ...members.find((m) => m.id === mine.bowlerId), email },
    bowlers: selected,
    captains: members.filter((m) => m.isCaptain),
    opponent: await getOpponent(week, mine.teamId, seasonId),
    limitWarnings,
    testRecipient: process.env.SCHEDULING_REQUEST_TEST_RECIPIENT?.trim() || null,
  });

  // One statement, so either every bowler's row is saved or none is.
  const inserted = await sql`
    INSERT INTO scheduling_requests
      (season_id, team_id, bowler_id, submitted_by_bowler_id, week_number,
       request_type, target_date, reason, is_emergency)
    SELECT ${seasonId}, ${mine.teamId}, ids.id, ${mine.bowlerId}, ${weekNumber},
           ${requestType}, ${targetDate}, ${trimmedReason || null}, ${emergency}
    FROM unnest(${selected.map((b) => b.id)}::int[]) AS ids(id)
    RETURNING id
  `;

  // Resend reports a rejected message in `error` rather than throwing. If
  // nobody was notified, the rows are removed so a retry starts clean.
  try {
    const resend = new Resend(process.env.AUTH_RESEND_KEY);
    const { error } = await resend.emails.send({
      from: OFFICERS_ADDRESS,
      to: message.to,
      ...(message.cc.length ? { cc: message.cc } : {}),
      replyTo: message.replyTo,
      subject: message.subject,
      text: message.text,
    });
    if (error) throw new Error(`Resend rejected the message: ${error.message}`);
  } catch (err) {
    await sql`DELETE FROM scheduling_requests WHERE id = ANY(${inserted.map((r) => r.id)})`;
    throw err;
  }
}
