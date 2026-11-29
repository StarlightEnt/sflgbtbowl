// PATH: lib/finance/vacancy.js
//
// The treasurer's sheet marks an unfilled roster spot with a row named
// "Vacancy" or "VACANT". It is not a bowler, so the site never stores it.
// Several teams (or one team twice) may have one.

export const isVacancyName = (name) => /^\s*vacan(t|cy)\b/i.test(String(name ?? ""));
