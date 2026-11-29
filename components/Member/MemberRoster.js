"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { bowlerDisplayName } from "@/lib/displayName";
import BylawsCard from "./BylawsCard";
import FinanceSummary from "./FinanceSummary";
import DepartureControls from "./DepartureControls";
import styles from "./MemberRoster.module.scss";

function formatAvg(n) {
  return n > 0 ? String(Math.round(n)) : null;
}

// "2026-11-04" -> "11/4"
function shortDate(iso) {
  const [, month, day] = iso.split("-").map(Number);
  return `${month}/${day}`;
}

function teamLabel(row) {
  const [latest] = row.departures;
  if (row.onTeam || !latest) return row.team;
  return `Substitute (formerly ${latest.team}, through ${shortDate(latest.lastBowled)})`;
}

function BowlerModal({ bowlerId, leagueSlug, onClose }) {
  const router = useRouter();
  const [version, setVersion] = useState(0);
  const [data, setData] = useState(null);
  const [status, setStatus] = useState("loading");
  const [loadError, setLoadError] = useState("");
  const [form, setForm] = useState(null);
  const [saveStatus, setSaveStatus] = useState("idle");
  const [saveError, setSaveError] = useState("");
  // Captain status is saved separately from the identity form below —
  // it's per league/season (see the route), not per bowler, and
  // admin-only — so it gets its own status/error state rather than
  // sharing handleSave's.
  const [captainDraft, setCaptainDraft] = useState(null);
  const [captainSaveStatus, setCaptainSaveStatus] = useState("idle");
  const [captainSaveError, setCaptainSaveError] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/member/bowler/${bowlerId}?leagueSlug=${encodeURIComponent(leagueSlug)}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Failed to load");
        if (cancelled) return;
        setData(json);
        setForm({
          firstName: json.firstName ?? "",
          lastName: json.lastName ?? "",
          nickname: json.nickname ?? "",
          nicknameUseInDisplay: json.nicknameUseInDisplay ?? false,
          email: json.email ?? "",
          phone: json.phone ?? "",
          usbcId: json.usbcId ?? "",
        });
        const currentRow = json.leagues.find((l) => l.isCurrentSeason);
        setCaptainDraft(currentRow ? currentRow.captain : null);
        setStatus("ready");
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err.message);
        setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [bowlerId, leagueSlug, version]);

  // After a departure change: reload this card and the roster behind it.
  function handleRosterChange() {
    setVersion((v) => v + 1);
    router.refresh();
  }

  async function handleSave() {
    setSaveStatus("saving");
    setSaveError("");
    try {
      const res = await fetch(`/api/member/bowler/${bowlerId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Save failed");
      setSaveStatus("done");
    } catch (err) {
      setSaveError(err.message);
      setSaveStatus("error");
    }
  }

  async function handleCaptainToggle(checked) {
    setCaptainDraft(checked);
    setCaptainSaveStatus("saving");
    setCaptainSaveError("");
    try {
      const res = await fetch(`/api/member/bowler/${bowlerId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leagueSlug, isCaptain: checked }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Save failed");
      setCaptainSaveStatus("done");
    } catch (err) {
      setCaptainDraft(!checked); // revert the optimistic flip
      setCaptainSaveError(err.message);
      setCaptainSaveStatus("error");
    }
  }

  return (
    <div
      className={styles.modalOverlay}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={styles.modalCard}>
        <button type="button" className={styles.modalClose} onClick={onClose}>
          ×
        </button>

        {status === "loading" && <p>Loading…</p>}
        {status === "error" && <p className={styles.statusError}>✕ {loadError}</p>}

        {status === "ready" && data && (
          <>
            <h3>{bowlerDisplayName(data)}</h3>

            {data.editable ? (
              <>
                <div className={styles.modalField}>
                  <label>First name</label>
                  <input
                    value={form.firstName}
                    onChange={(e) => setForm((f) => ({ ...f, firstName: e.target.value }))}
                  />
                </div>
                <div className={styles.modalField}>
                  <label>Last name</label>
                  <input
                    value={form.lastName}
                    onChange={(e) => setForm((f) => ({ ...f, lastName: e.target.value }))}
                  />
                </div>
                <div className={styles.modalField}>
                  <label>Nickname</label>
                  <input
                    value={form.nickname}
                    placeholder="Not yet provided — add yours"
                    onChange={(e) => setForm((f) => ({ ...f, nickname: e.target.value }))}
                  />
                  <label className={styles.capCheckbox}>
                    <input
                      type="checkbox"
                      checked={form.nicknameUseInDisplay}
                      disabled={!form.nickname}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, nicknameUseInDisplay: e.target.checked }))
                      }
                    />{" "}
                    Use in Display Name
                  </label>
                  {form.nicknameUseInDisplay && form.nickname && (
                    <div className={styles.helpNote}>
                      Will show as &quot;{form.nickname} {form.lastName}&quot; on the roster and
                      your bowler card.
                    </div>
                  )}
                </div>
                <div className={styles.modalField}>
                  <label>Email</label>
                  <input
                    type="email"
                    value={form.email}
                    placeholder="Not yet provided — add yours"
                    onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                  />
                </div>
                <div className={styles.modalField}>
                  <label>Phone number</label>
                  <input
                    type="tel"
                    value={form.phone}
                    placeholder="Not yet provided — add yours"
                    onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                  />
                </div>
                <div className={styles.modalField}>
                  <label>USBC ID number</label>
                  <input
                    value={form.usbcId}
                    placeholder="Not yet provided — add yours"
                    onChange={(e) => setForm((f) => ({ ...f, usbcId: e.target.value }))}
                  />
                </div>

                {saveStatus === "error" && <div className={styles.statusError}>✕ {saveError}</div>}
                {saveStatus === "done" && <div className={styles.statusOk}>✓ Saved.</div>}
                <button
                  type="button"
                  className={styles.btnSaveModal}
                  disabled={saveStatus === "saving"}
                  onClick={handleSave}
                >
                  {saveStatus === "saving" ? "Saving…" : "Save changes"}
                </button>
              </>
            ) : (
              <>
                <div className={styles.modalField}>
                  <label>First name</label>
                  <div className={styles.value}>{data.firstName}</div>
                </div>
                <div className={styles.modalField}>
                  <label>Last name</label>
                  <div className={styles.value}>{data.lastName}</div>
                </div>
                {data.nickname && (
                  <div className={styles.modalField}>
                    <label>Nickname</label>
                    <div className={styles.value}>{data.nickname}</div>
                  </div>
                )}
                {data.canViewContact && (
                  <>
                    <div className={styles.modalField}>
                      <label>Email</label>
                      <div className={styles.value}>{data.email || "—"}</div>
                    </div>
                    <div className={styles.modalField}>
                      <label>Phone number</label>
                      <div className={styles.value}>{data.phone || "—"}</div>
                    </div>
                    <div className={styles.modalField}>
                      <label>USBC ID number</label>
                      <div className={styles.value}>{data.usbcId || "—"}</div>
                    </div>
                  </>
                )}
              </>
            )}

            <div className={styles.leaguesLabel}>Leagues</div>
            {data.leagues.map((l, i) => {
              // A substitute can't be made captain; a leftover flag can still be cleared.
              const canEditThisRow =
                data.canEditCaptain && l.isCurrentSeason && (l.onTeam || l.captain);
              return (
                <div key={i} className={styles.leagueBlock}>
                  <div className={styles.lname}>{l.league}</div>
                  <div className={styles.lteam}>{teamLabel(l)}</div>
                  {(l.onTeam ? l.departures : l.departures.slice(1)).map((d) => (
                    <div key={`${d.team}-${d.lastBowled}`} className={styles.lavg}>
                      Formerly {d.team}, through {shortDate(d.lastBowled)}
                    </div>
                  ))}
                  <div className={styles.lavg}>Real average: {l.avg ?? "Not yet established"}</div>
                  {l.finance && <FinanceSummary finance={l.finance} />}
                  <label className={styles.capCheckbox}>
                    <input
                      type="checkbox"
                      checked={canEditThisRow ? Boolean(captainDraft) : l.captain}
                      disabled={!canEditThisRow || captainSaveStatus === "saving"}
                      readOnly={!canEditThisRow}
                      onChange={
                        canEditThisRow ? (e) => handleCaptainToggle(e.target.checked) : undefined
                      }
                    />{" "}
                    Team Captain
                  </label>
                  {canEditThisRow && captainSaveStatus === "error" && (
                    <div className={styles.statusError}>✕ {captainSaveError}</div>
                  )}
                  {data.canManageDeparture && l.isCurrentSeason && (
                    <DepartureControls
                      row={l}
                      bowlerId={bowlerId}
                      leagueSlug={leagueSlug}
                      onChange={handleRosterChange}
                    />
                  )}
                </div>
              );
            })}

            <div className={styles.modalNote}>
              Identity fields (name, email, phone, USBC ID) are shared everywhere. Team Captain is
              set per league/team and controls who is copied on that team&apos;s pre-bowl/makeup
              requests. Only admins can change the captain flag.
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function MemberRoster({ teams, subs, currentBylaws, leagueSlug, leagueName }) {
  const [openBowlerId, setOpenBowlerId] = useState(null);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [sendStatus, setSendStatus] = useState("idle");
  const [sendError, setSendError] = useState("");

  async function handleSend(e) {
    e.preventDefault();
    setSendStatus("sending");
    setSendError("");
    try {
      const res = await fetch("/api/member/message-officers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject, message }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Send failed");
      setSendStatus("done");
      setSubject("");
      setMessage("");
    } catch (err) {
      setSendError(err.message);
      setSendStatus("error");
    }
  }

  return (
    <>
      <div className={styles.pageHead}>
        <h1 className="display">Member Area{leagueName ? ` — ${leagueName}` : ""}</h1>
        <p>Team rosters, bowler info, and a direct line to the officers.</p>
      </div>

      <section className={styles.section}>
        <h2>Team roster</h2>
        <p className={styles.sectionSub}>
          Click any bowler to see their info — including every league they bowl in, not just
          this one.
        </p>
        <p className={styles.legendNote}>
          <span className={styles.capStar}>★</span>Team Captain
        </p>
        <div className={styles.rosterGrid}>
          {teams.map((team) => (
            <div key={team.id} className={styles.teamRosterCard}>
              <div className={styles.teamRosterName}>{team.teamName}</div>
              {team.members.map((m) => (
                <div
                  key={m.bowlerId}
                  className={styles.bowlerRow}
                  onClick={() => setOpenBowlerId(m.bowlerId)}
                >
                  <span className={styles.bname}>
                    {bowlerDisplayName(m)}
                    {m.isCaptain && (
                      <span className={styles.capStar} title="Team Captain">
                        {" "}
                        ★
                      </span>
                    )}
                  </span>
                  <span className={styles.bavg}>{formatAvg(m.realAverage) ?? "—"}</span>
                </div>
              ))}
              {team.vacancies.map((id) => (
                <div key={`vacant-${id}`} className={styles.vacantRow}>
                  <span>VACANT</span>
                  <span>—</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </section>

      <section className={styles.section}>
        <h2>Substitutes</h2>
        <p className={styles.sectionSub}>
          Not assigned to a specific team — available to fill in as needed. Most show no average
          yet since they haven&apos;t subbed in this season.
        </p>
        <div className={styles.subsCard}>
          <div className={styles.teamRosterName}>Temporary Substitutes ({subs.length})</div>
          <div className={styles.subsGridInner}>
            {subs.map((m) => (
              <div
                key={m.bowlerId}
                className={styles.bowlerRow}
                onClick={() => setOpenBowlerId(m.bowlerId)}
              >
                <span className={styles.bname}>
                  {bowlerDisplayName(m)}
                  {m.isCaptain && (
                    <span className={styles.capStar} title="Team Captain">
                      {" "}
                      ★
                    </span>
                  )}
                  {m.formerTeam && (
                    <span className={styles.formerTag}>formerly {m.formerTeam}</span>
                  )}
                </span>
                <span className={styles.bavg}>{formatAvg(m.realAverage) ?? "—"}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <BylawsCard current={currentBylaws} />

      <section className={styles.section}>
        <h2>Message the officers</h2>
        <p className={styles.sectionSub}>
          Sends privately to officers@sflgbtbowl.com — not posted anywhere public.
        </p>
        <div className={styles.card}>
          {sendStatus === "done" ? (
            <div className={styles.statusOk}>✓ Message sent to the officers.</div>
          ) : (
            <form onSubmit={handleSend}>
              <div className={styles.field}>
                <label htmlFor="subject">Subject</label>
                <input
                  id="subject"
                  type="text"
                  placeholder="What's this about?"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  required
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="msg">Message</label>
                <textarea
                  id="msg"
                  placeholder="Write your message to the officers here..."
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  required
                />
              </div>
              {sendStatus === "error" && <div className={styles.statusError}>✕ {sendError}</div>}
              <button type="submit" className={styles.btnSend} disabled={sendStatus === "sending"}>
                {sendStatus === "sending" ? "Sending…" : "Send to officers"}
              </button>
              <div className={styles.privacyNote}>
                Your name and email come from your member sign-in automatically — officers will
                know who sent this.
              </div>
            </form>
          )}
        </div>
      </section>

      {openBowlerId && (
        <BowlerModal
          bowlerId={openBowlerId}
          leagueSlug={leagueSlug}
          onClose={() => setOpenBowlerId(null)}
        />
      )}
    </>
  );
}
