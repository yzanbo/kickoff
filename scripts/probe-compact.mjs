// 同梱の Claude Code の自動圧縮が、共有の決まり（src/shared/ai/autoCompact.ts）どおりの位置で始まるかを確かめる（npm run probe:compact。1 分ほど）。
// Claude Agent SDK を上げたときに流す。この Mac の中だけの模擬 API につなぐので、使用枠もログインも使わず、利用者の ~/.claude も読まない。
// 本物のバイナリを起動するので npm test・Git のフックには入れない。
//   終わりのコード: 0 = 決まりどおり・1 = 余白かモデルの名前が決まりと違う（autoCompact.ts の定数か、claude/turnTracker.ts の名前の引き方を直す）・2 = 動かせなかった
//   既定の枠と、40 万トークンを超えて再開した会話の枠は、Claude Code の側の都合で変わる（Kickoff は実測で追う）ので、値を出すだけにする
// 本番の既定の枠は最初の返答が届くまで決まらず（claude/internals.ts の nextCompactWindow）、模擬では初めから決まっている。SDK を上げたら、開発版で上限が「既定」の
// 1M のモデルのチャットに 1 回送り、メーターの線が 1M の手前（約 967k）でなく、実際に圧縮が始まる約 367k に出ることも見る
// ほかの AI は、始まる位置を模擬では確かめられない。上限を 100k にしたチャットを開発版で圧縮まで動かし、次と比べる:
//   Codex・Copilot … 記録（chat_events）の compact の pre_tokens と、メーターの線の位置
//   agy            … 自動の圧縮を知らせないので、メーターの使用量が落ちた所
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { autoCompactChoiceAt } from "../src/shared/ai/autoCompact.ts";

const MODEL_1M = "claude-opus-5-5";
const MODEL_200K = "claude-haiku-4-5";
/** 1 つの確かめの待ち時間（ミリ秒） */
const CASE_TIMEOUT_MS = 40_000;

/** 応答の usage に書く入力の量（会話の長さの見せかけ） */
let inputTokens = 1_000;

/** Messages API の、文だけの応答（SSE） */
function streamReply(res, model) {
  const usage = { input_tokens: inputTokens, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 1 };
  const events = [
    { type: "message_start", message: { id: "msg_probe", type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage } },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "ok" } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } },
    { type: "message_stop" },
  ];
  res.writeHead(200, { "content-type": "text/event-stream" });
  for (const event of events) res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  res.end();
}

function startMockApi() {
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const pathname = new URL(req.url, "http://localhost").pathname;
    if (req.method === "POST" && pathname === "/v1/messages") return streamReply(res, JSON.parse(body).model);
    res.writeHead(pathname === "/v1/messages/count_tokens" ? 200 : 404, { "content-type": "application/json" });
    res.end(JSON.stringify(pathname === "/v1/messages/count_tokens" ? { input_tokens: inputTokens } : { type: "error", error: { type: "not_found_error", message: "probe" } }));
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

const home = mkdtempSync(path.join(os.tmpdir(), "kickoff-probe-compact-"));
const cwd = path.join(home, "work");
mkdirSync(cwd);
const server = await startMockApi();
const env = {
  PATH: process.env.PATH,
  TMPDIR: process.env.TMPDIR,
  HOME: home,
  CLAUDE_CONFIG_DIR: path.join(home, "claude"),
  ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}`,
  ANTHROPIC_API_KEY: "probe",
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
};

/** 1 回送り、Kickoff と同じ時（init のあと）に読んだ枠・位置と、結果の modelUsage のモデルの名前を返す */
async function measure({ model, window = null, resume, tokens = 1_000 }) {
  inputTokens = tokens;
  const abortController = new AbortController();
  const timer = setTimeout(() => abortController.abort(), CASE_TIMEOUT_MS);
  // 読み終えるまで入力を閉じない（閉じると、答える前に Claude Code が終わる）
  let close;
  const closed = new Promise((resolve) => (close = resolve));
  async function* prompt() {
    yield { type: "user", message: { role: "user", content: "ok とだけ答えて" }, parent_tool_use_id: null };
    await closed;
  }
  try {
    const q = query({ prompt: prompt(), options: { cwd, env, model, resume, abortController, settingSources: [], ...(window ? { settings: { autoCompactWindow: window } } : {}) } });
    let usage = null;
    for await (const msg of q) {
      // 結果を待つ間に読みが失敗しても落ちないよう、失敗もここで受けておく（下で投げ直す）
      if (msg.type === "system" && msg.subtype === "init") usage = q.getContextUsage({ detail: "summary" }).then((read) => ({ read }), (error) => ({ error }));
      if (msg.type !== "result") continue;
      const { read, error } = (await usage) ?? { error: new Error("init が届きませんでした") };
      if (error) throw error;
      close();
      return { sessionId: msg.session_id, window: read.rawMaxTokens, at: read.autoCompactThreshold, enabled: read.isAutoCompactEnabled, model: read.model, resultModels: Object.keys(msg.modelUsage) };
    }
    throw new Error("結果が届かないまま終わりました");
  } finally {
    clearTimeout(timer);
    close();
  }
}

const problems = [];
const show = (label, m) => console.log(`${label}: 枠 ${m.window?.toLocaleString()}・圧縮 ${m.at?.toLocaleString()}（${m.model}）`);
/** 枠・位置・名前が共有の決まりどおりか */
function check(label, m, limit, picked) {
  show(label, m);
  const window = Math.min(picked, limit);
  const at = autoCompactChoiceAt("claude", picked, limit);
  if (!m.enabled || m.window !== window || m.at !== at) problems.push(`${label}: 枠 ${window.toLocaleString()}・圧縮 ${at.toLocaleString()} のはず`);
}

let exitCode = 0;
try {
  const [fresh, picked, capped] = await Promise.all([measure({ model: MODEL_1M }), measure({ model: MODEL_1M, window: 300_000 }), measure({ model: MODEL_200K, window: 1_000_000 })]);
  show("1M のモデルの既定", fresh);
  check("1M のモデルに 300k を指定", picked, 1_000_000, 300_000);
  check("200k のモデルに 1M を指定", capped, 200_000, 1_000_000);
  const long = await measure({ model: MODEL_1M, tokens: 420_000 });
  show("420k まで使った会話を再開（既定）", await measure({ model: MODEL_1M, resume: long.sessionId, tokens: 420_000 }));
  for (const m of [fresh, picked, capped]) {
    if (!m.resultModels.includes(m.model)) problems.push(`モデルの名前がそろわない: getContextUsage は ${m.model}、結果の modelUsage は ${m.resultModels.join("・")}`);
  }
  for (const problem of problems) console.error(`✗ ${problem}`);
  if (problems.length === 0) console.log("✓ 圧縮の位置とモデルの名前は、共有の決まりどおり");
  exitCode = problems.length === 0 ? 0 : 1;
} catch (e) {
  console.error(`確かめられませんでした: ${e instanceof Error ? e.message : e}`);
  exitCode = 2;
} finally {
  server.closeAllConnections();
  server.close();
  rmSync(home, { recursive: true, force: true });
}
process.exit(exitCode);
