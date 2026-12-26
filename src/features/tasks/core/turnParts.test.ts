// 指示に添えるタスクの文脈: タスクにつながったチャットに中身と使い方を添える（システムプロンプトには入れない）・つながっていなければ出さない・
// 前に届けた文と同じなら添えない（中身が変わった・圧縮・消去・止めた作業のあとは添え直す）・外れたら 1 回だけ伝える・手で圧縮する実行には添えない・
// 確かめのまだ押されていないものは中身に、押した結果は次の送信で 1 回だけ伝える（前に送ったときが分からなければ最近のもの）
import assert from "node:assert/strict";
import { test } from "vitest";
import { proposalIdOf } from "@shared/tasks/tools";
import { sendAndWait, untilIdle } from "@/features/chat/core/testing";
import { until } from "@/foundation/core/testing/until";
import { setup, watchTools } from "@/app/core/testing/testServer";
import { TASK_CONTEXT_GONE } from "./aiText";

/** タスクの機能を組み立て、チャットに送る・ツールを呼ぶ形を返す */
function setupPrompt() {
  const t = setup({ features: ["tasks", "compact"] });
  // 本物の AI と同じく、手で圧縮したら要約の記録を残す（圧縮のあとに文脈を添え直す目印）
  t.provider.emitCompactOnCompact = true;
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
  /** 手で圧縮して終わるまで待つ */
  const compact = async (chatId: number) => {
    assert.equal((await t.api("POST /api/chats/:chatId/compact", { params: { chatId } })).status, 200);
    await until(() => t.provider.prompts.at(-1) === "/compact" && !t.runner.isBusy(chatId));
  };
  /** 調べるステップのあるタスク「設計」と、それにつないだチャット（1 回送ったもの） */
  const linkedChat = async () => {
    const n = await create("設計");
    await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number: n }, body: { text: "調べる" } });
    const chatId = await start();
    await link(n, chatId);
    return { n, chatId };
  };
  return { ...t, projectId, create, link, start, send, call, accept, compact, linkedChat };
}

test("タスクにつながったチャットには、指示に添える文脈でタスクの中身・使い方を伝え（続きのセッションにも届くよう、システムプロンプトには入れない）、つながっていないチャット・手で圧縮する実行には添えない", async () => {
  const { api, projectId, provider, runner, create, link, start, send } = setupPrompt();
  const n = await create("設計");
  await api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number: n }, body: { text: "調べる" } });
  const chatId = await start();
  assert.equal(provider.lastTurnContext, null, "つながっていないチャットには出さない");

  await link(n, chatId);
  const context = await send(chatId);
  assert.match(
    context,
    /^Kickoff からのタスクの文脈（利用者の発言ではありません。変わったときだけ Kickoff が添え直します。添えていない回は、最後に添えたものがいまの中身です）:\nこのチャットは、Kickoff のタスク「0001 設計」（ツールパネルの「タスク」の 1 件）のチャット（このタスクに直につないだ）です。/,
  );
  assert.match(context, /- 状態: 仕様作成\n- フォルダ（資料の置き場。中の資料は要るときに読む。「_spec」が仕様書・「_design」が設計・「_spec-reviews」が仕様レビュー・「_impl-reviews」が実装後レビュー。ほかは利用者の資料）: `.*0001_設計`/);
  assert.match(context, /  - \[ \] ID \d+: 調べる/);
  assert.match(context, /すぐ check_step でチェックを入れてください/);
  assert.ok(!provider.lastSystemPrompt.includes("0001 設計"), "システムプロンプトには入れない");

  // 手で圧縮する実行は圧縮の指示だけ。次の作業でまた添える
  assert.equal((await api("POST /api/chats/:chatId/compact", { params: { chatId } })).status, 200);
  await until(() => provider.prompts.at(-1) === "/compact" && !runner.isBusy(chatId));
  assert.equal(provider.lastTurnContext, null);
  assert.match(await send(chatId), /Kickoff のタスク「0001 設計」/);
});

test("同じタスクで 3 回送ると 2 回目から添えない。中身が変わったら添え直し、圧縮・消去の記録のあとも添え直す", async () => {
  const { api, projectId, send, compact, linkedChat } = setupPrompt();
  const { n, chatId } = await linkedChat();
  assert.match(await send(chatId), /Kickoff のタスク「0001 設計」/);
  assert.equal(await send(chatId), "");
  assert.equal(await send(chatId), "");

  await api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number: n }, body: { text: "作る" } });
  assert.match(await send(chatId), / {2}- \[ \] ID \d+: 作る/);
  assert.equal(await send(chatId), "");

  await compact(chatId);
  assert.match(await send(chatId), /Kickoff のタスク「0001 設計」/);
  assert.equal(await send(chatId), "");

  // 消去すると新しいセッションになる
  assert.equal((await api("POST /api/chats/:chatId/clear", { params: { chatId } })).status, 200);
  assert.match(await send(chatId), /Kickoff のタスク「0001 設計」/);
});

test("タスクから外したら、前に添えた文脈を使わないよう 1 回だけ伝える", async () => {
  const { api, projectId, send, linkedChat } = setupPrompt();
  const { n, chatId } = await linkedChat();
  assert.match(await send(chatId), /Kickoff のタスク「0001 設計」/);
  await api("DELETE /api/projects/:projectId/tasks/:number/chats/:chatId", { params: { projectId, number: n, chatId } });
  assert.equal(await send(chatId), TASK_CONTEXT_GONE);
  assert.equal(await send(chatId), "");
});

test("止めた作業で添えた確かめの結果と変わった中身は、次の送信でもう一度添える（最後まで終わってから伝えたと覚える）", async () => {
  const { api, projectId, provider, runner, send, call, accept, linkedChat } = setupPrompt();
  const { n, chatId } = await linkedChat();
  await api("POST /api/projects/:projectId/candidates", { params: { projectId }, body: { title: "案" } });
  await send(chatId);
  const id = proposalIdOf(await call("propose_task", { kind: "candidate_done", candidate_path: "案.md" }))!;
  await send(chatId);
  await accept(id);
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "impl_waiting", via: "menu" } });

  const release = provider.hold();
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "止める" } });
  await until(() => provider.lastTurnContext?.includes("→ 利用者が押しました") ?? false);
  await api("POST /api/chats/:chatId/cancel", { params: { chatId } });
  await until(() => !runner.isBusy(chatId));
  release();

  const again = await send(chatId);
  assert.match(again, new RegExp(`- 前に送ったあとの確かめの結果:\\n {2}- タスク候補「案\\.md」の「候補を完了にする」（確かめ ID: ${id}）→ 利用者が押しました`));
  assert.match(again, /- 状態: 実装待ち\n/);
  assert.equal(await send(chatId), "");
});

test("確かめ: まだ押されていないものは毎回、押した結果は次の送信で 1 回だけ伝わる。前に送ったときが分からないチャットには最近のものを伝える", async () => {
  const { api, projectId, create, link, start, send, call, accept } = setupPrompt();
  const a = await create("前");
  const n = await create("設計");
  await api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number: n }, body: { text: "調べる" } });
  const chatId = await start();
  await link(n, chatId);
  await send(chatId);
  // ほかのタスクにつないだチャットが、このタスクへのつなぎ替えの確かめを出す（つながったチャットには、このタスクの確かめとして伝わる）
  const other = await start();
  await link(a, other);
  await send(other);
  const id = proposalIdOf(await call("propose_task", { kind: "relink_chat", number: n }))!;
  assert.match(await send(chatId), new RegExp(`- まだ押されていない確かめ（押すのは利用者）:\\n  - タスク 0002 の「つなぎ替える」（確かめ ID: ${id}）`));

  await accept(id);
  const told = await send(chatId);
  assert.match(told, new RegExp(`- 前に送ったあとの確かめの結果:\\n  - タスク 0002 の「つなぎ替える」（確かめ ID: ${id}）→ 利用者が押しました`));
  assert.ok(!told.includes("まだ押されていない確かめ"));
  assert.ok(!(await send(chatId)).includes("確かめの結果"), "伝えたあとは出さない");

  // 同じタスクにあとからつないだチャットは、前に送ったときが分からないので最近のものを伝える
  const later = await start();
  await link(n, later);
  assert.match(await send(later), /- 最近の確かめの結果（前に伝えたものを含むことがあります）:\n  - タスク 0002 の「つなぎ替える」/);
});

test("タスクにつながっていないチャットにも、自分が出した確かめ（タスク候補）を伝える", async () => {
  const { api, projectId, start, send, call } = setupPrompt();
  await api("POST /api/projects/:projectId/candidates", { params: { projectId }, body: { title: "案" } });
  const chatId = await start();
  const id = proposalIdOf(await call("propose_task", { kind: "candidate_done", candidate_path: "案.md" }))!;
  const context = await send(chatId);
  assert.match(context, new RegExp(`最後に添えたものがいまの中身です）:\\nこのチャットはどのタスクにもつながっていません。このチャットが出した Kickoff のタスクの確かめ:\\n- まだ押されていない確かめ（押すのは利用者）:\\n  - タスク候補「案\\.md」の「候補を完了にする」（確かめ ID: ${id}）`));
});
