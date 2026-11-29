// PATH: lib/scheduling/email.js
//
// Builds the request notification (recipients, subject, body). Pure, so
// it can be tested without sending anything.
//
// To:       officers, the submitter's captain(s), the opposing captain(s)
// CC:       the submitter and every selected bowler
// Reply-to: the submitter
//
// testRecipient (SCHEDULING_REQUEST_TEST_RECIPIENT, dev machines only):
// when set, the message goes to that address alone and the body lists
// who would have received it.

export const OFFICERS_ADDRESS = "officers@sflgbtbowl.com";

// person: { name, email }
export function buildRequestEmail({
  leagueName,
  teamName,
  weekNumber,
  weekDate,
  requestType,
  targetDate,
  reason,
  isEmergency,
  submitter,
  bowlers,
  captains,
  opponent, // { teamName, captains } | { note }
  limitWarnings = [],
  testRecipient = null,
}) {
  const label = requestType === "prebowl" ? "Pre-Bowl" : "Makeup";
  const seen = new Set();
  const missing = [];

  function collect(people, role) {
    const out = [];
    for (const p of people) {
      const email = (p.email ?? "").trim().toLowerCase();
      if (!email) {
        missing.push(`${p.name} (${role})`);
      } else if (!seen.has(email)) {
        seen.add(email);
        out.push(email);
      }
    }
    return out;
  }

  seen.add(OFFICERS_ADDRESS);
  let to = [OFFICERS_ADDRESS];
  to.push(...collect(captains, "team captain"));
  if (captains.length === 0) missing.push(`No captain is set for ${teamName}`);

  if (opponent.captains) {
    to.push(...collect(opponent.captains, "opposing captain"));
    if (opponent.captains.length === 0) missing.push(`No captain is set for ${opponent.teamName}`);
  }

  let cc = collect(
    [submitter, ...bowlers.filter((b) => b.id !== submitter.id)],
    "bowler",
  );

  const names = bowlers.map((b) => b.name).join(", ");
  const lines = [
    `This ${label} request has been submitted for approval.`,
    "",
    ...(isEmergency ? ["*** EMERGENCY: submitted after league start time ***", ""] : []),
    ...limitWarnings.flatMap((w) => [`WARNING: ${w}`, ""]),
    `League: ${leagueName}`,
    `Team: ${teamName}`,
    `Opponent: ${opponent.captains ? opponent.teamName : opponent.note}`,
    `Bowler(s): ${names}`,
    `Submitted by: ${submitter.name} (${submitter.email})`,
    `Week: ${weekNumber} (${weekDate})`,
    `Request type: ${label}`,
    `Completion date: ${targetDate}`,
    `Reason: ${reason || "(none given)"}`,
  ];
  if (missing.length) {
    lines.push("", "Not emailed (no address on file):", ...missing.map((m) => `- ${m}`));
  }

  let subject = `${isEmergency ? "EMERGENCY " : ""}${label} request — ${teamName} (${names})`;

  if (testRecipient) {
    lines.push("", "--- TEST MODE: only you received this ---", `To: ${to.join(", ")}`, `CC: ${cc.join(", ") || "(none)"}`);
    subject = `[TEST] ${subject}`;
    to = [testRecipient];
    cc = [];
  }

  return { to, cc, replyTo: submitter.email, subject, text: lines.join("\n") };
}
