import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeCoverage } from "./normalize-coverage.mjs";

const moduleRecord =
  "TN:\nSF:src/module.ts\nFNF:0\nFNH:0\nDA:9,0\nLF:1\nLH:0\nBRF:0\nBRH:0\nend_of_record\n";
const declaration =
  "TN:\nSF:src/generated.d.ts\nFNF:0\nFNH:0\nLF:0\nLH:0\nBRF:0\nBRH:0\nend_of_record\n";

test("normalise les chemins relatifs une seule fois sans perdre les lignes non couvertes", () => {
  for (const name of ["backend", "frontend"]) {
    const file = name + "/src/module.ts";
    const exists = (path) => path === file;
    const actual = normalizeCoverage(
      (declaration + moduleRecord).replaceAll("\n", "\r\n"),
      name,
      exists,
    );
    assert.equal(actual, moduleRecord.replace("src/module.ts", file));
    assert.equal(normalizeCoverage(actual, name, exists), actual);
  }
});

test("conserve une déclaration avec des données et échoue si sa source manque", () => {
  for (const data of [
    moduleRecord.replace("module.ts", "generated.d.ts"),
    declaration.replace("BRF:0", "BRF:1"),
    declaration.replace("FNF:0", "FNF:1"),
  ]) {
    const input = moduleRecord + data;
    assert.throws(
      () =>
        normalizeCoverage(input, "frontend", (path) => !path.endsWith(".d.ts")),
      /introuvable/,
    );
    assert.match(
      normalizeCoverage(input, "frontend", () => true),
      /SF:frontend\/src\/generated\.d\.ts/,
    );
  }
});

test("refuse un rapport vide, sans mesure, incomplet ou dont la source manque", () => {
  for (const report of ["", declaration]) {
    assert.throws(
      () => normalizeCoverage(report, "backend"),
      /sans ligne mesurée/,
    );
  }
  assert.throws(
    () => normalizeCoverage("SF:test.ts\n", "backend"),
    /incomplet/,
  );
  assert.throws(
    () => normalizeCoverage(moduleRecord, "backend", () => false),
    /introuvable/,
  );
});
