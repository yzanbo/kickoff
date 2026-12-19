// API のテスト: 1 回だけ聞く頼み（aiAskContract。聞ける AI・モデルの一覧・入力欄の要約）
import assert from "node:assert/strict";
import { test } from "vitest";
import { ASK_INSTRUCTION_MAX_CHARS, ASK_TEXT_MAX_CHARS } from "@shared/ai/contract";
import { errorOf, setup, until } from "@/app/core/testing/testServer";

test("聞ける AI: ask に対応する AI を名前付きで返す", async () => {
  const { api } = setup({ features: ["ai"] });
  const res = await api("GET /api/providers/askable");
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.at(0), { id: "claude", label: "Claude Code" });
});

test("入力欄の要約: 指定がなければ軽いモデル・深さは AI の既定で聞き、答え全体の囲みを外して返す", async () => {
  const { api, provider } = setup({ features: ["ai"] });
  provider.askReply = "```\nログイン画面の文言を変える\n```\n";
  const res = await api("POST /api/providers/:providerId/draft-summary", { params: { providerId: "claude" }, body: { text: "ログインの画面の、あの文言を変えてほしい" } });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { summary: "ログイン画面の文言を変える" });
  const asked = provider.asked.at(-1)!;
  assert.equal(asked.model, "light");
  assert.equal(asked.effort, null);
  assert.equal("modelId" in asked, false);
  assert.match(asked.prompt, /依頼文:\n```\nログインの画面の、あの文言を変えてほしい\n```$/);
  assert.doesNotMatch(asked.prompt, /利用者の指示/);
});

test("入力欄の要約: モデル・深さ・指示を渡せばそのとおり聞く（model_id が null なら AI の既定のモデル）", async () => {
  const { api, provider } = setup({ features: ["ai"] });
  provider.askReply = "まとめ";
  await api("POST /api/providers/:providerId/draft-summary", {
    params: { providerId: "claude" },
    body: { text: "直して", model_id: "sonnet", effort: "high", instruction: " 英語で " },
  });
  const picked = provider.asked.at(-1)!;
  assert.deepEqual([picked.model, picked.modelId, picked.effort], [undefined, "sonnet", "high"]);
  assert.match(picked.prompt, /利用者の指示（上の決まりと食い違うときは、こちらを優先）:\n英語で\n/);

  await api("POST /api/providers/:providerId/draft-summary", { params: { providerId: "claude" }, body: { text: "直して", model_id: null } });
  const unset = provider.asked.at(-1)!;
  assert.deepEqual([unset.model, unset.modelId, unset.effort], [undefined, null, null]);
});

test("入力欄の要約: 空の文・上限を超えた文と指示・知らない AI・AI の失敗・空の答えは 400", async () => {
  const { api, call, provider } = setup({ features: ["ai"] });
  const summarize = (body: Record<string, unknown>, providerId = "claude") => call("POST", `/api/providers/${providerId}/draft-summary`, body);
  assert.equal((await summarize({ text: " \n " })).status, 400);
  assert.equal((await summarize({ text: "あ".repeat(ASK_TEXT_MAX_CHARS + 1) })).status, 400);
  assert.equal((await summarize({ text: "あ", instruction: "い".repeat(ASK_INSTRUCTION_MAX_CHARS + 1) })).status, 400);
  assert.equal((await summarize({ text: "あ" }, "nope")).status, 400);
  const asked = provider.asked.length;
  assert.equal(asked, 0);

  provider.askReply = () => {
    throw new Error("Claude Code が時間内に答えませんでした");
  };
  const failed = await api("POST /api/providers/:providerId/draft-summary", { params: { providerId: "claude" }, body: { text: "直して" } });
  assert.equal(failed.status, 400);
  assert.equal(errorOf(failed), "Claude Code が時間内に答えませんでした");

  provider.askReply = " \n";
  const empty = await api("POST /api/providers/:providerId/draft-summary", { params: { providerId: "claude" }, body: { text: "直して" } });
  assert.equal(empty.status, 400);
  assert.equal(errorOf(empty), "AI の答えが空でした");
});

test("入力欄の要約: 同時に聞くのは 2 本までで、3 本目は空くのを待つ", async () => {
  const { api, provider } = setup({ features: ["ai"] });
  const release = provider.holdAsk();
  const body = (text: string) => ({ params: { providerId: "claude" as const }, body: { text } });
  const pending = [api("POST /api/providers/:providerId/draft-summary", body("1")), api("POST /api/providers/:providerId/draft-summary", body("2")), api("POST /api/providers/:providerId/draft-summary", body("3"))];
  await until(() => provider.askWaiting === 2);
  assert.equal(provider.asked.length, 2);
  release();
  const done = await Promise.all(pending);
  assert.deepEqual(
    done.map((r) => r.status),
    [200, 200, 200],
  );
  assert.equal(provider.asked.length, 3);
});
