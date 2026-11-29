"use client";

import { useState } from "react";
import styles from "./MemberRoster.module.scss";

// Admin-only controls on the bowler card's current-season row. The API
// route enforces the admin rule; this only draws the buttons.
export default function DepartureControls({ row, bowlerId, leagueSlug, onChange }) {
  const [lastBowled, setLastBowled] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send(payload, confirmText) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/admin/roster/departure", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leagueSlug, ...payload }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Save failed");
      setLastBowled("");
      onChange();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (!row.onTeam && row.departures.length === 0) return null;

  return (
    <div className={styles.departureBox}>
      {row.onTeam && (
        <>
          <label htmlFor="lastBowled">Left the team? Last week bowled:</label>
          <input
            id="lastBowled"
            type="date"
            value={lastBowled}
            onChange={(e) => setLastBowled(e.target.value)}
          />
          <div className={styles.departureActions}>
            <button
              type="button"
              className={styles.btnDeparture}
              disabled={busy || !lastBowled}
              onClick={() =>
                send(
                  { action: "mark", bowlerId, lastBowled },
                  `Mark as left ${row.team}? They become a substitute and the team shows VACANT.`
                )
              }
            >
              Mark as left team
            </button>
          </div>
        </>
      )}
      {row.departures.map((d, i) => (
        <div key={d.id} className={styles.departureActions}>
          {d.vacancyOpen && (
            <button
              type="button"
              className={styles.btnDeparture}
              disabled={busy}
              onClick={() => send({ action: "fill", departureId: d.id })}
            >
              Spot filled on {d.team}
            </button>
          )}
          {!row.onTeam && i === 0 && (
            <button
              type="button"
              className={styles.btnDeparture}
              disabled={busy}
              onClick={() => send({ action: "undo", departureId: d.id })}
            >
              Undo: back on {d.team}
            </button>
          )}
        </div>
      ))}
      {error && <div className={styles.statusError}>✕ {error}</div>}
    </div>
  );
}
