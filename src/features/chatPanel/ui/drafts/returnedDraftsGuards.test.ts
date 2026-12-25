// 取りやめた新しいチャットの文を戻すときの守り: 待つ間・受け取る間にほかのウィンドウと重なっても、2 つに増やさず・消えたものを作り直さない
import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { makeAttachment, makeChat } from "@shared/chat/testing";
import { publishServerEvent } from "@/foundation/ui/api/events";
import { MAIN_WINDOW_ID } from "@/foundation/ui/navigation/windowId";
import { popoutKinds, popoutPath, type PopoutKind } from "@/foundation/ui/navigation/popout";
import { fakeWindows } from "@/foundation/ui/testing/fakeWindows";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { chatSidePanel } from "@/features/chat/ui";
import { chatComposerDraft, createNewChatDraft, readNewChatDrafts } from "@/features/composer/ui";
import { chatTab, draftScope, openTab, panelStateOf, type PanelTab } from "@/features/panel/ui";
import { startDraftWindows } from "./draftWindows";
import { draftedFiles, kinds, marked, PANEL, settled, start, toChat, toScreen, uploading, writtenOnly } from "./testing";

const { local } = installMemoryStorage();

/** メインのウィンドウが待つ時間を過ぎさせる */
const pass = async (timers: ReturnType<typeof start>["timers"]) => {
  await settled();
  timers.advance(1_000);
  await settled();
};
const KEY = "new:returned:5:1";
/** チャットの別ウィンドウの種類（本物の宣言は ui/popoutKinds.ts） */
const chatsKind: PopoutKind<"chats"> = {
  kind: "chats",
  fields: { panel: "string", key: "string", projectId: { kind: "number", param: "project" }, chatId: { kind: "number?", param: "chat" }, again: "number?" },
  label: "",
  Page: () => null,
};

test("待つ間に入力欄へ書き足していれば、書き足したあとの文を戻す", async () => {
  const { publish, timers } = start();
  chatComposerDraft(5).write({ text: "テストも" });
  publish(toScreen());
  await settled();
  chatComposerDraft(5).write({ text: "テストと文書も" });
  await pass(timers);
  assert.match(readNewChatDrafts()[0]?.text ?? "", /^作って\s+テストと文書も$/);
});

test("裏で開くとき: 残っているかを見たあとでほかのウィンドウに受け取られたら、タブを開かない。開いたら知らせる", async () => {
  let steal = true;
  const { publish, rest, timers, notified } = start({ taking: (id) => void (steal && rest.delete(id)) });
  publish(toScreen(1));
  await pass(timers);
  assert.deepEqual([kinds(), notified.length], [[], 0]);
  steal = false;
  publish(toScreen(2));
  await pass(timers);
  assert.deepEqual([kinds(), notified.length], [["new"], 1]);
});

test("戻した下書きのタブがほかの欄にあれば、重ねて開かない", async () => {
  let broken = true;
  const { publish, timers, rest } = start({
    taking: () => {
      if (broken) throw new Error("切れました");
    },
  });
  openTab("kanban:9", chatTab(makeChat(5, { project_id: 7 })));
  publish(toScreen());
  await settled();
  broken = false;
  publish(toScreen());
  await pass(timers);
  assert.deepEqual([rest.size, kinds(), panelStateOf("kanban:9").tabs.map((t) => t.key)], [0, [], [KEY]]);
});

test("戻した下書きのタブがほかのウィンドウにあれば、重ねて開かない", async () => {
  const { publish, rest, timers } = start();
  useTestContributions([popoutKinds.item(chatsKind)]);
  const route = { kind: "chats", panel: PANEL, key: KEY, projectId: 7 } as const;
  onTestFinished(startDraftWindows({ here: MAIN_WINDOW_ID, bus: fakeWindows().join(), popouts: { open: () => [{ id: popoutPath(route), route }], subscribe: () => () => {} }, onLeave: () => () => {} }));
  publish(toScreen());
  await pass(timers);
  assert.deepEqual([rest.size, kinds()], [0, []]);
});

test("入力欄へ足す前に、ほかのウィンドウに受け取られていたら足さない。受け取り始めるのをやめたら、待っていたものも行わない", async () => {
  const { publish, rest, timers } = start();
  publish(toChat(8));
  await settled();
  rest.delete(1);
  await pass(timers);
  assert.equal(chatComposerDraft(8).read().text, "");

  const next = start();
  next.publish(toChat(8));
  await settled();
  next.stop();
  await pass(next.timers);
  assert.deepEqual([chatComposerDraft(8).read().text, next.rest.size], ["", 1]);
});

test("足した印は、読んだ一覧になくても、まだコアに残っていれば外さない（外すと、もう一度足す）", async () => {
  const first = start({
    taking: () => {
      throw new Error("切れました");
    },
  });
  first.publish(toChat(8));
  await pass(first.timers);
  first.stop();
  const { rest } = start();
  // 一覧を読んだあとに、届いた形にする
  rest.set(1, toChat(8));
  await settled();
  assert.deepEqual(marked(), ["1"]);
});

test("右の欄の中身も下書きの右の欄へ戻す。ほかのウィンドウが先に受け取っていたら捨てる", async () => {
  const side = chatSidePanel(draftScope(KEY));
  const child: PanelTab = { key: "chat:6", kind: "child", chatId: 5, childId: 6, projectId: 7, title: "子" };
  const { publish } = start({ here: "win" });
  const open = () => {
    openTab(PANEL, chatTab(makeChat(5, { project_id: 7 })));
    openTab(chatSidePanel(5), child);
  };
  open();
  publish(toScreen());
  await settled();
  assert.deepEqual([panelStateOf(side).tabs.map((t) => t.key), panelStateOf(chatSidePanel(5)).tabs], [["chat:6"], []]);

  start({ here: "win" });
  open();
  publishServerEvent({ type: "returned_draft", draft: toScreen() });
  await settled();
  assert.deepEqual([panelStateOf(side).tabs, panelStateOf(chatSidePanel(5)).tabs], [[], []]);
});

test("チャットのタブを別ウィンドウへ移していても、このウィンドウで続いているアップロードは、受け取ったウィンドウの作った下書きへ入る", async () => {
  for (const here of [MAIN_WINDOW_ID, "win"]) {
    const { publish, rest, timers } = start({ here });
    const finish = uploading();
    publish(toScreen());
    await settled();
    // ほかのウィンドウが下書きを作って受け取った
    createNewChatDraft(KEY, { projectId: 7 }, undefined, { text: "作って" });
    rest.clear();
    await pass(timers);
    assert.deepEqual(draftedFiles(), [null], here);
    await finish();
    assert.deepEqual([draftedFiles(), chatComposerDraft(5).read().attachments], [["図"], []], here);
    localStorage.clear();
  }
});

test("添付だけのアップロードがタブのないウィンドウで続いていれば、そのウィンドウが下書きを作り、メインのウィンドウが裏のタブで開く", async () => {
  local.clear();
  const draft = writtenOnly(["残しました"]);
  const win = start({ here: "win" });
  const finish = uploading();
  win.publish(draft);
  await settled();
  // 作るだけで、受け取りとタブはメインに任せる（別ウィンドウは、チャットが消えると閉じることがある）
  assert.deepEqual([draftedFiles(), kinds(), win.rest.size], [[null], [], 1]);
  win.stop();
  // メインのウィンドウには、このアップロードは見えない
  const main = start({ left: [draft] });
  await pass(main.timers);
  await finish();
  assert.deepEqual([kinds(), draftedFiles(), main.rest.size, main.told], [["new"], ["図"], 0, ["残しました"]]);
});

test("戻す文のないチャットへ、メインのウィンドウが待つ間に書き足した文も、下書きに戻す", async () => {
  local.clear();
  const { publish, rest, timers } = start();
  publish(writtenOnly());
  await settled();
  chatComposerDraft(5).write({ text: "テストも" });
  await pass(timers);
  assert.deepEqual([kinds(), readNewChatDrafts()[0]?.text, rest.size], [["new"], "テストも", 0]);
});

test("続いているアップロード: 知らせより先に下書きができていればすぐに移し、できる前に終われば、作った下書きに入れる", async () => {
  local.clear();
  const early = start();
  createNewChatDraft(KEY, { projectId: 7 }, undefined, { text: "作って" });
  const first = uploading();
  publishServerEvent({ type: "returned_draft", draft: toScreen() });
  await pass(early.timers);
  await first();
  assert.deepEqual(readNewChatDrafts()[0]?.attachments?.map((a) => a.id), ["図"]);
  early.stop();
  local.clear();
  const late = start();
  const second = uploading();
  late.publish(toScreen());
  await settled();
  await second();
  await pass(late.timers);
  assert.deepEqual(readNewChatDrafts()[0]?.attachments?.map((a) => a.id), ["図"]);
});

// 保存がいっぱいで、名前に part の入った設定だけを残せないことにする
function full(part = "") {
  const save = local.setItem.bind(local);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(local, "setItem").mockImplementation((key, value) => {
    if (key.includes(part)) throw new Error("QuotaExceededError");
    save(key, value);
  });
  onTestFinished(() => void vi.restoreAllMocks());
}

test("そのチャットの入力欄へ戻す: 添付だけでも戻す。添付を残せなければ、足した文も取り消して受け取らずに知らせる", async () => {
  const files = (text: string) => ({ ...toChat(8), body: { text, attachments: [makeAttachment("図")], new_chat: null } });
  const ok = start();
  ok.publish(files(""));
  await pass(ok.timers);
  assert.deepEqual([chatComposerDraft(8).read().attachments.map((a) => a.id), ok.rest.size, ok.told], [["図"], 0, []]);

  for (const text of ["", "作って"]) {
    chatComposerDraft(8).write({ text: "書きかけ", attachments: [] });
    const { publish, timers, rest, told } = start();
    full("attachments");
    publish(files(text));
    await pass(timers);
    assert.deepEqual([chatComposerDraft(8).read(), rest.size, told.length], [{ text: "書きかけ", attachments: [] }, 1, 1], text);
    vi.restoreAllMocks();
  }
});

test("裏のタブで開くときも、画面の保存がいっぱいなら、受け取らずに 1 回だけ知らせる", async () => {
  const { publish, timers, rest, told } = start();
  full();
  for (let i = 0; i < 2; i += 1) {
    publish(toScreen());
    await pass(timers);
  }
  assert.deepEqual([kinds(), rest.size, told.length], [[], 1, 1]);
});

test("保存が空くのを待つ番が来る前に、ほかのウィンドウが受け取り終えていたら、下書きを作り直さない", async () => {
  const other = Promise.withResolvers<void>();
  const { publish, timers, rest } = start({ turns: new Map([[1, other.promise]]) });
  full();
  publish(toScreen());
  await pass(timers);
  vi.restoreAllMocks();
  rest.clear();
  other.resolve();
  await pass(timers);
  assert.deepEqual([kinds(), readNewChatDrafts()], [[], []]);
});
