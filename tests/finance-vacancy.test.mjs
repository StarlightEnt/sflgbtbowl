import { test } from "node:test";
import assert from "node:assert/strict";
import { isVacancyName } from "../lib/finance/vacancy.js";

test("vacancy rows are recognised however they are written", () => {
  for (const name of ["Vacancy", "VACANT", "vacant", " Vacancy ", "VACANT 2"]) {
    assert.equal(isVacancyName(name), true, name);
  }
});

test("real bowler names are not treated as vacancies", () => {
  for (const name of ["Jerry Cox", "Van Canton", "Vacanti Smith", "", null]) {
    assert.equal(isVacancyName(name), false, String(name));
  }
});
