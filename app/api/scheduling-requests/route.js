import { auth } from "@/lib/auth";
import { submitSchedulingRequest, ForbiddenError, ValidationError } from "@/lib/schedulingRequests";

// This route (with lib/schedulingRequests.js), not the dashboard form, is
// the real security boundary — the submitter's team, eligibility, dates
// and recipients are all re-derived from the DB.
export async function POST(req) {
  const session = await auth();
  const email = session?.user?.email ?? null;
  if (!email) {
    return Response.json({ error: "You must be signed in" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const { seasonId, weekNumber, requestType, targetDate, reason, bowlerIds, isEmergency } =
    body ?? {};
  if (!Number.isInteger(seasonId) || !Number.isInteger(weekNumber) || !requestType || !targetDate) {
    return Response.json({ error: "Missing required fields" }, { status: 400 });
  }

  try {
    await submitSchedulingRequest({
      email,
      seasonId,
      weekNumber,
      requestType,
      targetDate,
      reason,
      bowlerIds,
      isEmergency,
    });
    return Response.json({ ok: true });
  } catch (err) {
    if (err instanceof ValidationError) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    if (err instanceof ForbiddenError) {
      return Response.json({ error: err.message }, { status: 403 });
    }
    console.error("scheduling request failed:", err);
    return Response.json({ error: "Request failed — please try again" }, { status: 500 });
  }
}
