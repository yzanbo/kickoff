import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import type { ReturnedDraft, ReturnedNewChat } from "@shared/chat/returnedDraft";
import { makeChat } from "@shared/chat/testing";
import { createFakeScheduler } from "@shared/foundation/testing/fakeScheduler";
import { publishServerEvent } from "@/foundation/ui/api/events";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { MAIN_WINDOW_ID } from "@/foundation/ui/navigation/windowId";
import { chatDrafts } from "@/features/chat/ui";
import { chatComposerDraft, followDraft, newChatComposerDraft, readNewChatDrafts } from "@/features/composer/ui";
import { chatTab, openTab, panelStateOf } from "@/features/panel/ui";
import { useChatPanelTestStore } from "@/features/chatPanel/ui/testing";
import { startReturnedDrafts } from "./returnedDrafts";

installMemoryStorage();

const PANEL = "kanban:7";
const OPTIONS = { model: "opus", effort: null, permission_mode: "default", fast_mode: false, ultracode: false, workflow_size: null, auto_compact_tokens: null } as const;
const SCREEN: ReturnedNewChat = {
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
const toScreen = (id = 1): ReturnedDraft => ({ id, project_id: 7, chat_id: null, body: { text: "作って", attachments: [], new_chat: SCREEN } });
/** タスクなどから始めたチャットの分（書きかけだけを救う） */
const writtenOnly = (leftovers: string[] = []): ReturnedDraft => ({ id: 1, project_id: 7, chat_id: null, body: { text: "", attachments: [], new_chat: { ...SCREEN, title: null, task: null, new_worktree: null, written_only: true, leftovers } } });
const toChat = (chatId: number): ReturnedDraft => ({ id: 1, project_id: 7, chat_id: chatId, body: { text: "作って", attachments: [], new_chat: null } });

const kinds = () => panelStateOf(PANEL).tabs.map((t) => t.kind);
/** 待っている約束の続きを済ませる */
const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

/** here のウィンドウで受け取り始める（left はコアに残っているもの。1 回だけ渡す。taking は受け取る直前に呼ぶ。投げれば通信の失敗） */
function start({ here = MAIN_WINDOW_ID, left = [] as ReturnedDraft[], forget = (_id: number) => {}, taking = (_id: number) => {} } = {}) {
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
  onTestFinished(startReturnedDrafts({ here, timers, take, exclusive, list: () => Promise.resolve([...rest.values()]), tell: (message) => void told.push(message) }));
  const publish = (draft: ReturnedDraft) => {
    rest.set(draft.id, draft);
    publishServerEvent({ type: "returned_draft", draft });
  };
  return { timers, rest, publish, told };
}

test("そのチャットのタブがあれば、知らせを受けたその場で下書きのタブに替える（あとの、チャットが消えた知らせでタブが閉じないように）", async () => {
  const { publish, rest } = start({ here: "win" });
  openTab(PANEL, chatTab(makeChat(5, { project_id: 7 })));
  publish(toScreen());
  assert.deepEqual(kinds(), ["new"]);
  await settled();
  const [draft, ...others] = readNewChatDrafts();
  assert.equal(others.length, 0);
  assert.equal(draft?.key, panelStateOf(PANEL).tabs[0]?.key);
  assert.deepEqual([draft?.text, draft?.title, draft?.group, draft?.newWorktree, draft?.task], ["作って", "名前", 3, SCREEN.new_worktree, SCREEN.task]);
  assert.deepEqual(draft?.picks, { provider: "claude", options: OPTIONS, restrictions: SCREEN.restrictions });
  assert.equal(rest.size, 0);
});

test("用意を待つ間にそのチャットの入力欄へ書きかけた文は、戻す文の後ろに足す", async () => {
  const { publish } = start();
  openTab(PANEL, chatTab(makeChat(5, { project_id: 7 })));
  chatComposerDraft(5).write({ text: "テストも" });
  publish(toScreen());
  await settled();
  assert.match(readNewChatDrafts()[0]?.text ?? "", /^作って\s+テストも$/);
});

test("2 つのウィンドウが同時に替えても、同じ下書きを指す。先に受け取られていたウィンドウは、自分のタブだけを閉じて、下書きは消さない", async () => {
  const { publish } = start({ here: "win" });
  openTab(PANEL, chatTab(makeChat(5, { project_id: 7 })));
  chatComposerDraft(5).write({ text: "テストも" });
  publish(toScreen());
  await settled();
  const [first] = readNewChatDrafts();
  // もう 1 つのウィンドウ: 知らせは同じでも、コアにはもう残っていない
  openTab(PANEL, chatTab(makeChat(5, { project_id: 7 })));
  publishServerEvent({ type: "returned_draft", draft: toScreen() });
  await settled();
  assert.deepEqual(readNewChatDrafts(), [first]);
  assert.match(first?.text ?? "", /^作って\s+テストも$/);
  assert.deepEqual(kinds(), []);
});

test("裏のタブで開くとき・入力欄へ足すときは、書いてから受け取る（受け取った直後に閉じても失わない）。受け取れなければ、次につないだときに 2 つにせず済ませる", async () => {
  const seen: string[] = [];
  let broken = true;
  const { publish, timers, rest } = start({
    taking: () => {
      seen.push([...readNewChatDrafts().map((d) => d.text), chatComposerDraft(8).read().text].join("/"));
      if (broken) throw new Error("切れました");
    },
  });
  const settleAll = async () => {
    await settled();
    timers.advance(1_000);
    await settled();
  };
  publish(toScreen(1));
  await settleAll();
  publish({ ...toChat(8), id: 2 });
  await settleAll();
  assert.deepEqual([seen, rest.size], [["作って/", "作って/作って"], 2]);
  broken = false;
  for (const draft of [...rest.values()]) publishServerEvent({ type: "returned_draft", draft });
  await settleAll();
  assert.deepEqual([rest.size, kinds(), readNewChatDrafts().length, chatComposerDraft(8).read().text], [0, ["new"], 1, "作って"]);
});

test("用意の間に始めた添付のアップロードは、移した先の下書きに入る", async () => {
  const { publish } = start({ here: "win" });
  openTab(PANEL, chatTab(makeChat(5, { project_id: 7 })));
  const landing = followDraft(chatComposerDraft(5));
  publish(toScreen());
  await settled();
  assert.equal(landing.at().id, newChatComposerDraft(readNewChatDrafts()[0]!.key).id);
  landing.stop();
});

test("タブがどこにもなければ、メインのウィンドウが少し待ってから、裏のタブで開く。ほかのウィンドウは何もしない", async () => {
  const other = start({ here: "win" });
  other.publish(toScreen());
  other.timers.advance(5_000);
  await settled();
  assert.deepEqual([other.rest.size, readNewChatDrafts().length], [1, 0]);

  const { publish, timers } = start();
  publish(toScreen(2));
  await settled();
  assert.equal(readNewChatDrafts().length, 0);
  timers.advance(1_000);
  await settled();
  assert.deepEqual([kinds(), panelStateOf(PANEL).open, readNewChatDrafts().length], [["new"], false, 1]);
});

test("書きかけは、ほかのウィンドウを待つ前に読む（待つ間に、チャットと一緒に消えても失わない）", async () => {
  const { publish, timers } = start();
  chatComposerDraft(5).write({ text: "テストも" });
  publish(toScreen());
  await settled();
  chatComposerDraft(5).write({ text: "" });
  timers.advance(1_000);
  await settled();
  assert.match(readNewChatDrafts()[0]?.text ?? "", /^作って\s+テストも$/);
});

test("起動したとき、まだ受け取っていないものをメインのウィンドウが開く。待つ間に受け取られていれば開かない", async () => {
  const { timers, rest } = start({ left: [toScreen(1), toScreen(2)] });
  await settled();
  rest.delete(2);
  timers.advance(1_000);
  await settled();
  assert.deepEqual([kinds(), rest.size], [["new"], 0]);
});

test("チャットに残すものは、そのチャットの入力欄へ足す", async () => {
  const { publish, timers } = start();
  publish(toChat(8));
  await settled();
  timers.advance(1_000);
  await settled();
  assert.equal(chatComposerDraft(8).read().text, "作って");
  assert.equal(readNewChatDrafts().length, 0);
});

test("タスクなどから始めたチャット: 書きかけがあれば、その文だけの下書きのタブに替える。なければ何も開かず、残ったワークツリーだけを知らせる", async () => {
  const wrote = start({ here: "win" });
  openTab(PANEL, chatTab(makeChat(5, { project_id: 7 })));
  chatComposerDraft(5).write({ text: "表にもまとめて" });
  wrote.publish(writtenOnly(["feat/x を残しました"]));
  await settled();
  const [draft] = readNewChatDrafts();
  assert.deepEqual([kinds(), draft?.text.trim(), draft?.newWorktree, draft?.task, wrote.told], [["new"], "表にもまとめて", undefined, undefined, ["feat/x を残しました"]]);

  // 書きかけがない
  chatComposerDraft(5).write({ text: "" });
  const blank = start();
  blank.publish(writtenOnly(["feat/y を残しました"]));
  await settled();
  assert.deepEqual([blank.rest.size, blank.told], [1, []], "タブのあるほかのウィンドウが、先に受け取れるように待つ");
  blank.timers.advance(1_000);
  await settled();
  assert.deepEqual([blank.rest.size, blank.told, readNewChatDrafts().length], [0, ["feat/y を残しました"], 1]);
  // ほかのウィンドウが先に受け取っていたら、2 回は知らせない
  publishServerEvent({ type: "returned_draft", draft: writtenOnly(["feat/y を残しました"]) });
  await settled();
  blank.timers.advance(1_000);
  await settled();
  assert.equal(blank.told.length, 1);
});

test("受け取れたか分からないとき（通信の失敗）は、作った下書きも、元の書きかけも残す", async () => {
  const forgot: number[] = [];
  const taking = () => {
    throw new Error("切れました");
  };
  const { publish, rest } = start({ here: "win", forget: (id) => void forgot.push(id), taking });
  openTab(PANEL, chatTab(makeChat(5, { project_id: 7 })));
  publish(toScreen());
  await settled();
  assert.deepEqual([kinds(), readNewChatDrafts().length, forgot, rest.size], [["new"], 1, [], 1]);
});

test("チャットの書きかけは、受け取って移し終えたウィンドウが消す。ほかのウィンドウが受け取ったときは消さない", async () => {
  const forgot: number[] = [];
  const forget = (id: number) => void forgot.push(id);
  const here = start({ here: "win", forget });
  const open = () => openTab(PANEL, chatTab(makeChat(5, { project_id: 7 })));
  open();
  publishServerEvent({ type: "returned_draft", draft: toScreen(8) });
  await settled();
  assert.deepEqual(forgot, []);
  open();
  here.publish(toScreen(9));
  await settled();
  assert.deepEqual(forgot, [5]);

  const { publish, timers } = start({ forget });
  publish(toScreen(10));
  await settled();
  timers.advance(1_000);
  await settled();
  assert.deepEqual(forgot, [5, 5]);
});

test("書きかけのないチャットの、残ったワークツリーの知らせは、チャットのタブがあっても別ウィンドウには出さない（チャットが消えると閉じるため）", async () => {
  const win = start({ here: "win" });
  openTab(PANEL, chatTab(makeChat(5, { project_id: 7 })));
  win.publish(writtenOnly(["feat/x を残しました"]));
  win.timers.advance(5_000);
  await settled();
  assert.deepEqual([win.rest.size, win.told], [1, []]);
});

test("戻す文のある新しいチャットでも、残ったワークツリーを知らせる（タブを替えたとき・裏のタブで開いたとき）。ほかのウィンドウが受け取っていたら知らせない", async () => {
  const left = (id: number): ReturnedDraft => ({ ...toScreen(id), body: { ...toScreen(id).body, new_chat: { ...SCREEN, leftovers: ["残しました"] } } });
  const { publish, timers, told } = start();
  publish(left(1));
  await settled();
  timers.advance(1_000);
  await settled();
  assert.deepEqual(told, ["残しました"]);
  openTab(PANEL, chatTab(makeChat(5, { project_id: 7 })));
  publish(left(2));
  await settled();
  assert.equal(told.length, 2);
  openTab(PANEL, chatTab(makeChat(5, { project_id: 7 })));
  publishServerEvent({ type: "returned_draft", draft: left(3) });
  await settled();
  assert.equal(told.length, 2);
});
