import { Pool } from "@neondatabase/serverless";
import { requireAdminApi } from "@/lib/requireAdminApi";
import { getCurrentSeason } from "@/lib/currentSeason";
import { pacificNow } from "@/lib/scheduling/rules";
import { DepartureError, markDeparted, fillSpot, undoDeparture } from "@/lib/roster/departures";

// Admins only; this route, not the bowler card, is the real boundary.
//   { action: "mark", leagueSlug, bowlerId, lastBowled: "YYYY-MM-DD" }
//   { action: "fill" | "undo", leagueSlug, departureId }
// The season is resolved here from leagueSlug, never taken from the client.
export async function POST(req) {
  const { email, forbidden } = await requireAdminApi();
  if (forbidden) return forbidden;

  const body = (await req.json().catch(() => null)) ?? {};
  const { action, leagueSlug } = body;
  if (!["mark", "fill", "undo"].includes(action) || typeof leagueSlug !== "string" || !leagueSlug) {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }
  if (!Number.isInteger(action === "mark" ? body.bowlerId : body.departureId)) {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }

  const season = await getCurrentSeason(leagueSlug);
  if (!season) {
    return Response.json({ error: "No current season for that league" }, { status: 400 });
  }

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (action === "mark") {
      await markDeparted(client, {
        seasonId: season.id,
        bowlerId: body.bowlerId,
        lastBowled: body.lastBowled,
        email,
        today: pacificNow().date,
      });
    } else {
      const change = action === "fill" ? fillSpot : undoDeparture;
      await change(client, { seasonId: season.id, departureId: body.departureId });
    }
    await client.query("COMMIT");
    return Response.json({ ok: true });
  } catch (err) {
    await client.query("ROLLBACK");
    if (err instanceof DepartureError) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    console.error("roster departure failed:", err);
    return Response.json({ error: "Save failed — nothing was changed" }, { status: 500 });
  } finally {
    client.release();
    await pool.end();
  }
}
