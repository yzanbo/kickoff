// AI の会話を消す命令の答えが、Kickoff の読み方（codex/removal.ts・gemini/removal.ts）と合っているかを確かめる（npm run probe:sessions -- codex | agy。数秒）。
// codex・agy を上げたときに流す。答えの文が変わると、消しすぎることはないが「消せない会話」がたまり続けるため。
// 一時フォルダに置いた作り物の会話だけを消す。Codex は CODEX_HOME、agy は HOME を一時フォルダに替え（--gemini-dir では会話の置き場が変わらない）、
// 替わらなかったときのために、本物の ~/.codex・~/.gemini への書き込みを砂場（sandbox-exec）で止める。ログインも使用枠も使わない。
// 本物の CLI を起動するので npm test・Git のフックには入れない。sandbox-exec は重ねられないので、砂場外で流す
//   終わりのコード: 0 = どれも合っている・1 = 答えが違う（removal.ts の読み方を直す）・2 = 動かせなかった
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { CodexProvider } from "./providers/codex/provider";
import { geminiProvider } from "./providers/gemini/provider";
import type { SessionRemoval, SessionRemoveResult } from "./providers/sessionRemoval";
import { StdioRpc, spawnStdio, type StdioSpawn } from "./providers/stdioRpc";
import { findExecutable, runCommand } from "@/foundation/core/system/exec";

const SANDBOX_EXEC = "/usr/bin/sandbox-exec";
const SOURCE = "01a29c00-0000-7000-8000-000000000001";
const OTHER = "01a29c00-0000-7000-8000-000000000002";
const TURN = "01a29c00-0000-7000-8000-0000000000aa";
const guards = { stillUnused: () => true, relativesInUse: () => false, saveLeftovers: () => {} };

const realDirs = [path.join(os.homedir(), ".codex"), path.join(os.homedir(), ".gemini")];
/** 本物の置き場に書かせない砂場の引数 */
const sandboxed = (command: string, args: string[]) => ["-p", `(version 1)(allow default)${realDirs.map((dir) => `(deny file-write* (subpath ${JSON.stringify(dir)}))`).join("")}`, command, ...args];

/** 見たこと・合っているときの答え・実際の答え */
type Check = [what: string, expected: string, actual: string];

const GONE = "消えた・もうない";
const said = (result: SessionRemoveResult) => (result.kind === "kept" ? `残した（${result.reason}）` : result.kind === "gone" ? GONE : "使われている");

/** Codex: 写した会話が残る間は断る → 写した会話を消す → 元を消す → もう一度頼むと「もうない」 */
async function probeCodex(home: string, executable: string): Promise<Check[]> {
  const codexHome = path.join(home, "codex");
  const dir = path.join(codexHome, "sessions", "2026", "01", "01");
  mkdirSync(dir, { recursive: true });
  const timestamp = "2026-01-01T00:00:00.000Z";
  const rows = [
    // 履歴を分けて持つ形（paginated）でないと、写した会話が元を参照せず、断られない
    { type: "session_meta", payload: { id: SOURCE, session_id: SOURCE, timestamp, cwd: home, originator: "kickoff-probe", cli_version: "0.179.0", source: "cli", model_provider: "openai", history_mode: "paginated" } },
    { type: "event_msg", payload: { type: "task_started", turn_id: TURN, root_turn_id: TURN, started_at: 1, model_context_window: 1000, collaboration_mode_kind: "default" } },
    { type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "確かめ" }] } },
    { type: "event_msg", payload: { type: "user_message", message: "確かめ", images: [], local_images: [], text_elements: [] } },
    { type: "event_msg", payload: { type: "task_complete", turn_id: TURN, last_agent_message: null } },
  ];
  writeFileSync(path.join(dir, `rollout-2026-01-01T00-00-00-${SOURCE}.jsonl`), rows.map((row, ordinal) => `${JSON.stringify({ timestamp, ordinal, ...row })}\n`).join(""));

  const env = { ...process.env, CODEX_HOME: codexHome };
  const spawn: StdioSpawn = (args, opts) => spawnStdio(SANDBOX_EXEC)(sandboxed(executable, args), opts);
  const rpc = new StdioRpc(spawn(["app-server"], { env, cwd: home }), () => {}, async () => null, undefined, { label: "Codex", provider: "codex" });
  let copy: string;
  try {
    const init = await rpc.request<{ codexHome?: string }>("initialize", { clientInfo: { name: "kickoff-probe", version: "0" }, capabilities: { experimentalApi: true } });
    if (!init.codexHome?.endsWith(codexHome)) throw new Error(`Codex の置き場が一時フォルダになりませんでした（${init.codexHome}）`);
    rpc.notify("initialized");
    copy = (await rpc.request<{ thread: { id: string } }>("thread/fork", { threadId: SOURCE })).thread.id;
  } finally {
    rpc.close();
    await rpc.exited(5000);
  }
  const { sessionRemoval } = new CodexProvider({ spawn, env });
  const before = String(await sessionRemoval.exists!(SOURCE));
  return [
    ["写した会話が残っている間の元の会話", "残した（referenced）", said(await sessionRemoval.remove(SOURCE, guards))],
    ["写した会話", GONE, said(await sessionRemoval.remove(copy, guards))],
    ["元の会話", GONE, said(await sessionRemoval.remove(SOURCE, guards))],
    ["もうない会話", GONE, said(await sessionRemoval.remove(SOURCE, guards))],
    ["ある会話がまだあるか", "true", before],
    ["もうない会話がまだあるか", "false", String(await sessionRemoval.exists!(SOURCE))],
  ];
}

/** agy: 会話を消すと本体と brain のフォルダがなくなる → もう一度頼むと「もうない」。ほかの会話は残る */
async function probeAgy(home: string): Promise<Check[]> {
  const agyDir = path.join(home, ".gemini", "antigravity-cli");
  const dbOf = (id: string) => path.join(agyDir, "conversations", `${id}.db`);
  const brainOf = (id: string) => path.join(agyDir, "brain", id);
  mkdirSync(path.dirname(dbOf(SOURCE)), { recursive: true });
  for (const id of [SOURCE, OTHER]) {
    const db = new DatabaseSync(dbOf(id));
    db.exec("CREATE TABLE steps (idx INTEGER PRIMARY KEY, step_payload BLOB)");
    db.close();
    mkdirSync(brainOf(id), { recursive: true });
    writeFileSync(path.join(brainOf(id), "plan.md"), "確かめ");
  }
  const removal: SessionRemoval = geminiProvider({ env: { ...process.env, HOME: home }, runCommand: (file, args, opts) => runCommand(SANDBOX_EXEC, sandboxed(file, args), opts) }).sessionRemoval!;
  const left = (id: string) => [existsSync(dbOf(id)) && "本体", existsSync(brainOf(id)) && "brain"].filter(Boolean).join("・") || "なし";
  return [
    ["会話", GONE, said(await removal.remove(SOURCE, guards))],
    ["会話の残り", "なし", left(SOURCE)],
    ["ほかの会話の残り", "本体・brain", left(OTHER)],
    ["もうない会話", GONE, said(await removal.remove(SOURCE, guards))],
  ];
}

const PROBES: Record<string, (home: string, executable: string) => Promise<Check[]>> = { codex: probeCodex, agy: probeAgy };
async function main(): Promise<number> {
  const targets = process.argv.slice(2);
  if (targets.some((target) => !PROBES[target])) {
    console.error("使い方: npm run probe:sessions -- [codex] [agy]（省けば両方）");
    return 2;
  }
  let exitCode = 0;
  for (const target of targets.length > 0 ? targets : Object.keys(PROBES)) {
    const executable = findExecutable([target]);
    const home = mkdtempSync(path.join(os.tmpdir(), "kickoff-probe-sessions-"));
    try {
      if (!executable) throw new Error(`${target} が見つかりません`);
      console.log(`${target} ${(await runCommand(executable, ["--version"])).trim()}`);
      for (const [what, expected, actual] of await PROBES[target](home, executable)) {
        const ok = expected === actual;
        console.log(`  ${ok ? "OK" : "NG"} ${what}: ${actual}${ok ? "" : `（期待: ${expected}）`}`);
        if (!ok) exitCode = Math.max(exitCode, 1);
      }
    } catch (e) {
      console.error(`  動かせませんでした: ${e instanceof Error ? e.message : String(e)}`);
      exitCode = 2;
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  }
  return exitCode;
}

void main().then((code) => process.exit(code));
