// PATH: lib/pdf/keepFullTeamName.js
//
// Some sheets print a team name cut off ("O'Malley & The S" for
// "O'Malley & The Sallys"). A name that is only the start of the stored
// one is treated as the same name, so the full one is kept.

export function keepFullTeamName(storedName, sheetName) {
  const stored = (storedName ?? "").trim();
  const incoming = (sheetName ?? "").trim();
  return incoming && stored.length > incoming.length && stored.startsWith(incoming)
    ? stored
    : sheetName;
}
