// 送るたびに指示に添えるタスクの文脈: タスクにつながったチャットに中身と使い方を添える（システムプロンプトには入れない）・つながっていなければ出さない・
// 手で圧縮する実行には添えない・確かめのまだ押されていないものと、押した結果を次の送信で 1 回だけ伝える（前に送ったときが分からなければ最近のもの）
import assert from "node:assert/strict";
import { test } from "vitest";
import { proposalIdOf } from "@shared/tasks/tools";
import { sendAndWait, untilIdle } from "@/features/chat/core/testing";
import { until } from "@/foundation/core/testing/until";
import { setup, watchTools } from "@/app/core/testing/testServer";

/** タスクの機能を組み立て、チャットに送る・ツールを呼ぶ形を返す */
function setupPrompt() {
  const t = setup({ features: ["tasks", "compact"] });
  const projectId = t.project.id;
  const tools = watchTools(t, t.mcpTools);
  const create = async (name: string) => (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).body.task.number as number;
  const link = (number: number, chatId: number) => t.api("POST /api/projects/:projectId/tasks/:number/chats", { params: { projectId, number }, body: { chat_id: chatId } });
  /** 新しいチャットで 1 回送って終わるまで待ち、チャットの ID を返す */
  const start = () => sendAndWait(t, { projectId, text: "x" });
  /** 続きを送って終わるまで待ち、その作業の指示に添えた文脈を返す（なければ空） */
  const send = async (chatId: number) => {
    await t.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "続き" } });
    await untilIdle(t, chatId);
    return t.provider.lastTurnContext ?? "";
  };
  /** いまの作業（最後に送ったチャット）のツールを呼ぶ */
  const call = (name: string, args: Record<string, unknown>) => tools.call(name, args);
  const accept = (id: number) => t.api("POST /api/projects/:projectId/task-proposals/:proposalId/accept", { params: { projectId, proposalId: id }, body: {} });
  return { ...t, projectId, create, link, start, send, call, accept };
}

test("タスクにつながったチャットには、送るたびに指示に添える文脈でタスクの中身・使い方を伝え（続きのセッションにも届くよう、システムプロンプトには入れない）、つながっていないチャット・手で圧縮する実行には添えない", async () => {
  const { api, projectId, provider, runner, create, link, start, send } = setupPrompt();
  const n = await create("設計");
  await api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number: n }, body: { text: "調べる" } });
  const chatId = await start();
  assert.equal(provider.lastTurnContext, null, "つながっていないチャットには出さない");

  await link(n, chatId);
  const context = await send(chatId);
  assert.match(
    context,
    /^Kickoff からのタスクの文脈（利用者の発言ではありません。送るたびに Kickoff が書き直します）:\nこのチャットは、Kickoff のタスク「0001 設計」（ツールパネルの「タスク」の 1 件）のチャット（このタスクに直につないだ）です。/,
  );
  assert.match(context, /- 状態: 検討中（実行のリストは確定前）\n- フォルダ（資料の置き場。中の資料は要るときに読む）: `.*0001_設計`/);
  assert.match(context, /  - \[ \] ID \d+: 調べる/);
  assert.match(context, /すぐ check_step でチェックを入れてください/);
  assert.ok(!provider.lastSystemPrompt.includes("0001 設計"), "システムプロンプトには入れない");

  // 手で圧縮する実行は圧縮の指示だけ。次の作業でまた添える
  assert.equal((await api("POST /api/chats/:chatId/compact", { params: { chatId } })).status, 200);
  await until(() => provider.prompts.at(-1) === "/compact" && !runner.isBusy(chatId));
  assert.equal(provider.lastTurnContext, null);
  assert.match(await send(chatId), /Kickoff のタスク「0001 設計」/);
});

test("確かめ: まだ押されていないものは毎回、押した結果は次の送信で 1 回だけ伝わる。前に送ったときが分からないチャットには最近のものを伝える", async () => {
  const { api, projectId, create, link, start, send, call, accept } = setupPrompt();
  const n = await create("設計");
  await api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number: n }, body: { text: "調べる" } });
  const chatId = await start();
  await link(n, chatId);
  await send(chatId);
  const id = proposalIdOf(await call("propose_task", { kind: "confirm_steps", number: n }))!;
  assert.match(await send(chatId), new RegExp(`- まだ押されていない確かめ（押すのは利用者）:\\n  - タスク 0001 の「実行待ちにする」（確かめ ID: ${id}）`));

  await accept(id);
  const told = await send(chatId);
  assert.match(told, new RegExp(`- 前に送ったあとの確かめの結果:\\n  - タスク 0001 の「実行待ちにする」（確かめ ID: ${id}）→ 利用者が押しました`));
  assert.match(told, /- 状態: 実行待ち（実行のリストは確定済み）/);
  assert.ok(!told.includes("まだ押されていない確かめ"));
  assert.ok(!(await send(chatId)).includes("確かめの結果"), "伝えたあとは出さない");

  // 同じタスクにあとからつないだチャットは、前に送ったときが分からないので最近のものを伝える
  const later = await start();
  await link(n, later);
  assert.match(await send(later), /- 最近の確かめの結果（前に伝えたものを含むことがあります）:\n  - タスク 0001 の「実行待ちにする」/);
});

test("タスクにつながっていないチャットにも、自分が出した確かめ（タスク候補）を伝える", async () => {
  const { api, projectId, start, send, call } = setupPrompt();
  await api("POST /api/projects/:projectId/candidates", { params: { projectId }, body: { title: "案" } });
  const chatId = await start();
  const id = proposalIdOf(await call("propose_task", { kind: "candidate_done", candidate_path: "案.md" }))!;
  const context = await send(chatId);
  assert.match(context, new RegExp(`送るたびに Kickoff が書き直します）:\\nこのチャットはどのタスクにもつながっていません。このチャットが出した Kickoff のタスクの確かめ:\\n- まだ押されていない確かめ（押すのは利用者）:\\n  - タスク候補「案\\.md」の「候補を完了にする」（確かめ ID: ${id}）`));
});
