"use client";

import { useState } from "react";
import Link from "next/link";
import { formatWeekDate } from "@/lib/formatWeekDate";
import { REASON_MAX } from "@/lib/scheduling/rules";
import styles from "./PrebowlForm.module.scss";

// authState: "signed-out" | "not-eligible" | "unavailable" | "eligible"
// The rest is only present when authState === "eligible":
//   team: { id, name }, members: [{ id, name }]
//   options: { prebowl, makeup } from buildWeekOptions()
//   defaults: { prebowl, makeup } preselected week numbers
export default function PrebowlForm({
  authState,
  team,
  members,
  seasonId,
  options,
  defaults,
  teamMakeupOnly,
  startTimeLabel,
}) {
  const [requestType, setRequestType] = useState("prebowl");
  const [weekByType, setWeekByType] = useState(defaults ?? {});
  const [checked, setChecked] = useState([]);
  const [targetDate, setTargetDate] = useState("");
  const [reason, setReason] = useState("");
  const [emergency, setEmergency] = useState(false);
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState("");

  if (authState === "signed-out") {
    return (
      <div className={styles.authError}>
        You must be logged in to complete this request.{" "}
        <Link href="/signin">(Member login, top of page)</Link>
      </div>
    );
  }

  if (authState === "not-eligible") {
    return (
      <div className={styles.authError}>
        You&apos;re signed in, but your login email isn&apos;t matched to a bowler on a team in
        this league. Substitutes and anyone not listed should contact the officers at{" "}
        <a href="mailto:officers@sflgbtbowl.com">officers@sflgbtbowl.com</a>.
      </div>
    );
  }

  if (authState === "unavailable") {
    return (
      <div className={styles.authError}>
        Online requests aren&apos;t available for this league — contact the officers.
      </div>
    );
  }

  if (status === "done") {
    return (
      <div className={styles.statusOk}>
        Request submitted for approval — a copy has been emailed.
      </div>
    );
  }

  const weekOptions = options[requestType];
  const week = weekOptions.find((o) => o.weekNumber === weekByType[requestType]);
  const wholeTeam = requestType === "makeup" && teamMakeupOnly;
  const selectedIds = wholeTeam ? members.map((m) => m.id) : checked;

  function changeType(type) {
    setRequestType(type);
    setTargetDate("");
    setEmergency(false);
    setError("");
  }

  function toggle(id) {
    setChecked((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (selectedIds.length === 0) {
      setError("Select at least one bowler");
      setStatus("error");
      return;
    }
    setStatus("saving");
    setError("");
    try {
      const res = await fetch("/api/scheduling-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          seasonId,
          weekNumber: week.weekNumber,
          requestType,
          targetDate,
          reason,
          bowlerIds: selectedIds,
          isEmergency: emergency,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Request failed");
      setStatus("done");
    } catch (err) {
      setError(err.message);
      setStatus("error");
    }
  }

  return (
    <form className={styles.form} onSubmit={handleSubmit}>
      <div className={styles.field}>
        <label htmlFor="teamSelect">Your team</label>
        <select id="teamSelect" value={team.id} disabled>
          <option value={team.id}>{team.name}</option>
        </select>
      </div>

      <div className={styles.field}>
        <label>Request type</label>
        <div className={styles.radioGroup}>
          <label className={styles.radioOption}>
            <input
              type="radio"
              name="reqType"
              value="prebowl"
              checked={requestType === "prebowl"}
              onChange={() => changeType("prebowl")}
            />
            Pre-Bowl
          </label>
          <label className={styles.radioOption}>
            <input
              type="radio"
              name="reqType"
              value="makeup"
              checked={requestType === "makeup"}
              onChange={() => changeType("makeup")}
            />
            Makeup
          </label>
        </div>
      </div>

      <fieldset className={styles.bowlerList}>
        <legend>Bowler(s)</legend>
        {members.map((m) => (
          <label key={m.id} className={styles.radioOption}>
            <input
              type="checkbox"
              checked={selectedIds.includes(m.id)}
              disabled={wholeTeam}
              onChange={() => toggle(m.id)}
            />
            {m.name}
          </label>
        ))}
        {wholeTeam && (
          <p className={styles.hint}>
            Makeups in this league are team only, so the whole team is selected.
          </p>
        )}
      </fieldset>

      {weekOptions.length === 0 ? (
        <p className={styles.hint}>
          No weeks are currently open for {requestType === "prebowl" ? "pre-bowls" : "makeups"}.
        </p>
      ) : (
        <>
          <div className={styles.field}>
            <label htmlFor="weekSelect">Which week</label>
            <select
              id="weekSelect"
              value={week?.weekNumber ?? ""}
              onChange={(e) => {
                setWeekByType((w) => ({ ...w, [requestType]: Number(e.target.value) }));
                setTargetDate("");
                setEmergency(false);
              }}
              required
            >
              {weekOptions.map((o) => (
                <option key={o.weekNumber} value={o.weekNumber}>
                  Week {o.weekNumber} — {formatWeekDate(o.date)}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.field}>
            <label htmlFor="completeDate">Date you&apos;ll complete it</label>
            <input
              type="date"
              id="completeDate"
              value={targetDate}
              min={week?.minDate}
              max={week?.maxDate}
              onChange={(e) => setTargetDate(e.target.value)}
              required
            />
            {week && (
              <p className={styles.hint}>
                Allowed: {formatWeekDate(week.minDate)}
                {week.maxDate !== week.minDate && ` through ${formatWeekDate(week.maxDate)}`}
              </p>
            )}
          </div>

          {week?.late && (
            <div className={styles.emergency}>
              <label className={styles.radioOption}>
                <input
                  type="checkbox"
                  checked={emergency}
                  onChange={(e) => setEmergency(e.target.checked)}
                  required
                />
                Emergency
              </label>
              <p className={styles.hint}>
                Requests are due before the {startTimeLabel} league start. A late request must be
                an emergency and needs a reason.
              </p>
            </div>
          )}

          <div className={styles.field}>
            <label htmlFor="reasonText">
              Reason for Pre-Bowl / Makeup{" "}
              <span className={styles.charCount}>
                {REASON_MAX - reason.length} characters left
              </span>
            </label>
            <textarea
              id="reasonText"
              maxLength={REASON_MAX}
              rows={2}
              placeholder={
                week?.late
                  ? "Required for an emergency request"
                  : "Brief reason (optional context for the officers)"
              }
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required={Boolean(week?.late)}
            />
          </div>

          {status === "error" && <div className={styles.statusError}>{error}</div>}

          <button
            className={`btn ${styles.submitBtn}`}
            type="submit"
            disabled={status === "saving"}
          >
            {status === "saving" ? "Submitting…" : "Submit for approval"}
          </button>
        </>
      )}
    </form>
  );
}
