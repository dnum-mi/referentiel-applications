import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const script = fileURLToPath(
  new URL("./install-playwright-browsers.sh", import.meta.url),
);

function runInstaller({
  os = "Linux",
  args = [],
  pnpmStatus = 0,
  setupStatus = 0,
  probeStatus = 0,
  cacheStatus = 0,
  probeMetadata = "Filename: pool/main/f/fonts-liberation/fonts-liberation_2.1.5-3_all.deb\n",
  mirrorContents = "# Native runner mirrors\nhttp://us-east-1.ec2.archive.ubuntu.com/ubuntu/\tpriority:1\nhttps://archive.ubuntu.com/ubuntu/\tpriority:2\nhttps://security.ubuntu.com/ubuntu/\tpriority:3\n",
  hasMirrorList = true,
  runs = 1,
} = {}) {
  const directory = mkdtempSync(join(tmpdir(), "refapp-browser-install-"));
  const mirrors = join(directory, "apt-mirrors.txt");
  const originalMirrors = mirrorContents;
  writeFileSync(mirrors, originalMirrors);
  const log = join(directory, "commands.jsonl");
  const config = join(directory, "apt-options");
  const stub = `#!${process.execPath}
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
const command = basename(process.argv[1]);
const args = process.argv.slice(2);
appendFileSync(process.env.TEST_COMMAND_LOG, JSON.stringify({ command, args }) + "\\n");
if (command === "find" && process.env.TEST_HAS_MIRROR_LIST === "true") process.stdout.write(process.env.TEST_MIRRORS + "\\0");
if (command === "sudo") {
  if (process.env.TEST_SETUP_STATUS !== "0") process.exit(Number(process.env.TEST_SETUP_STATUS));
  if (args[0] !== "tee") throw new Error("Only APT configuration and mirror lists may be written");
  const target = args[1] === "/etc/apt/apt.conf.d/zzzz-refapp-playwright" ? process.env.TEST_APT_CONFIG : args[1];
  if (![process.env.TEST_APT_CONFIG, process.env.TEST_MIRRORS].includes(target)) throw new Error("APT sources must not be rewritten");
  writeFileSync(target, readFileSync(0));
}
if (command === "apt-config") process.stdout.write(readFileSync(process.env.TEST_APT_CONFIG));
if (command === "apt-cache") {
  process.stdout.write(process.env.TEST_PROBE_METADATA);
  process.exit(Number(process.env.TEST_CACHE_STATUS));
}
if (command === "curl") process.exit(Number(process.env.TEST_PROBE_STATUS));
if (command === "pnpm") process.exit(Number(process.env.TEST_PNPM_STATUS));
`;
  for (const command of [
    "sudo",
    "apt-config",
    "apt-cache",
    "curl",
    "pnpm",
    "find",
  ]) {
    const path = join(directory, command);
    writeFileSync(path, stub);
    chmodSync(path, 0o755);
  }
  try {
    const options = {
      encoding: "utf8",
      timeout: 10_000,
      env: {
        ...process.env,
        PATH: `${directory}:${process.env.PATH}`,
        RUNNER_OS: os,
        TEST_COMMAND_LOG: log,
        TEST_APT_CONFIG: config,
        TEST_MIRRORS: mirrors,
        TEST_PNPM_STATUS: String(pnpmStatus),
        TEST_SETUP_STATUS: String(setupStatus),
        TEST_PROBE_STATUS: String(probeStatus),
        TEST_CACHE_STATUS: String(cacheStatus),
        TEST_PROBE_METADATA: probeMetadata,
        TEST_HAS_MIRROR_LIST: String(hasMirrorList),
      },
    };
    let result;
    for (let run = 0; run < runs; run++) {
      result = spawnSync("bash", [script, ...args], options);
    }
    const commands = readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map(JSON.parse);
    return {
      result,
      commands,
      mirrors: readFileSync(mirrors, "utf8"),
      originalMirrors,
    };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("Linux préfère Azure après un probe de paquet borné et conserve tous les miroirs natifs", () => {
  const { result, commands, mirrors, originalMirrors } = runInstaller({
    args: ["chromium", "firefox", "webkit"],
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(
    mirrors,
    `http://azure.archive.ubuntu.com/ubuntu/\tpriority:0\n${originalMirrors}`,
  );
  assert.deepEqual(
    commands.map(({ command }) => command),
    ["sudo", "apt-config", "find", "apt-cache", "curl", "sudo", "pnpm"],
  );
  assert.deepEqual(commands[0].args, [
    "tee",
    "/etc/apt/apt.conf.d/zzzz-refapp-playwright",
  ]);
  assert.match(result.stdout, /Acquire::Retries "1";/);
  assert.match(result.stdout, /Acquire::http::Timeout "15";/);
  assert.match(result.stdout, /Acquire::https::Timeout "15";/);
  assert.match(result.stdout, /APT::Update::Error-Mode "any";/);
  assert.deepEqual(commands.find(({ command }) => command === "curl").args, [
    "--fail",
    "--silent",
    "--show-error",
    "--location",
    "--connect-timeout",
    "5",
    "--max-time",
    "10",
    "--speed-limit",
    "262144",
    "--speed-time",
    "5",
    "--output",
    "/dev/null",
    "http://azure.archive.ubuntu.com/ubuntu/pool/main/f/fonts-liberation/fonts-liberation_2.1.5-3_all.deb",
  ]);
  assert.deepEqual(commands.at(-1).args, [
    "exec",
    "playwright",
    "install",
    "--with-deps",
    "chromium",
    "firefox",
    "webkit",
  ]);
});

test("un probe Azure trop lent force le repli sur la liste native sans interrompre Playwright", () => {
  const { result, commands, mirrors, originalMirrors } = runInstaller({
    probeStatus: 28,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(mirrors, originalMirrors);
  assert.match(result.stdout, /keeping the native APT mirror order/);
  assert.equal(commands.filter(({ command }) => command === "sudo").length, 1);
  assert.equal(commands.at(-1).command, "pnpm");
});

test("un paquet de probe indisponible conserve les miroirs natifs", () => {
  const { result, mirrors, originalMirrors } = runInstaller({
    probeStatus: 22,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(mirrors, originalMirrors);
  assert.match(result.stdout, /keeping the native APT mirror order/);
});

test("sans index APT en cache, Azure reste prioritaire avec tous les replis natifs", () => {
  const { result, commands, mirrors, originalMirrors } = runInstaller({
    cacheStatus: 100,
    probeMetadata: "",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(
    mirrors,
    `http://azure.archive.ubuntu.com/ubuntu/\tpriority:0\n${originalMirrors}`,
  );
  assert.match(result.stdout, /No cached package path/);
  assert.equal(
    commands.some(({ command }) => command === "curl"),
    false,
  );
});

test("un chemin de paquet inattendu ne provoque aucun téléchargement", () => {
  const { result, commands } = runInstaller({
    probeMetadata: "Filename: https://unrelated.invalid/package.deb\n",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(
    commands.some(({ command }) => command === "curl"),
    false,
  );
});

test("sans liste de miroirs native, les sources APT ne sont pas modifiées", () => {
  const { result, commands, mirrors, originalMirrors } = runInstaller({
    hasMirrorList: false,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(mirrors, originalMirrors);
  assert.deepEqual(
    commands.map(({ command }) => command),
    ["sudo", "apt-config", "find", "pnpm"],
  );
});

test("plusieurs appels n'ajoutent qu'une entrée Azure prioritaire", () => {
  const { result, mirrors, originalMirrors } = runInstaller({ runs: 2 });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(
    mirrors,
    `http://azure.archive.ubuntu.com/ubuntu/\tpriority:0\n${originalMirrors}`,
  );
});

test("sans argument, Playwright garde sa sélection complète de navigateurs", () => {
  const { result, commands } = runInstaller();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(commands.at(-1).args, [
    "exec",
    "playwright",
    "install",
    "--with-deps",
  ]);
});

test("macOS n'appelle pas APT et transmet les arguments sans interprétation shell", () => {
  const argument = "chromium; printf unexpected";
  const { result, commands } = runInstaller({ os: "macOS", args: [argument] });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(commands, [
    {
      command: "pnpm",
      args: ["exec", "playwright", "install", "--with-deps", argument],
    },
  ]);
});

test("un échec de préparation APT empêche le lancement de l'installation", () => {
  const { result, commands } = runInstaller({ setupStatus: 73 });
  assert.equal(result.status, 73);
  assert.deepEqual(
    commands.map(({ command }) => command),
    ["sudo"],
  );
});

test("un échec Playwright reste un échec du job", () => {
  const { result } = runInstaller({ pnpmStatus: 47 });
  assert.equal(result.status, 47);
});

test("tous les workflows passent par le helper pour installer les dépendances des navigateurs", () => {
  const workflows = fileURLToPath(new URL("../workflows/", import.meta.url));
  for (const name of readdirSync(workflows).filter((file) =>
    file.endsWith(".yml"),
  )) {
    assert.doesNotMatch(
      readFileSync(join(workflows, name), "utf8"),
      /pnpm exec playwright install --with-deps/,
      `${name} contourne la configuration APT commune`,
    );
  }
});
