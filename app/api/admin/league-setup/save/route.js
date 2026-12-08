import { put, del } from "@vercel/blob";
import { requireAdminApi } from "@/lib/requireAdminApi";
import { sql } from "@/lib/db";
import { readLogoFile, LogoError } from "@/lib/venues/logoFile";

const DAYS_OF_WEEK = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

// Create-or-update, distinguished by whether the body carries an id —
// same shape as the rest of this app's admin save routes (season-setup,
// tournaments). League Setup always allows editing an existing league
// (day/venue/bowl.com ID can change; the season-scoped data underneath
// it never does), unlike Season Setup's one-shot save.
//
// multipart/form-data, same shape as the venue routes: `input` holds the
// JSON fields, `logo` an optional image file. A new file wins over
// input.removeLogo; with neither, the existing logo_url is kept.
export async function POST(req) {
  const { forbidden } = await requireAdminApi();
  if (forbidden) return forbidden;

  const formData = await req.formData();
  let body;
  try {
    body = JSON.parse(formData.get("input") ?? "{}");
  } catch {
    return Response.json({ error: "Malformed request data" }, { status: 400 });
  }
  const logo = formData.get("logo");
  const id = body.id ? Number(body.id) : null;
  const name = (body.name ?? "").trim();
  const slug = (body.slug ?? "").trim().toLowerCase();
  const dayOfWeek = (body.dayOfWeek ?? "").trim();
  const venueId = body.venueId === "" || body.venueId == null ? null : Number(body.venueId);
  const bowlComLssId = body.bowlComLssId === "" || body.bowlComLssId == null
    ? null
    : Number(body.bowlComLssId);

  if (!name) {
    return Response.json({ error: "League name is required" }, { status: 400 });
  }
  if (!slug || !/^[a-z0-9-]+$/.test(slug)) {
    return Response.json(
      { error: "Slug must be lowercase letters, numbers, and hyphens only" },
      { status: 400 }
    );
  }
  if (dayOfWeek && !DAYS_OF_WEEK.includes(dayOfWeek)) {
    return Response.json({ error: "Invalid day of week" }, { status: 400 });
  }
  if (venueId !== null && !Number.isInteger(venueId)) {
    return Response.json({ error: "Invalid venue" }, { status: 400 });
  }
  if (bowlComLssId !== null && !Number.isInteger(bowlComLssId)) {
    return Response.json(
      { error: "Bowl.com League Standing Sheet # must be a whole number" },
      { status: 400 }
    );
  }

  let logoFile = null;
  try {
    logoFile = logo && typeof logo !== "string" ? await readLogoFile(logo) : null;
  } catch (err) {
    if (err instanceof LogoError) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    console.error("league logo read failed:", err);
    return Response.json({ error: "Save failed" }, { status: 500 });
  }
  const removeLogo = Boolean(body.removeLogo);

  // Uploaded before the row write so its URL can go in the same
  // statement; deleted again if that write fails or finds no league.
  let uploadedUrl = null;
  try {
    if (logoFile) {
      const blob = await put(`leagues/${slug}-${logoFile.name}`, logoFile.buffer, {
        access: "public",
        addRandomSuffix: true,
        contentType: logoFile.type,
      });
      uploadedUrl = blob.url;
    }
  } catch (err) {
    console.error("league logo upload failed:", err);
    return Response.json({ error: "Save failed" }, { status: 500 });
  }

  try {
    if (id) {
      // Old URL read in the same statement as the update, so the blob
      // deleted below is exactly the one this save replaced.
      const rows = await sql`
        WITH old AS (SELECT id, logo_url FROM leagues WHERE id = ${id})
        UPDATE leagues
        SET name = ${name},
            slug = ${slug},
            day_of_week = ${dayOfWeek || null},
            venue_id = ${venueId},
            bowl_com_lss_id = ${bowlComLssId},
            logo_url = CASE
              WHEN ${uploadedUrl}::text IS NOT NULL THEN ${uploadedUrl}::text
              WHEN ${removeLogo} THEN NULL
              ELSE leagues.logo_url
            END
        FROM old
        WHERE leagues.id = old.id
        RETURNING leagues.id, leagues.logo_url, old.logo_url AS old_logo_url
      `;
      if (rows.length === 0) {
        if (uploadedUrl) await del(uploadedUrl).catch(() => {});
        return Response.json({ error: "League not found" }, { status: 404 });
      }
      const { old_logo_url: oldLogoUrl, logo_url: newLogoUrl } = rows[0];
      if (oldLogoUrl && oldLogoUrl !== newLogoUrl) {
        await del(oldLogoUrl).catch((err) => {
          console.error("Failed to delete old league logo blob:", err);
        });
      }
      return Response.json({ ok: true, id: rows[0].id });
    }

    const rows = await sql`
      INSERT INTO leagues (name, slug, day_of_week, venue_id, bowl_com_lss_id, logo_url)
      VALUES (${name}, ${slug}, ${dayOfWeek || null}, ${venueId}, ${bowlComLssId}, ${uploadedUrl})
      RETURNING id
    `;
    return Response.json({ ok: true, id: rows[0].id });
  } catch (err) {
    if (uploadedUrl) await del(uploadedUrl).catch(() => {});
    if (err.code === "23503") {
      return Response.json({ error: "That venue no longer exists" }, { status: 400 });
    }
    if (err.code === "23505") {
      return Response.json(
        { error: `Slug "${slug}" is already in use by another league` },
        { status: 400 }
      );
    }
    console.error("league-setup save failed:", err);
    return Response.json({ error: "Save failed" }, { status: 500 });
  }
}
