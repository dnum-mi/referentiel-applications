# Audit des dépendances

Le workflow `Dependency Security Audit` installe les cinq projets avec leur
lockfile et sans scripts de cycle de vie, puis interroge le registre avec
`pnpm audit --json --audit-level=low`. Les dépendances de développement et
optionnelles restent incluses.

Le registre npm peut continuer à retourner un avis retiré de la base GitHub.
C'est le cas de [GHSA-fc5q-39xc-vjpf](https://github.com/advisories/GHSA-fc5q-39xc-vjpf),
retiré le 18 novembre 2026 à 15 h 38 min 56 s UTC, mais encore signalé par npm
après cette date. Ce retrait ne constitue pas une nouvelle version corrigée de
picomatch.

Le script `.github/scripts/audit-dependencies.mjs` conserve le rapport npm brut
et vérifie les avis signalés auprès de l'API officielle GitHub. Seul un retrait
confirmé pour le même identifiant GHSA et le même paquet npm peut être accepté.
Les retraits sont affichés explicitement avec leur date et leur source. Il n'y
a ni liste d'exceptions permanente, ni modification du seuil de sévérité.

Les avis actifs doivent être corrigés dans les dépendances. Les résolutions
sont définies par projet dans les fichiers `pnpm-workspace.yaml` et leurs
versions exactes figurent dans les fichiers `pnpm-lock.yaml`.

Pour la release 1.109.0, les résolutions imposaient `cross-spawn` 7.1.1
([GHSA-w3gc-668g-rf8f](https://github.com/advisories/GHSA-w3gc-668g-rf8f)) et
`dompurify` 3.5.0
([GHSA-qm7q-q8h9-jg8q](https://github.com/advisories/GHSA-qm7q-q8h9-jg8q),
[GHSA-hrxw-jjj6-2g2j](https://github.com/advisories/GHSA-hrxw-jjj6-2g2j)).
Unzipper est passé à 0.12.5 pour retirer la chaîne `fstream` / `rimraf` / `glob` 7
d'ExcelJS. Le `glob` d'`archiver-utils` était fixé à 14.0.6
([GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g)).

Pour la release 1.111.0 (#3622), le backend, le frontend et les tests e2e
utilisent `glob` 15.0.20 pour corriger
[GHSA-w4g8-mp59-hhc3](https://github.com/advisories/GHSA-w4g8-mp59-hhc3).
Cette version requiert `minimatch` 11.0.31 ou plus récent dans la branche 11.
Les versions 3 et 5 utilisées par d'autres bibliothèques restent distinctes.
Les autres corrections concernent `js-yaml` 4.3.3, `ws` 8.23.2, `parse5` 8.1.1,
`domutils` 4.1.0 et `es-toolkit` 1.53.1.

Deux points sont à vérifier lors des prochaines mises à jour.

- ExcelJS utilise Archiver 5 pour ses flux `StreamBuf`. La résolution
  d'`archiver-utils` doit conserver `glob.sync`. Unzipper 0.12.5 évite de
  réintroduire la chaîne `fstream` / `rimraf` / `glob` 7.
  Les tests `e2e/unit/excel-archive.spec.ts` vérifient les exclusions de
  fichiers, l'écriture en streaming et la décompression des classeurs.
- Côté serveur, jsdom et html-to-text chargent respectivement `parse5` et
  `domutils`. Ces modules et leurs dépendances au format ES sont transformés
  par ts-jest pour les tests CommonJS. Lors d'un changement de version majeure,
  vérifier les motifs `transformIgnorePatterns` de `backend/package.json` et
  rejouer les suites Swagger, « Mes applications » et export HTML.

Un avis actif, un rapport incohérent, une erreur du registre ou l'impossibilité
de confirmer un retrait fait échouer le job. Lorsque npm cesse de retourner
l'avis retiré, aucune requête de vérification de cet avis n'est nécessaire.

Après installation des dépendances, depuis chacun des répertoires `.`,
`backend`, `frontend`, `e2e` et `qa/at-windows` :

```sh
node /chemin/du/depot/.github/scripts/audit-dependencies.mjs
```

`GITHUB_TOKEN` est facultatif en local et fourni par GitHub Actions pour les
limites de requêtes de l'API. Les tests du script utilisent des fixtures, sans
accès réseau :

```sh
node --test .github/scripts/audit-dependencies.test.mjs
```
