// AI のツール: GitHub の PR・Issue の紐づけ（edit_task の add_github・remove_github。URL と連携先の「#番号」・重複と ID の確かめ・記録は AI）と、
// read_task と指示に添えるタスクの文脈の状態（理由は read_task だけ・GitHub に聞くのは紐づけのあるタスクにつないだチャットだけ）。
// GitHub の答えは ghFake（連携先は o/r）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskDetail } from "@shared/tasks/types";
import { sendAndWait, untilIdle } from "@/features/chat/core/testing";
import { setup, watchTools } from "@/app/core/testing/testServer";

const merged = { __typename: "PullRequest", number: 42, title: "直す", state: "MERGED", url: "https://github.com/o/r/pull/42", isDraft: false, headRefName: "fix/a", baseRefName: "main", headRepositoryOwner: { login: "o" } };
const issue = { __typename: "Issue", number: 45, title: "落ちる", state: "OPEN", url: "https://github.com/o/r/issues/45", stateReason: null };

/** GitHub とタスクの機能を組み立て、チャットから AI のツールを呼ぶ形を返す（GitHub にあるのは o/r の 42 と 45 だけ） */
function setupGitHubTools() {
  const t = setup({ features: ["github", "tasks"] });
  const projectId = t.project.id;
  const tools = watchTools(t, t.mcpTools);
  t.ghFake.graphql = () => ({ r0: { n42: merged, n45: issue } });
  const create = async (name: string) => (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).body.task.number as number;
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  const addLink = (number: number, url: string) => t.api("POST /api/projects/:projectId/tasks/:number/github-links", { params: { projectId, number }, body: { url } });
  /** 新しいチャットで 1 回送り、その作業のツール（呼ぶのはそのチャットから） */
  const chatWithTools = async () => {
    const chatId = await sendAndWait(t, { projectId, text: "x" });
    const servers = tools.lastTools();
    return { chatId, call: (name: string, args: Record<string, unknown> = {}) => tools.call(name, args, servers) };
  };
  /** 続きを送って終わるまで待ち、その作業の指示に添えた文脈を返す（なければ空） */
  const send = async (chatId: number) => {
    await t.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "続き" } });
    await untilIdle(t, chatId);
    return t.provider.lastTurnContext ?? "";
  };
  return { ...t, projectId, create, detail, addLink, chatWithTools, send };
}

test("edit_task の add_github: URL か連携先の「#番号」で紐づけ（番号は GitHub の答えで PR か Issue かを決める）、結果に状態を添える。同じものは断り、remove_github は ID で外す", async () => {
  const { create, detail, chatWithTools, ghFake } = setupGitHubTools();
  const n = await create("直す");
  const { call } = await chatWithTools();

  assert.equal(
    await call("edit_task", { kind: "add_github", number: n, url: "https://github.com/o/r/pull/42/files" }),
    "タスク 0001「直す」に GitHub の PR・Issue を紐づけました: ID 1 PR o/r#42「直す」: マージ済み・fix/a → main",
  );
  const asked = ghFake.calls.length;
  assert.equal(await call("edit_task", { kind: "add_github", number: n, url: "#45" }), "タスク 0001「直す」に GitHub の PR・Issue を紐づけました: ID 2 Issue o/r#45「落ちる」: 開いている");
  // 番号は連携先で 1 回だけ聞く（紐づけたあとに聞き直さない）
  assert.equal(ghFake.calls.length, asked + 1);
  const d = await detail(n);
  assert.deepEqual(
    d.github_links.map((l) => [l.id, l.kind, l.url]),
    [
      [1, "pr", "https://github.com/o/r/pull/42"],
      [2, "issue", "https://github.com/o/r/issues/45"],
    ],
  );
  assert.deepEqual(
    d.events.flatMap((e) => (e.detail.kind.startsWith("github") ? [`${e.actor}:${e.detail.kind}`] : [])),
    ["ai:github_link_added", "ai:github_link_added"],
  );

  // 承認を聞く前に断るもの
  await assert.rejects(call("edit_task", { kind: "add_github", number: n, url: "https://github.com/O/R/pull/42" }), /既にこのタスクに紐づけられています（PR o\/r#42）/);
  await assert.rejects(call("edit_task", { kind: "add_github", number: n, url: "#99" }), /連携先 o\/r の #99 は GitHub で見つからないか、このアカウントでは見られません/);
  await assert.rejects(call("edit_task", { kind: "add_github", number: n, url: "https://example.com/o/r/pull/1" }), /対象外のホストです/);
  await assert.rejects(call("edit_task", { kind: "add_github", number: n }), /kind: add_github には url が要ります/);

  assert.equal(await call("edit_task", { kind: "remove_github", number: n, github_link_id: 1 }), "タスク 0001「直す」から GitHub の紐づけ ID 1（PR o/r#42）を外しました。");
  await assert.rejects(call("edit_task", { kind: "remove_github", number: n, github_link_id: 1 }), /GitHub の紐づけ ID 1 はありません（read_task で ID を確かめてください）/);
  assert.deepEqual((await detail(n)).github_links.map((l) => l.id), [2]);
  assert.equal((await detail(n)).events.at(-1)?.actor, "ai");
});

test("read_task と指示に添えるタスクの文脈に、紐づけの ID と状態を出す（理由は read_task だけ）。GitHub に聞くのは紐づけのあるタスクにつないだチャットだけ", async () => {
  const { create, addLink, chatWithTools, send, ghFake } = setupGitHubTools();
  const n = await create("直す");
  await addLink(n, "https://github.com/o/r/pull/42");
  await addLink(n, "https://github.com/o/r/pull/99");
  // つないでいないチャットは聞かない
  const { chatId, call } = await chatWithTools();
  assert.equal(ghFake.calls.length, 0);

  const text = await call("read_task", { number: n });
  assert.ok(
    text.includes("- GitHub:\n  - ID 1 PR o/r#42「直す」: マージ済み・fix/a → main\n  - ID 2 PR o/r#99: 状態を取れません（GitHub で見つからないか、このアカウントでは見られません）\n"),
    text,
  );

  await call("link_chat", { number: n });
  const context = await send(chatId);
  assert.ok(context.includes("- GitHub:\n  - ID 1 PR o/r#42「直す」: マージ済み・fix/a → main\n  - ID 2 PR o/r#99: 状態を取れません\n"), context);
  assert.match(context, /このタスクの作業で PR・Issue を作ったら、聞かずに edit_task の add_github/);
  assert.equal(ghFake.calls.length, 2);
});
