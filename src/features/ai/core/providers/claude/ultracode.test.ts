// Claude Code への ultracode の渡し方と、効かなかったときの知らせを、偽の SDK で確かめる
import assert from "node:assert/strict";
import { test } from "vitest";
import { fakeClaudeSdk } from "@/features/ai/core/testing/fakeClaudeSdk";
import { recorder, turnParams } from "@/features/ai/core/providers/testing/contract";
import type { ProviderTurnParams } from "@/features/ai/core/providers/types";
import { settle } from "@shared/foundation/testing/async";
import { ClaudeProvider } from "./provider";

const ON = { size: null, support: "supported" } as const;
const INIT = { type: "system", subtype: "init", model: "claude-test", permissionMode: "default" } as const;

/** 1 回動かし、SDK に渡した options と、残したお知らせと、設定を読んだ回数を返す（applied は getSettings の答え） */
async function run(patch: Partial<ProviderTurnParams>, applied: Record<string, unknown> | null = { ultracode: true }) {
  const fake = fakeClaudeSdk();
  fake.onQuery = async (q) => {
    q.appliedSettings = applied;
    // init は作業の途中にもう一度届くことがある
    q.emit(INIT);
    q.emit(INIT);
    await settle();
    q.finish();
  };
  const rec = recorder();
  const result = await new ClaudeProvider({ sdk: fake.sdk, executable: "claude" }).run(turnParams(patch), rec.cb, new AbortController().signal);
  assert.equal(result.status, "completed");
  const [q] = fake.queries;
  return { options: q.options, reads: q.settingsReads, notices: rec.events.flatMap((e) => (e.type === "notice" ? [e.message] : [])) };
}

test("ultracode はオフでもいつも渡し、規模はオンのときに選んだ値だけを渡す。始める承認を省くのも効かせる作業だけ", async () => {
  const off = await run({ ultracode: null });
  assert.deepEqual(off.options.settings, { ultracode: false });
  assert.ok(!off.options.allowedTools?.includes("Workflow"));
  assert.equal(off.reads, 0);

  const on = await run({ ultracode: ON });
  assert.deepEqual(on.options.settings, { ultracode: true });
  assert.ok(on.options.allowedTools?.includes("Workflow"));
  assert.deepEqual((await run({ ultracode: { size: "large", support: "unknown" } })).options.settings, { ultracode: true, workflowSizeGuideline: "large" });
});

test("効いていなければ、作業の始めに 1 回だけ知らせる。モデルが対応しているか分からないときは理由を決めつけない", async () => {
  const notActive = { ultracode: false, ultracodeRequested: true, ultracodeAvailable: false };
  const known = await run({ ultracode: ON }, notActive);
  assert.deepEqual([known.notices, known.reads], [["ultracode は使われていません（ワークフローが無効になっています）"], 1]);
  assert.deepEqual((await run({ ultracode: { size: null, support: "unknown" } }, notActive)).notices, ["ultracode は使われていません（このモデルが対応していないか、ワークフローが無効です）"]);
});

test("効いている・読めない・形が違うときは、何も知らせずに作業を続ける", async () => {
  for (const applied of [{ ultracode: true }, null, {}, { ultracode: "off" }]) assert.deepEqual((await run({ ultracode: ON }, applied)).notices, [], JSON.stringify(applied));
});

test("圧縮だけの実行と / のコマンドの指示では読まない。パスで始まる指示では読む", async () => {
  const notActive = { ultracode: false };
  for (const patch of [{ prompt: "/compact", compact: true }, { prompt: "/context" }, { prompt: " /my:skill やって" }]) assert.equal((await run({ ultracode: ON, ...patch }, notActive)).reads, 0, patch.prompt);
  assert.equal((await run({ ultracode: ON, prompt: "/Users/me/a.ts を直して" }, notActive)).notices.length, 1);
});

test("使えるかは、メッセージを送らないセッションを選んでいるモデルで開いて聞く。信頼していない作業場所の設定は読まない", async () => {
  const fake = fakeClaudeSdk();
  fake.onQuery = (q) => void (q.appliedSettings = { ultracodeAvailable: false });
  const provider = new ClaudeProvider({ sdk: fake.sdk, executable: "claude" });
  assert.equal(await provider.ultracodeAvailable("/work", { workplace: true, stoppedMcps: [] }, "opus"), false);
  assert.equal(await provider.ultracodeAvailable("/work", { workplace: false, stoppedMcps: [] }, null), false);
  assert.deepEqual(fake.queries.map((q) => [q.options.model, q.options.cwd === "/work", q.options.settingSources, q.closed]), [["opus", true, ["user", "project", "local"], true], [undefined, false, ["user"], true]]);
});
