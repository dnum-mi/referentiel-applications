import { existsSync, readFileSync, writeFileSync } from "node:fs";

/** Rapporte les chemins Jest et Vitest à la racine du dépôt avant l'import dans Sonar. */
export function normalizeCoverage(lcov, moduleName, exists = existsSync) {
  const entries = [];
  let measured = false;
  for (const raw of lcov.replaceAll("\r\n", "\n").split(/^end_of_record$/m)) {
    const record = raw.trim();
    if (!record) continue;
    const source = /^SF:(.+)$/m.exec(record)?.[1];
    const lines = /^LF:(\d+)$/m.exec(record)?.[1];
    if (!source || !lines)
      throw new Error(`Rapport LCOV incomplet pour ${moduleName}`);

    // Certains .d.ts sont générés uniquement pendant les tests. Ne retirer que les
    // déclarations vides, sans ligne, fonction ni branche à comptabiliser.
    if (
      source.endsWith(".d.ts") &&
      lines === "0" &&
      /^FNF:0$/m.test(record) &&
      /^BRF:0$/m.test(record) &&
      !/^(?:DA|FN|BRDA):/m.test(record)
    ) {
      continue;
    }
    const path = source.startsWith(moduleName + "/")
      ? source
      : moduleName + "/" + source;
    if (!exists(path))
      throw new Error(
        `Fichier LCOV introuvable dans le dépôt (${moduleName}) ${path}`,
      );
    measured ||= Number(lines) > 0;
    entries.push(
      record.replace(/^SF:.+$/m, () => "SF:" + path) + "\nend_of_record\n",
    );
  }
  if (!measured)
    throw new Error(`Rapport LCOV sans ligne mesurée pour ${moduleName}`);
  return entries.join("");
}

if (import.meta.main) {
  for (const [moduleName, path] of [
    ["backend", "coverage/backend/lcov.info"],
    ["frontend", "frontend/coverage/lcov.info"],
  ]) {
    writeFileSync(
      path,
      normalizeCoverage(readFileSync(path, "utf8"), moduleName),
    );
  }
}
