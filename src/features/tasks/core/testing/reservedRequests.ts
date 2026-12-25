// 頼むボタンの予約（作業場所を移してから頼む）の API のテストの準備: ステップのあるタスク・作業中のチャット・止まって待つ予約を作る
import assert from "node:assert/strict";
import type { NewTaskChatBody, StartTaskChatBody, TaskPatch } from "@shared/tasks/types";
import { untilIdle } from "@/features/chat/core/testing";
import { setup, until } from "@/app/core/testing/testServer";
import { gitRepo } from "@/foundation/core/testing/gitRepo";

/** 用意や再開を待つ上限（ワークツリーを作るので、ふつうの待ちより長い） */
export const SLOW = 20_000;
export const move = (branch: string): NonNullable<StartTaskChatBody["move"]> => ({ to: { kind: "new", branch, base: null }, carry: false });

export async function prepareReserved(options: Pick<NonNullable<Parameters<typeof setup>[0]>, "fakes" | "dbFile"> = {}) {
  const t = setup({ features: ["tasks", "worktrees", "queue"], ...options });
  gitRepo({ dir: t.project.repo_path, files: { "a.txt": "a\n" } });
  const projectId = t.project.id;
  const of = (number: number) => ({ projectId, number });
  const detail = async (number = 1) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: of(number) })).body;
  const patch = (number: number, body: TaskPatch) => t.api("PATCH /api/projects/:projectId/tasks/:number", { params: of(number), body });
  const startChat = (number: number, body: StartTaskChatBody) => t.api("POST /api/projects/:projectId/tasks/:number/start-chat", { params: of(number), body });
  const newChat = (number: number, body: NewTaskChatBody) => t.api("POST /api/projects/:projectId/tasks/:number/new-chat", { params: of(number), body });
  const link = (number: number, chatId: number, relink = false) => t.api("POST /api/projects/:projectId/tasks/:number/chats", { params: of(number), body: { chat_id: chatId, relink } });
  const unlink = (number: number, chatId: number) => t.api("DELETE /api/projects/:projectId/tasks/:number/chats/:chatId", { params: { projectId, number, chatId } });
  /** ステップを 1 つ書いて実装待ちにしたタスク */
  const waiting = async (number: number) => {
    await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: `作業${number}` } });
    await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params: of(number), body: { text: "作る" } });
    assert.equal((await patch(number, { state: "impl_waiting", via: "menu" })).status, 200);
  };
  const chat = (title: string) => t.store.chats.create({ project_id: projectId, provider: "claude", title, status: "completed" }).id;
  const send = (chatId: number, text: string) => t.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text } });
  /** 作業中にする（release で終える） */
  const busy = async (chatId: number, text = "先の作業") => {
    const release = t.provider.hold();
    await send(chatId, text);
    await until(() => t.provider.prompts.at(-1) === text);
    return release;
  };
  const row = (chatId: number) => t.runner.reservationOf(chatId);
  const cancel = (chatId: number) => t.api("POST /api/chats/:chatId/reservation/cancel", { params: { chatId }, body: { id: row(chatId)?.id ?? "" } });
  /** 頼んだチャットの作業を止めて、予約が人の答えを待つようにする */
  const stopped = async (chatId: number) => {
    t.runner.cancel(chatId);
    await until(() => row(chatId)?.move.wait === "stopped");
  };
  /** 予約が済んで、頼んだ文の作業も終わるまで待つ */
  const done = async (chatId: number) => {
    await until(() => row(chatId) === null, SLOW);
    await untilIdle(t, chatId, SLOW);
  };
  return { ...t, projectId, detail, patch, startChat, newChat, link, unlink, waiting, chat, send, busy, row, cancel, stopped, done };
}
