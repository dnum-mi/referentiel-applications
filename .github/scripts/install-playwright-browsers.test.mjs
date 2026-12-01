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
} = {}) {
  const directory = mkdtempSync(join(tmpdir(), "refapp-browser-install-"));
  const mirrors = join(directory, "apt-mirrors.txt");
  const originalMirrors =
    "http://azure.archive.ubuntu.com/ubuntu/\tpriority:1\nhttps://archive.ubuntu.com/ubuntu/\tpriority:2\nhttps://security.ubuntu.com/ubuntu/\tpriority:3\n";
  writeFileSync(mirrors, originalMirrors);
  const log = join(directory, "commands.jsonl");
  const config = join(directory, "apt-options");
  const stub = `#!${process.execPath}
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
const command = basename(process.argv[1]);
const args = process.argv.slice(2);
appendFileSync(process.env.TEST_COMMAND_LOG, JSON.stringify({ command, args }) + "\\n");
if (command === "find") process.stdout.write(process.env.TEST_MIRRORS + "\\0");
if (command === "sudo") {
  if (process.env.TEST_SETUP_STATUS !== "0") process.exit(Number(process.env.TEST_SETUP_STATUS));
  if (args[0] !== "tee") throw new Error("APT sources must not be rewritten");
  writeFileSync(process.env.TEST_APT_CONFIG, readFileSync(0));
}
if (command === "apt-config") process.stdout.write(readFileSync(process.env.TEST_APT_CONFIG));
if (command === "pnpm") process.exit(Number(process.env.TEST_PNPM_STATUS));
`;
  for (const command of ["sudo", "apt-config", "pnpm", "find"]) {
    const path = join(directory, command);
    writeFileSync(path, stub);
    chmodSync(path, 0o755);
  }
  try {
    const result = spawnSync("bash", [script, ...args], {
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
      },
    });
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

test("Linux conserve le failover natif et borne APT avant de lancer tous les navigateurs demandés", () => {
  const { result, commands, mirrors, originalMirrors } = runInstaller({
    args: ["chromium", "firefox", "webkit"],
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(mirrors, originalMirrors);
  assert.deepEqual(
    commands.map(({ command }) => command),
    ["sudo", "apt-config", "pnpm"],
  );
  assert.deepEqual(commands[0].args, [
    "tee",
    "/etc/apt/apt.conf.d/zzzz-refapp-playwright",
  ]);
  assert.match(result.stdout, /Acquire::Retries "1";/);
  assert.match(result.stdout, /Acquire::http::Timeout "15";/);
  assert.match(result.stdout, /Acquire::https::Timeout "15";/);
  assert.match(result.stdout, /APT::Update::Error-Mode "any";/);
  assert.deepEqual(commands[2].args, [
    "exec",
    "playwright",
    "install",
    "--with-deps",
    "chromium",
    "firefox",
    "webkit",
  ]);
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
