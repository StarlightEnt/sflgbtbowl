/**
 * Finance sync: reads the "Web Summary" tab of this spreadsheet and posts
 * it to the website. Paste into Extensions > Apps Script (bound to the
 * treasurer's sheet). Contains no secrets: the URL, key, league and alert
 * email live in Project Settings > Script properties.
 *
 *   SYNC_URL      https://www.sflgbtbowl.com/api/finance/sync
 *   SYNC_SECRET   same value as FINANCE_SYNC_SECRET on the website
 *   LEAGUE_SLUG   lgbt-wednesday-community
 *   ALERT_EMAIL   who to email when a sync fails
 *
 * How it stays current:
 *   - onSheetEdit: fires when a person edits a team tab or Web Summary and
 *     syncs right away (unless one ran in the last 30 seconds).
 *   - timerTick: runs every minute; picks up any edit that was held back,
 *     and re-checks for formula-only changes every 10 minutes. Unchanged
 *     data is not re-sent except hourly.
 *
 * "Payments updated" date:
 *   The as-of date (B2) is the last day a person edited a weekly payment
 *   cell on a team tab (B3:P9 or B16:O23), kept in F2 by onSheetEdit, not
 *   today's date. So a week is only counted (and teams only judged on it)
 *   once payments have been touched after it. Roster, week-count and Web
 *   Summary edits sync but do not move the date. C2 still overrides B2 for
 *   testing.
 *
 * Vacancies:
 *   A roster row named "Vacancy" or "VACANT" lowers that team's required
 *   paid positions by one. A bowler who owes nothing is never counted as
 *   missing a payment.
 *
 * Run setupLastEditDate() and then setupVacancyRule() once to set up.
 *
 * Run installTriggers() once (it replaces any older triggers).
 * Run syncNow() to force a sync by hand.
 *
 * Safe-fail: if the sheet shows an error value or has no bowlers, nothing
 * is sent and the website keeps its last good data. After a failure it
 * waits 5 minutes before retrying and emails at most once per 6 hours.
 */

var SHEET_NAME = 'Web Summary';
var FIRST_ROW = 13;
var LAST_ROW = 124;
var HEARTBEAT_MINUTES = 60; // re-send unchanged data at least this often

var STAMP_LABEL = 'Payments last edited';
var OLD_STAMP_LABEL = 'Team tabs last edited';
var STAMP_LABEL_CELL = 'F1';
var STAMP_CELL = 'F2';
var STARTING_EDIT_DATE = [2026, 11, 19]; // used by setup only when F2 is empty
var FINAL2_WEEK = 8; // league rule 3: final two weeks are due by week 8
// Weekly payment cells on every team tab: weeks 1-15, then weeks 16-29.
var PAYMENT_BLOCKS = [
  { row: 3, lastRow: 9, column: 2, lastColumn: 16 },   // B3:P9
  { row: 16, lastRow: 23, column: 2, lastColumn: 15 }  // B16:O23
];
var TEAM_FIRST_ROW = 13;
var TEAM_LAST_ROW = 28;

function props_() {
  return PropertiesService.getScriptProperties();
}

function isoDay_(v) {
  if (v instanceof Date) {
    return Utilities.formatDate(v, SpreadsheetApp.getActive().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
  }
  var s = String(v).trim();
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}

function buildSnapshot_() {
  var sheet = SpreadsheetApp.getActive().getSheetByName(SHEET_NAME);
  if (!sheet) throw new Error('Sheet "' + SHEET_NAME + '" not found');

  var settings = sheet.getRange('B2:B7').getValues(); // as-of, W, N, threshold, deadline, positions
  var grid = sheet.getRange(FIRST_ROW, 1, LAST_ROW - FIRST_ROW + 1, 30).getValues(); // A..AD

  // Any spreadsheet error value anywhere we read means do not send.
  var all = settings.concat(grid);
  for (var r = 0; r < all.length; r++) {
    for (var c = 0; c < all[r].length; c++) {
      if (typeof all[r][c] === 'string' && /^#(REF|N\/A|VALUE|DIV|NAME|NUM|NULL|ERROR)/.test(all[r][c])) {
        throw new Error('Spreadsheet error value "' + all[r][c] + '" at row ' + (r + FIRST_ROW) + ', col ' + (c + 1));
      }
    }
  }

  var asOf = isoDay_(settings[0][0]);
  if (!asOf) throw new Error('As-of date (B2) is not a date');

  var bowlers = [];
  var teams = [];
  for (var i = 0; i < grid.length; i++) {
    var row = grid[i];
    // Bowler table: A team#, C name, E weeks, F paid, G owed, H final-2 marked, I final-2 applies, Q in arrears
    if (String(row[2]).trim() !== '') {
      bowlers.push({
        teamNumber: Number(row[0]),
        name: String(row[2]).trim(),
        weeks: Number(row[4]) || 0,
        paid: Number(row[5]) || 0,
        owed: Number(row[6]) || 0,
        final2Marked: Number(row[7]) || 0,
        final2Applies: row[8] === true,
        inArrears: row[16] === true
      });
    }
    // Team table: S team#, T name, AA positions in arrears, AB basis
    if (i < 16 && String(row[19]).trim() !== '') {
      teams.push({
        teamNumber: Number(row[18]),
        teamName: String(row[19]).trim(),
        positionsInArrears: Number(row[26]) || 0,
        basis: String(row[27])
      });
    }
  }
  if (bowlers.length === 0) throw new Error('No bowlers found on the summary tab');

  return {
    asOf: asOf,
    weeksCompleted: Number(settings[1][0]) || 0,
    final2Threshold: Number(settings[3][0]) || 15,
    final2Deadline: isoDay_(settings[4][0]),
    teams: teams,
    bowlers: bowlers
  };
}

function alert_(message) {
  var p = props_();
  var last = Number(p.getProperty('LAST_ALERT_MS') || 0);
  if (Date.now() - last < 6 * 3600 * 1000) return; // at most one email per 6 hours
  var to = p.getProperty('ALERT_EMAIL');
  if (to) {
    MailApp.sendEmail(to, 'Finance sync problem (sflgbtbowl)',
      message + '\n\nThe website is still showing the last good data.');
    p.setProperty('LAST_ALERT_MS', String(Date.now()));
  }
}

var MIN_GAP_MS = 30 * 1000;          // minimum time between syncs
var CHECK_EVERY_MS = 10 * 60 * 1000; // how often the timer re-checks without an edit
var RETRY_BACKOFF_MS = 5 * 60 * 1000;

// Build the snapshot and POST it. Throws on any problem. Skips the POST
// when nothing changed, unless force is true or the hourly heartbeat is due.
function postSnapshot_(force) {
  var p = props_();
  var snapshot = buildSnapshot_();
  var body = JSON.stringify({ league: p.getProperty('LEAGUE_SLUG'), snapshot: snapshot });

  var digest = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, body));
  var lastDigest = p.getProperty('LAST_DIGEST');
  var lastOk = Number(p.getProperty('LAST_OK_MS') || 0);
  if (!force && digest === lastDigest && Date.now() - lastOk < HEARTBEAT_MINUTES * 60 * 1000) return;

  var res = UrlFetchApp.fetch(p.getProperty('SYNC_URL'), {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + p.getProperty('SYNC_SECRET') },
    payload: body,
    muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  if (code !== 200) {
    throw new Error('Website answered ' + code + ': ' + res.getContentText().slice(0, 300));
  }
  p.setProperty('LAST_DIGEST', digest);
  p.setProperty('LAST_OK_MS', String(Date.now()));
  Logger.log('Synced: ' + res.getContentText());
}

// Throttled, single-flight sync used by the edit trigger and the timer.
function runSync_() {
  var p = props_();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return; // another sync is running; DIRTY stays set
  try {
    var now = Date.now();
    if (now < Number(p.getProperty('RETRY_AFTER_MS') || 0)) return;
    if (now - Number(p.getProperty('LAST_RUN_MS') || 0) < MIN_GAP_MS) return;

    SpreadsheetApp.flush();
    p.setProperty('DIRTY', '0'); // edits arriving during the sync set it again
    p.setProperty('LAST_RUN_MS', String(now));
    try {
      postSnapshot_(false);
      p.deleteProperty('RETRY_AFTER_MS');
    } catch (e) {
      p.setProperty('DIRTY', '1');
      p.setProperty('RETRY_AFTER_MS', String(Date.now() + RETRY_BACKOFF_MS));
      Logger.log('Sync failed: ' + e.message);
      alert_('Finance sync failed: ' + e.message);
    }
  } finally {
    lock.releaseLock();
  }
}

// Team tabs are named "1".."16".
function isTeamTab_(name) {
  return /^\d+$/.test(name);
}

// True when the edited range touches any weekly payment cell.
function touchesPaymentCells_(range) {
  return PAYMENT_BLOCKS.some(function (b) {
    return range.getRow() <= b.lastRow && range.getLastRow() >= b.row &&
      range.getColumn() <= b.lastColumn && range.getLastColumn() >= b.column;
  });
}

// Written as a DATE() formula so the cell is a plain calendar day: a time
// of day would make that day's own bowling week count as completed.
function dateFormula_(year, month, day) {
  return '=DATE(' + year + ',' + month + ',' + day + ')';
}

// Record today (spreadsheet time zone) as the last payment edit.
function stampPaymentEdit_() {
  var ss = SpreadsheetApp.getActive();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) return;
  var parts = Utilities.formatDate(new Date(), ss.getSpreadsheetTimeZone(), 'yyyy-M-d').split('-');
  var formula = dateFormula_(Number(parts[0]), Number(parts[1]), Number(parts[2]));
  var cell = sheet.getRange(STAMP_CELL);
  if (cell.getFormula() !== formula) cell.setFormula(formula).setNumberFormat('yyyy-mm-dd');
}

// Installable "on edit" trigger: a person changed a cell.
function onSheetEdit(e) {
  var name = e && e.range ? e.range.getSheet().getName() : '';
  // Only the tabs that feed the summary: team tabs "1".."16" and Web Summary.
  if (name !== SHEET_NAME && !isTeamTab_(name)) return;
  if (isTeamTab_(name) && touchesPaymentCells_(e.range)) stampPaymentEdit_();
  props_().setProperty('DIRTY', '1');
  runSync_();
}

// Every minute: send any held-back edit; every 10 minutes re-check anyway
// (covers formula-only changes).
function timerTick() {
  var p = props_();
  var dirty = p.getProperty('DIRTY') === '1';
  var due = Date.now() - Number(p.getProperty('LAST_RUN_MS') || 0) >= CHECK_EVERY_MS;
  if (dirty || due) runSync_();
}

// Manual: force a sync now, ignoring the throttle and unchanged-data skip.
function syncNow() {
  try {
    postSnapshot_(true);
  } catch (e) {
    Logger.log('Sync failed: ' + e.message);
    alert_('Finance sync failed: ' + e.message);
    throw e;
  }
}

// Run once by hand. Sets up the last-edit date (F2), points the as-of
// date (B2) at it, ties the final-2 deadline (B6) to the week 8 date on
// the Summary tab, then syncs. Safe to run again: a date already in F2 is
// kept. Stops without changing anything if the sheet looks different from
// what it expects.
function setupLastEditDate() {
  var ss = SpreadsheetApp.getActive();
  var web = ss.getSheetByName(SHEET_NAME);
  var summary = ss.getSheetByName('Summary');
  if (!web || !summary) throw new Error('Expected tabs "' + SHEET_NAME + '" and "Summary"');

  function expect(range, text) {
    var found = String(web.getRange(range).getValue()).trim();
    if (found !== text) throw new Error(range + ' should read "' + text + '" but reads "' + found + '"');
  }
  expect('A2', 'As-of date');
  expect('A6', 'Final-2 deadline');

  var label = String(web.getRange(STAMP_LABEL_CELL).getValue()).trim();
  var stamp = web.getRange(STAMP_CELL);
  var hasStamp = String(stamp.getValue()) !== '';
  if (label !== STAMP_LABEL && label !== OLD_STAMP_LABEL && (label !== '' || hasStamp)) {
    throw new Error(STAMP_LABEL_CELL + ':' + STAMP_CELL + ' is already in use');
  }

  // Week 1 is column B of the Summary tab's date row.
  var weekDate = summary.getRange(2, 1 + FINAL2_WEEK).getValue();
  if (!(weekDate instanceof Date)) throw new Error('Summary tab has no date for week ' + FINAL2_WEEK);

  web.getRange(STAMP_LABEL_CELL).setValue(STAMP_LABEL);
  if (!hasStamp) {
    stamp.setFormula(dateFormula_(STARTING_EDIT_DATE[0], STARTING_EDIT_DATE[1], STARTING_EDIT_DATE[2]));
  }
  stamp.setNumberFormat('yyyy-mm-dd');

  web.getRange('B2').setFormula('=IF($C$2<>"",$C$2,$F$2)');
  web.getRange('D2').setValue(
    'Optional: type a date in C2 to test another week. Leave C2 blank to use the last payment edit date (F2).');
  web.getRange('B6')
    .setFormula('=INDEX(Summary!$B$2:$AD$2,1,' + FINAL2_WEEK + ')')
    .setNumberFormat('yyyy-mm-dd');
  web.getRange('D6').setValue('From the Summary tab: date of week ' + FINAL2_WEEK + ' (league rule 3).');

  SpreadsheetApp.flush();
  Logger.log('As-of date: ' + web.getRange('B2').getDisplayValue() +
    ', completed weeks: ' + web.getRange('B3').getDisplayValue() +
    ', final-2 deadline: ' + web.getRange('B6').getDisplayValue());
  syncNow();
}

// Formulas for one row of the Web Summary tables, before and after the
// vacancy rule. "r" is the sheet row number.
function vacancyFormulas_(r) {
  var vacancies = 'COUNTIFS($A$13:$A$124,$S' + r + ',$C$13:$C$124,"Vacan*")';
  var required = '($B$7-' + vacancies + ')';
  var withWeeks = 'COUNTIFS($A$13:$A$124,$S' + r + ',$E$13:$E$124,">0")';
  var stillOwing = 'COUNTIFS($A$13:$A$124,$S' + r + ',$E$13:$E$124,">0",$G$13:$G$124,">0")';
  function unpaid(col) {
    return {
      before: '=IF($' + col + r + '="","",MAX(0,$B$7-$' + col + r + '))',
      after: '=IF($' + col + r + '="","",MAX(0,' + required + '-$' + col + r + '))'
    };
  }
  return {
    // Missed both weeks: only bowlers who still owe something.
    M: {
      before: '=IF($K' + r + '="","",IF(AND(NOT($K' + r + '),NOT($L' + r + '),$E' + r + '>0),1,0))',
      after: '=IF($K' + r + '="","",IF(AND(NOT($K' + r + '),NOT($L' + r + '),$E' + r + '>0,$G' + r + '>0),1,0))'
    },
    // Bowlers with weeks (on a vacancy team, those still owing).
    U: {
      before: '=IF($T' + r + '="","",' + withWeeks + ')',
      after: '=IF($T' + r + '="","",IF(' + vacancies + '>0,' + stillOwing + ',' + withWeeks + '))'
    },
    X: unpaid('V'),
    Y: unpaid('W'),
    // Basis: exact when the bowlers match the positions required.
    AB: {
      before: '=IF($T' + r + '="","",IF($U' + r + '=$B$7,"exact","review"))',
      after: '=IF($T' + r + '="","",IF($U' + r + '=' + required + ',"exact","review"))'
    }
  };
}

// Run once by hand. Applies the vacancy rule to the Web Summary formulas,
// then syncs. Safe to run again. Stops without changing anything if any of
// those formulas is not what it expects.
function setupVacancyRule() {
  var web = SpreadsheetApp.getActive().getSheetByName(SHEET_NAME);
  if (!web) throw new Error('Sheet "' + SHEET_NAME + '" not found');
  var columns = [
    { col: 'M', first: FIRST_ROW, last: LAST_ROW },
    { col: 'U', first: TEAM_FIRST_ROW, last: TEAM_LAST_ROW },
    { col: 'X', first: TEAM_FIRST_ROW, last: TEAM_LAST_ROW },
    { col: 'Y', first: TEAM_FIRST_ROW, last: TEAM_LAST_ROW },
    { col: 'AB', first: TEAM_FIRST_ROW, last: TEAM_LAST_ROW }
  ];
  function squash(f) {
    return String(f).replace(/\s+/g, '').toUpperCase();
  }

  // Check everything before writing anything.
  var writes = columns.map(function (c) {
    var range = web.getRange(c.col + c.first + ':' + c.col + c.last);
    var current = range.getFormulas();
    var next = current.map(function (row, i) {
      var r = c.first + i;
      var f = vacancyFormulas_(r)[c.col];
      if (squash(row[0]) !== squash(f.before) && squash(row[0]) !== squash(f.after)) {
        throw new Error('Unexpected formula in ' + c.col + r + ': ' + row[0]);
      }
      return [f.after];
    });
    return { range: range, formulas: next };
  });
  writes.forEach(function (w) { w.range.setFormulas(w.formulas); });

  web.getRange(STAMP_LABEL_CELL).setValue(STAMP_LABEL);
  web.getRange('D2').setValue(
    'Optional: type a date in C2 to test another week. Leave C2 blank to use the last payment edit date (F2).');

  SpreadsheetApp.flush();
  // Report vacancy teams and flagged teams (columns S to AD).
  var rows = web.getRange('S' + TEAM_FIRST_ROW + ':AD' + TEAM_LAST_ROW).getValues();
  var names = web.getRange('A' + FIRST_ROW + ':C' + LAST_ROW).getValues();
  rows.forEach(function (t) {
    if (String(t[1]) === '') return;
    var vacancies = names.filter(function (n) {
      return n[0] === t[0] && /^vacan/i.test(String(n[2]));
    }).length;
    var flagged = Number(t[8]) > 0;
    if (!vacancies && !flagged) return;
    Logger.log('Team ' + t[0] + ' ' + t[1] + ': vacancies ' + vacancies +
      ', positions in arrears ' + t[8] + ', basis ' + t[9] + ', flagged ' + flagged);
  });
  syncNow();
}

function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var h = t.getHandlerFunction();
    if (h === 'syncNow' || h === 'timerTick' || h === 'onSheetEdit') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('timerTick').timeBased().everyMinutes(1).create();
  ScriptApp.newTrigger('onSheetEdit').forSpreadsheet(SpreadsheetApp.getActive()).onEdit().create();
}
