// 取りやめた新しいチャットの文を画面へ戻すテストの準備（コアに残ったものを 1 回だけ渡す偽物と、戻す内容の値）。テストからだけ使う
import { onTestFinished } from "vitest";
import type { ReturnedDraft, ReturnedNewChat } from "@shared/chat/returnedDraft";
import { makeAttachment } from "@shared/chat/testing";
import type { Attachment } from "@shared/chat/types";
import { createFakeScheduler } from "@shared/foundation/testing/fakeScheduler";
import { publishServerEvent } from "@/foundation/ui/api/events";
import { MAIN_WINDOW_ID } from "@/foundation/ui/navigation/windowId";
import { readSetting } from "@/foundation/ui/storage";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { chatDrafts } from "@/features/chat/ui";
import { chatComposerDraft, draftFiles, newChatComposerDraft, readNewChatDrafts } from "@/features/composer/ui";
import { panelStateOf } from "@/features/panel/ui";
import { storage } from "@/features/chatPanel/ui/storage";
import { useChatPanelTestStore } from "@/features/chatPanel/ui/testing";
import { startReturnedDrafts } from "./returnedDrafts";

export const PANEL = "kanban:7";
export const OPTIONS = { model: "opus", effort: null, permission_mode: "default", fast_mode: false, ultracode: false, workflow_size: null, auto_compact_tokens: null } as const;
export const SCREEN: ReturnedNewChat = {
  from_chat_id: 5,
  title: "名前",
  group_id: 3,
  pinned: false,
  github: null,
  task: { number: 2, name: "作る" },
  new_worktree: { branch: "feat/x", base: null },
  worktree_path: null,
  provider: "claude",
  options: OPTIONS,
  restrictions: { sandbox_enabled: true, edit_scope_enabled: false },
  written_only: false,
  leftovers: [],
};
export const toScreen = (id = 1): ReturnedDraft => ({ id, project_id: 7, chat_id: null, body: { text: "作って", attachments: [], new_chat: SCREEN } });
/** タスクなどから始めたチャットの分（書きかけだけを救う） */
export const writtenOnly = (leftovers: string[] = []): ReturnedDraft => ({ id: 1, project_id: 7, chat_id: null, body: { text: "", attachments: [], new_chat: { ...SCREEN, title: null, task: null, new_worktree: null, written_only: true, leftovers } } });
export const toChat = (chatId: number): ReturnedDraft => ({ id: 1, project_id: 7, chat_id: chatId, body: { text: "作って", attachments: [], new_chat: null } });

export const kinds = () => panelStateOf(PANEL).tabs.map((t) => t.kind);
/** チャット 5 の入力欄で、手で終わらせるアップロードを始める */
export function uploading() {
  const { promise, resolve } = Promise.withResolvers<Attachment>();
  draftFiles(chatComposerDraft(5)).add(new File([], "図.png"), () => promise);
  return () => (resolve(makeAttachment("図")), settled());
}
/** ただ 1 つの下書きの、添付の ID（途中なら null） */
export const draftedFiles = () => draftFiles(newChatComposerDraft(readNewChatDrafts()[0]!.key)).list().map((f) => f.attachment?.id ?? null);
/** 入力欄へ足した印 */
export const marked = () => readSetting(storage.settings.returnedAppended);
/** 待っている約束の続きを済ませる */
export const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

/** here のウィンドウで受け取り始める（left はコアに残っているもの。1 回だけ渡す。taking は受け取る直前に呼ぶ。投げれば通信の失敗） */
export function start({ here = MAIN_WINDOW_ID, left = [] as ReturnedDraft[], forget = (_id: number) => {}, taking = (_id: number) => {} } = {}) {
  useChatPanelTestStore();
  useTestContributions([chatDrafts.item({ id: "test", families: [], forget })]);
  const timers = createFakeScheduler();
  const told: string[] = [];
  const rest = new Map(left.map((d) => [d.id, d]));
  const take = async (id: number) => {
    taking(id);
    const draft = rest.get(id) ?? null;
    rest.delete(id);
    return draft;
  };
  let turn: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(_id: number, run: () => Promise<T>): Promise<T> => {
    const mine = turn.then(run);
    turn = mine.catch(() => {});
    return mine;
  };
  const stop = startReturnedDrafts({ here, timers, take, exclusive, list: () => Promise.resolve([...rest.values()]), tell: (message) => void told.push(message) });
  onTestFinished(stop);
  const publish = (draft: ReturnedDraft) => {
    rest.set(draft.id, draft);
    publishServerEvent({ type: "returned_draft", draft });
  };
  return { timers, rest, publish, told, stop };
}
