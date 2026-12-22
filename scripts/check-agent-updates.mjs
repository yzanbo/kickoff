// AI の CLI に新しい版が出ていないか・OpenAI の文字起こしモデルの停止日が近づいていないかを確かめる（開発のチャットと、製品版の入れ替えの最後に知らせる）。
//   Claude Code … Kickoff に同梱（Claude Agent SDK の package.json の claudeCodeVersion）。上げるのは package.json の SDK
//   Codex       … 利用者が入れた codex（Homebrew の cask か npm。最新の版は入れ方ごとに聞く。共有の決まりは src/shared/ai/cliUpdates.ts）
//   agy         … Gemini の Antigravity CLI。Kickoff で確かめた版（gemini/provider.ts の TESTED_VERSION）より新しい版が Homebrew の cask に出たら知らせる
//   OpenAI      … OpenAI の文字起こしのモデルの停止日（deprecations のページを 1 日 1 回。一覧は src/shared/voice/openaiModels.ts、表の読み込みは openai-deprecations.mjs）
//   node scripts/check-agent-updates.mjs --hook  … このリポジトリの .claude/settings.json の SessionStart から呼ぶ。
//                                                  知らせることがあれば、エージェントへの文脈（additionalContext）を出す（同じ件は 1 日 1 回まで）
//   node scripts/check-agent-updates.mjs         … 知らせることがあれば 1 行ずつ出す（npm run install-app の最後にも呼ぶ）
// 聞くのはそれぞれ 24 時間に 1 回まで（失敗したら 1 時間あけて聞き直す）。覚えは node_modules/.cache/kickoff/<AI>-update.json と openai-deprecations.json。
// 手元の版が読めない・届かないときは何も言わない（deprecations は、ページは取れたのに表が読めないとき知らせる）。どの道でも終わりのコードは 0（チャット・入れ替えを止めない）
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CLI_INSTALLS, cliInstallOf, cliLatestOf, compareVersions, parseCliVersion } from "../src/shared/ai/cliUpdates.ts";
import { OPENAI_TRANSCRIBE_DEFAULT_MODEL, OPENAI_TRANSCRIBE_MODELS } from "../src/shared/voice/openaiModels.ts";
import { deprecationHookContext, deprecationNoticeLine, needsDeprecationsFetch, OPENAI_DEPRECATIONS_URL, parseDeprecationsPage, selectDeprecationNotices, UNREADABLE_DEPRECATIONS_NOTICE } from "./openai-deprecations.mjs";

const DEFAULT_OPENAI_MODELS = [...new Set([...OPENAI_TRANSCRIBE_MODELS, OPENAI_TRANSCRIBE_DEFAULT_MODEL])];

const SDK = "@anthropic-ai/claude-agent-sdk";
/** 確かめた版（TESTED_VERSION）を書いたファイル（リポジトリからの場所） */
const CLAUDE_TESTED_FILE = path.join("src", "features", "ai", "core", "providers", "claude", "wire.ts");
const CODEX_TESTED_FILE = path.join("src", "features", "ai", "core", "providers", "codex", "protocol.ts");
const AGY_TESTED_FILE = path.join("src", "features", "ai", "core", "providers", "gemini", "provider.ts");
const CLAUDE_LATEST_URL = `https://registry.npmjs.org/${SDK}/latest`;
const FETCH_TIMEOUT_MS = 3000;
const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;
const RETRY_AFTER_FAIL_MS = 60 * 60 * 1000;

/** この Mac の日付（YYYY-MM-DD）。「今日もう知らせたか」を日付で見る */
export function localDay(time) {
  return new Date(time).toLocaleDateString("sv-SE");
}

/** 聞き直すか（覚えがない・24 時間たった・聞く先が変わった。ただし失敗して 1 時間たっていなければ聞かない） */
export function needsFetch(cache, now, key = null) {
  if (key !== null && cache?.key !== key) return true;
  if (cache?.failed_at && now - Date.parse(cache.failed_at) < RETRY_AFTER_FAIL_MS) return false;
  if (!cache?.checked_at || !cache.latest) return true;
  return now - Date.parse(cache.checked_at) >= CHECK_EVERY_MS;
}

/** 知らせるか。フックのときは、同じ版をその日にもう知らせていれば黙る */
export function shouldNotify({ local, latest, notified, now, hook }) {
  if (!latest || !local || compareVersions(latest, local) <= 0) return false;
  if (!hook) return true;
  return !(notified?.version === latest && notified.at && localDay(notified.at) === localDay(now));
}

/** エージェントへの文脈の文（AI ごと） */
export function hookContext(agent, local, latest, command = null, source = null) {
  if (agent === "claude") {
    return (
      `Kickoff の Claude Code に新しい版が出ています（いま ${local} → 最新 ${latest}）。` +
      "返答の最初に利用者へ短く知らせ、上げるかは利用者に任せてください（上げるときは package.json の @anthropic-ai/claude-agent-sdk を上げて `npm install` し、" +
      `砂場外で \`npm run probe:mcp -- claude\`・\`npm run probe:compact\` と開発版チャット確認を行い、${CLAUDE_TESTED_FILE} の TESTED_VERSION を直す）。`
    );
  }
  if (agent === "agy") {
    return (
      `Gemini の Antigravity CLI（agy）に、Kickoff で確かめた版より新しい版が出ています（確かめた ${local} → 最新 ${latest}）。` +
      `返答の最初に利用者へ短く知らせ、上げるかは利用者に任せてください（上げるときは \`${command}\` を前後に何も付けずに単独で流す。` +
      `上げたら砂場外で \`npm run probe:mcp -- agy\`・\`npm run probe:sessions -- agy\` と開発版チャット確認を行い、ACP のやり取りが変わっていないか確かめてから ${AGY_TESTED_FILE} の TESTED_VERSION を直す）。`
    );
  }
  return (
    `Codex に新しい版が出ています（いま ${local} → 最新 ${latest}。${source}）。` +
    `返答の最初に利用者へ短く知らせ、上げるかは利用者に任せてください（上げるときは \`${command}\` を前後に何も付けずに単独で流す。` +
    `上げたら砂場外で \`npm run probe:mcp -- codex\`・\`npm run probe:sessions -- codex\` と開発版チャット確認を行い、app-server とのやり取りが変わっていないか確かめてから ${CODEX_TESTED_FILE} の TESTED_VERSION を直す）。`
  );
}

/** SessionStart フックの出力（知らせる AI の文をつなぐ） */
export function hookOutput(contexts) {
  return JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: contexts.join("\n") } });
}

/** ターミナルに出す 1 行 */
export function noticeLine(agent, local, latest, command = null) {
  if (agent === "claude") return `Claude Code ${latest} が出ています（Kickoff はいま ${local}）。上げるときは、kickoff のチャットで「Claude Code を上げて」と頼んでください`;
  if (agent === "agy") return `Antigravity CLI（agy）${latest} が出ています（Kickoff で確かめたのは ${local}）。上げるときは、ターミナルで ${command} を流してください`;
  return `Codex ${latest} が出ています（いま ${local}）。上げるときは、ターミナルで ${command} を流してください`;
}

/** SDK の node_modules を探す（上のフォルダへたどる。ワークツリーで見つからなければ、本体のフォルダを見る） */
function findNodeModules(start) {
  const has = (dir) => existsSync(path.join(dir, "node_modules", SDK, "package.json"));
  for (let dir = start; ; dir = path.dirname(dir)) {
    if (has(dir)) return path.join(dir, "node_modules");
    if (path.dirname(dir) === dir) break;
  }
  try {
    const common = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: start, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const main = path.dirname(common);
    if (has(main)) return path.join(main, "node_modules");
  } catch {
    // Git の作業場所でなければあきらめる
  }
  return null;
}

/** CLI の実行ファイル（PATH の順 → Homebrew → /usr/local/bin → ~/.local/bin。コアの findExecutable と同じ順） */
function findCli(name) {
  const dirs = [...(process.env.PATH ?? "").split(path.delimiter), "/opt/homebrew/bin", "/usr/local/bin", path.join(os.homedir(), ".local", "bin")];
  for (const dir of dirs) {
    const file = dir && path.join(dir, name);
    if (file && existsSync(file)) return file;
  }
  return null;
}

/** リンクを解いた実体のパス（解けなければそのまま） */
function realPathOf(file) {
  try {
    return realpathSync(file);
  } catch {
    return file;
  }
}

/** Kickoff で確かめた agy の版（gemini/provider.ts の TESTED_VERSION の行。読めなければ null） */
export function readAgyTestedVersion(root) {
  try {
    return readFileSync(path.join(root, AGY_TESTED_FILE), "utf8").match(/export const TESTED_VERSION = "(\d+\.\d+\.\d+)"/)?.[1] ?? null;
  } catch {
    return null;
  }
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function writeJson(file, value) {
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
  } catch {
    // 覚えを書けなくても知らせは出す
  }
}

async function fetchResponse(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { "User-Agent": "Kickoff" } });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res;
}

async function fetchJson(url) {
  return (await fetchResponse(url)).json();
}

async function fetchText(url) {
  return (await fetchResponse(url)).text();
}

/** 覚えを読み、要るときだけ聞き直して覚え直す */
async function latestWithCache(cacheFile, now, key, fetchLatest) {
  let cache = readJson(cacheFile) ?? {};
  if (needsFetch(cache, now, key)) {
    try {
      const latest = await fetchLatest();
      if (!latest) throw new Error("版が読めない");
      cache = { ...cache, key, latest, checked_at: new Date(now).toISOString(), failed_at: null };
    } catch {
      cache = { ...cache, key, failed_at: new Date(now).toISOString(), ...(cache.key === key ? {} : { latest: null }) };
    }
    writeJson(cacheFile, cache);
  }
  return cache;
}

/** 知らせる AI ごとの { agent, local, latest, command, source } と覚えの場所 */
async function claudeNotice(nodeModules, now) {
  const local = readJson(path.join(nodeModules, SDK, "package.json"))?.claudeCodeVersion;
  if (typeof local !== "string") return null;
  const cacheFile = path.join(nodeModules, ".cache", "kickoff", "claude-update.json");
  const cache = await latestWithCache(cacheFile, now, null, async () => {
    const body = await fetchJson(CLAUDE_LATEST_URL);
    return typeof body.claudeCodeVersion === "string" ? body.claudeCodeVersion : null;
  });
  return { agent: "claude", local, latest: cache.latest, cache, cacheFile };
}

async function codexNotice(nodeModules, now, codexPath) {
  if (!codexPath) return null;
  const install = cliInstallOf("codex", realPathOf(codexPath));
  if (!install?.latestUrl) return null;
  let local = null;
  try {
    local = parseCliVersion(execFileSync(codexPath, ["--version"], { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"] }));
  } catch {
    return null;
  }
  if (!local) return null;
  const cacheFile = path.join(nodeModules, ".cache", "kickoff", "codex-update.json");
  const latestUrl = install.latestUrl;
  const cache = await latestWithCache(cacheFile, now, install.id, async () => cliLatestOf(await fetchJson(latestUrl)));
  return { agent: "codex", local, latest: cache.latest, command: install.command, source: install.label, cache, cacheFile };
}

/**
 * agy は手元に入れた版でなく、Kickoff で確かめた版（TESTED_VERSION）と比べる（新しい agy の ACP のやり取りを確かめ直す合図）。
 * 最新の版は Homebrew の cask に聞く（ほかに聞く先がない）。上げるコマンドは手元の入れ方に合わせる（見つからなければ Homebrew）
 */
async function agyNotice(nodeModules, now, agyPath, tested) {
  if (!tested) return null;
  const brew = CLI_INSTALLS.agy.find((install) => install.latestUrl !== null);
  if (!brew?.latestUrl) return null;
  const latestUrl = brew.latestUrl;
  const command = (agyPath && cliInstallOf("agy", realPathOf(agyPath))?.command) || brew.command;
  const cacheFile = path.join(nodeModules, ".cache", "kickoff", "agy-update.json");
  const cache = await latestWithCache(cacheFile, now, null, async () => cliLatestOf(await fetchJson(latestUrl)));
  return { agent: "agy", local: tested, latest: cache.latest, command, source: brew.label, cache, cacheFile };
}

/** OpenAI の deprecations ページを 1 日 1 回読み、読めた行をそのまま覚える。取れないときは前の行を残す */
async function openaiDeprecationNotice(nodeModules, now, url) {
  if (!url) return null;
  const cacheFile = path.join(nodeModules, ".cache", "kickoff", "openai-deprecations.json");
  let cache = readJson(cacheFile) ?? {};
  if (needsDeprecationsFetch(cache, now, { checkEveryMs: CHECK_EVERY_MS, retryAfterFailMs: RETRY_AFTER_FAIL_MS })) {
    try {
      const parsed = parseDeprecationsPage(await fetchText(url));
      cache = { ...cache, checked_at: new Date(now).toISOString(), failed_at: null, unreadable: parsed.unreadable, rows: parsed.rows };
    } catch {
      cache = { ...cache, failed_at: new Date(now).toISOString() };
    }
    writeJson(cacheFile, cache);
  }
  return { cache, cacheFile };
}

/**
 * 新しい版と OpenAI 文字起こしモデルの停止日を確かめ、知らせる文（フックなら JSON、そうでなければ 1 行ずつつないだ文）を返す。知らせることがなければ null
 * @param {{ hook?: boolean, start?: string, now?: number, codexPath?: string | null, agyPath?: string | null, agyTested?: string | null, openaiModels?: readonly string[], deprecationsUrl?: string | null }} [options]
 */
export async function checkAgentUpdates({ hook = false, start = path.join(import.meta.dirname, ".."), now = Date.now(), codexPath = findCli("codex"), agyPath = findCli("agy"), agyTested = readAgyTestedVersion(start), openaiModels = DEFAULT_OPENAI_MODELS, deprecationsUrl = OPENAI_DEPRECATIONS_URL } = {}) {
  const nodeModules = findNodeModules(start);
  if (!nodeModules) return null;
  const cliNotices = [claudeNotice(nodeModules, now), codexNotice(nodeModules, now, codexPath), agyNotice(nodeModules, now, agyPath, agyTested)];
  const [found, dep] = await Promise.all([
    Promise.all(cliNotices.map((n) => n.catch(() => null))).then((list) => list.filter(Boolean)),
    openaiDeprecationNotice(nodeModules, now, deprecationsUrl).catch(() => null),
  ]);
  const dueCli = found.filter((n) => shouldNotify({ local: n.local, latest: n.latest, notified: n.cache.notified, now, hook }));
  const today = localDay(now);
  const dueDep = dep ? selectDeprecationNotices(dep.cache, openaiModels ?? [], { today, hook, dayOf: localDay }) : [];
  if (dueCli.length === 0 && dueDep.length === 0) return null;
  const formatDep = (item) => (item.kind === "unreadable" ? UNREADABLE_DEPRECATIONS_NOTICE : (hook ? deprecationHookContext : deprecationNoticeLine)(item.row, today));
  if (!hook) return [...dueCli.map((n) => noticeLine(n.agent, n.local, n.latest, n.command)), ...dueDep.map(formatDep)].join("\n");
  const nowIso = new Date(now).toISOString();
  for (const n of dueCli) writeJson(n.cacheFile, { ...n.cache, notified: { version: n.latest, at: nowIso } });
  if (dueDep.length > 0) {
    const notified = { ...(dep.cache.notified ?? {}) };
    for (const item of dueDep) notified[item.key] = nowIso;
    writeJson(dep.cacheFile, { ...dep.cache, notified });
  }
  return hookOutput([...dueCli.map((n) => hookContext(n.agent, n.local, n.latest, n.command, n.source)), ...dueDep.map(formatDep)]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const hook = process.argv.includes("--hook");
  const start = hook && process.env.CLAUDE_PROJECT_DIR ? process.env.CLAUDE_PROJECT_DIR : undefined;
  try {
    const out = await checkAgentUpdates({ hook, start });
    if (out) console.log(out);
  } catch {
    // 何があってもチャットを止めない
  }
  process.exit(0);
}
