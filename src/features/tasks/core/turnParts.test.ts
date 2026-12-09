// 送るたびの AI への指示の「タスク」の節: タスクにつながったチャットに中身と使い方を足す（ノートの節の後ろ）・つながっていなければ出さない・
// 確かめのまだ押されていないものと、押した結果を次の送信で 1 回だけ伝える（前に送ったときが分からなければ最近のもの）
import assert from "node:assert/strict";
import { test } from "vitest";
import { proposalIdOf } from "@shared/tasks/tools";
import { sendAndWait, untilIdle } from "@/features/chat/core/testing";
import { setup, watchTools } from "@/app/core/testing/testServer";

/** タスクの機能を組み立て、チャットに送る・ツールを呼ぶ形を返す */
function setupPrompt() {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const tools = watchTools(t, t.mcpTools);
  const create = async (name: string) => (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).body.task.number as number;
  const link = (number: number, chatId: number) => t.api("POST /api/projects/:projectId/tasks/:number/chats", { params: { projectId, number }, body: { chat_id: chatId } });
  /** 新しいチャットで 1 回送って終わるまで待ち、チャットの ID を返す */
  const start = () => sendAndWait(t, { projectId, text: "x" });
  /** 続きを送って終わるまで待ち、その作業のシステムプロンプトを返す */
  const send = async (chatId: number) => {
    await t.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "続き" } });
    await untilIdle(t, chatId);
    return t.provider.lastSystemPrompt;
  };
  /** いまの作業（最後に送ったチャット）のツールを呼ぶ */
  const call = (name: string, args: Record<string, unknown>) => tools.call(name, args);
  const accept = (id: number) => t.api("POST /api/projects/:projectId/task-proposals/:proposalId/accept", { params: { projectId, proposalId: id }, body: {} });
  return { ...t, projectId, create, link, start, send, call, accept };
}

test("タスクにつながったチャットには、ノートの節の後ろに「タスク」の節（中身・使い方）を足し、つながっていないチャットには出さない", async () => {
  const { api, projectId, provider, create, link, start, send } = setupPrompt();
  const n = await create("設計");
  await api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number: n }, body: { text: "調べる" } });
  const chatId = await start();
  assert.ok(!provider.lastSystemPrompt.includes("## タスク"), "つながっていないチャットには出さない");

  await link(n, chatId);
  const prompt = await send(chatId);
  assert.ok(prompt.indexOf("## ノート") < prompt.indexOf("## タスク"), "ノートの節の後ろ");
  assert.match(prompt, /## タスク\nこのチャットは、Kickoff のタスク「0001 設計」（ツールパネルの「タスク」の 1 件）のチャット（このタスクに直につないだ）です。/);
  assert.match(prompt, /- 状態: 検討中（ステップは確定前）\n- フォルダ（資料の置き場。中の資料は要るときに読む）: `.*0001_設計`/);
  assert.match(prompt, /  - \[ \] ID \d+: 調べる/);
  assert.match(prompt, /すぐ check_step でチェックを入れてください/);
});

test("確かめ: まだ押されていないものは毎回、押した結果は次の送信で 1 回だけ伝わる。前に送ったときが分からないチャットには最近のものを伝える", async () => {
  const { api, projectId, create, link, start, send, call, accept } = setupPrompt();
  const n = await create("設計");
  await api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number: n }, body: { text: "調べる" } });
  const chatId = await start();
  await link(n, chatId);
  await send(chatId);
  const id = proposalIdOf(await call("propose_task", { kind: "confirm_steps", number: n }))!;
  assert.match(await send(chatId), new RegExp(`- まだ押されていない確かめ（押すのは利用者）:\\n  - タスク 0001 の「タスク化する」（確かめ ID: ${id}）`));

  await accept(id);
  const told = await send(chatId);
  assert.match(told, new RegExp(`- 前に送ったあとの確かめの結果:\\n  - タスク 0001 の「タスク化する」（確かめ ID: ${id}）→ 利用者が押しました`));
  assert.match(told, /- 状態: 実行待ち（ステップは確定済み）/);
  assert.ok(!told.includes("まだ押されていない確かめ"));
  assert.ok(!(await send(chatId)).includes("確かめの結果"), "伝えたあとは出さない");

  // 同じタスクにあとからつないだチャットは、前に送ったときが分からないので最近のものを伝える
  const later = await start();
  await link(n, later);
  assert.match(await send(later), /- 最近の確かめの結果（前に伝えたものを含むことがあります）:\n  - タスク 0001 の「タスク化する」/);
});

test("タスクにつながっていないチャットにも、自分が出した確かめ（受け箱の候補）を伝える", async () => {
  const { api, projectId, start, send, call } = setupPrompt();
  await api("POST /api/projects/:projectId/inbox", { params: { projectId }, body: { title: "案" } });
  const chatId = await start();
  const id = proposalIdOf(await call("propose_task", { kind: "inbox_done", inbox_path: "案.md" }))!;
  const prompt = await send(chatId);
  assert.match(prompt, new RegExp(`## タスク\\nこのチャットはどのタスクにもつながっていません。このチャットが出した Kickoff のタスクの確かめ:\\n- まだ押されていない確かめ（押すのは利用者）:\\n  - 受け箱の候補「案\\.md」の「候補を済にする」（確かめ ID: ${id}）`));
});
