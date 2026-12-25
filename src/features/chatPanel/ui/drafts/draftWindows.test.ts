import assert from "node:assert/strict";
import { beforeEach, onTestFinished, test, vi } from "vitest";
import { makeAttachment, makeChat } from "@shared/chat/testing";
import type { Attachment } from "@shared/chat/types";
import { publishServerEvent } from "@/foundation/ui/api/events";
import { fakeWindows, reopenPopout } from "@/foundation/ui/testing/fakeWindows";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import type { OpenPopout } from "@/foundation/ui/navigation/openPopouts";
import { onPopoutReopened, popoutKinds, popoutPath, type PopoutKind } from "@/foundation/ui/navigation/popout";
import { MAIN_WINDOW_ID } from "@/foundation/ui/navigation/windowId";
import { createNewChatDraft, discardNewChatDraft, draftFiles, newChatComposerDraft, newChatDraft, patchNewChatDraft } from "@/features/composer/ui";
import { allPanels, chatTab, closeTab, focusedTabOf, newChatTab, openTab, panelStateOf, setPanelOpen } from "@/features/panel/ui";
import { useChatPanelTestStore } from "@/features/chatPanel/ui/testing";
import { startDraftWindows } from "./draftWindows";
import { openDraft, placedDrafts } from "./panelDrafts";

const { local } = installMemoryStorage();
beforeEach(() => useTestContributions([popoutKinds.item(chatsKind)]));

const PANEL = "kanban:7";
/** チャットの別ウィンドウの欄 */
const WINDOW_PANEL = "cwin:win-7-x";

/** チャットの別ウィンドウの種類（本物の宣言は ui/popoutKinds.ts） */
const chatsKind: PopoutKind<"chats"> = {
  kind: "chats",
  fields: { panel: "string", key: "string", projectId: { kind: "number", param: "project" }, chatId: { kind: "number?", param: "chat" }, again: "number?" },
  label: "",
  Page: () => null,
};

const keys = (panel: string) => panelStateOf(panel).tabs.map((t) => t.key);
const draft = (key: string, text = "", projectId = 7) => void createNewChatDraft(key, { projectId }, undefined, { text });
/** 送った下書き key から、チャット id ができた（コアの知らせ） */
const created = (key: string, id: number) => publishServerEvent({ type: "draft_sent", draft_key: key, chat: makeChat(id, { project_id: 7 }) });
/** 下書き key のタブから始まったチャットの別ウィンドウ */
const popoutOf = (key: string): OpenPopout => {
  const route = { kind: "chats", panel: PANEL, key, projectId: 7 } as const;
  return { id: popoutPath(route), route };
};

/** here のウィンドウでそろえ始める（other はほかのウィンドウ、show は開いている別ウィンドウの一覧を変える、leave はこのウィンドウを閉じる間際、told はこのウィンドウが知らせた下書き） */
function start(here = MAIN_WINDOW_ID) {
  useChatPanelTestStore();
  const windows = fakeWindows();
  const own = windows.join();
  let open: readonly OpenPopout[] = [];
  let changed = () => {};
  const popouts = {
    open: () => open,
    subscribe: (listener: () => void) => {
      changed = listener;
      return () => void (changed = () => {});
    },
  };
  let leave = () => {};
  const onLeave = (listener: () => void) => {
    leave = listener;
    return () => void (leave = () => {});
  };
  onTestFinished(startDraftWindows({ here, bus: own, popouts, onLeave }));
  return {
    own,
    other: windows.join(),
    show: (...next: OpenPopout[]) => {
      open = next;
      changed();
    },
    leave: () => leave(),
    told: () => own.sent.flatMap((m) => (m.type === "windowDrafts" ? [(m.payload as { keys: string[] }).keys] : [])),
  };
}

test("起動: 残した下書きを、作成先のプロジェクトのチャットのパネルの閉じたタブとして戻し、別ウィンドウに聞く", () => {
  draft("new:a", "書きかけ");
  draft("new:b", "", 8);
  draft("new:c");
  const { own } = start();
  assert.deepEqual([keys(PANEL), keys("kanban:8")], [["new:a", "new:c"], ["new:b"]]);
  assert.equal(panelStateOf(PANEL).open, false);
  assert.deepEqual(own.sent, [{ type: "windowDraftsWanted", payload: null }]);
});

test.each(["一覧", "知らせ"])("起動: 別ウィンドウにある下書きのタブは外し、下書きは残す（先に届くのが%sでも同じ）", (first) => {
  draft("new:a", "別ウィンドウ");
  draft("new:b", "メイン");
  const { other, show } = start();
  const w = popoutOf("new:a");
  const tell = () => other.post("windowDrafts", { window: w.id, keys: ["new:a"] });
  const steps = [() => show(w), tell];
  for (const step of first === "一覧" ? steps : steps.reverse()) step();
  assert.deepEqual(keys(PANEL), ["new:b"]);
  assert.equal(newChatDraft("new:a")?.text, "別ウィンドウ");
  // 利用者がこのウィンドウへ戻したタブは、行き違いに届いた知らせでは外さない
  openTab(PANEL, newChatTab("new:a"));
  tell();
  assert.deepEqual(keys(PANEL), ["new:b", "new:a"]);
});

test("起動: 行き先のタブでも、別ウィンドウが知らせるまでは外さない（メインのウィンドウへ移したあとかもしれない）", () => {
  draft("new:a", "メインに戻したもの");
  const { other, show } = start();
  const w = popoutOf("new:a");
  show(w);
  other.post("windowDrafts", { window: w.id, keys: [] });
  assert.deepEqual(keys(PANEL), ["new:a"]);
});

test("別ウィンドウが閉じたら、そこにあった書きかけを裏のタブで戻し、何も入れていないものは消す（見ているタブ・欄の開閉・ほかのウィンドウの下書きは変えない）", () => {
  const { other, show } = start();
  openTab(PANEL, chatTab({ id: 5, project_id: 7 }));
  setPanelOpen(PANEL, false);
  draft("new:a", "書きかけ");
  draft("new:blank");
  draft("new:far", "もう 1 つのウィンドウ");
  draft("new:opening");
  const [closing, far, opening] = [popoutOf("chat:9"), popoutOf("new:far"), popoutOf("new:opening")];
  show(closing, far, opening);
  other.post("windowDrafts", { window: closing.id, keys: ["new:a", "new:blank"] });
  other.post("windowDrafts", { window: far.id, keys: ["new:far"] });
  assert.deepEqual(keys(PANEL), ["chat:5"]);
  show(far, opening);
  assert.deepEqual(keys(PANEL), ["chat:5", "new:a"]);
  assert.equal(focusedTabOf(panelStateOf(PANEL))?.key, "chat:5");
  assert.equal(panelStateOf(PANEL).open, false);
  assert.equal(newChatDraft("new:blank"), undefined);
  // 開いたばかりでまだ知らせていないウィンドウの、行き先のタブも残す
  assert.deepEqual([newChatDraft("new:far")?.text, newChatDraft("new:opening")?.text], ["もう 1 つのウィンドウ", ""]);
  // 閉じる直前に送った・消した知らせが遅れて届いたら、戻したタブを空のまま残さない
  discardNewChatDraft("new:a");
  assert.deepEqual(keys(PANEL), ["chat:5"]);
});

test("別ウィンドウどうしで移した下書き: 閉じた知らせのほうが先に届いて引き取っても、移した先のウィンドウにあると知らされたら外す", () => {
  const { other, show } = start();
  draft("new:a", "移したもの");
  const [from, to] = [popoutOf("new:a"), popoutOf("chat:9")];
  show(from, to);
  other.post("windowDrafts", { window: from.id, keys: ["new:a"] });
  other.post("windowDrafts", { window: to.id, keys: [] });
  show(to);
  assert.deepEqual(keys(PANEL), ["new:a"]);
  other.post("windowDrafts", { window: to.id, keys: ["new:a"] });
  assert.deepEqual(keys(PANEL), []);
  assert.equal(newChatDraft("new:a")?.text, "移したもの");
});

test("もう開いているチャットの別ウィンドウは、渡された下書きがあることを、受け取ったと返すより先に知らせる（移した側はそのあとで閉じるので、メインのウィンドウが引き取らない）", async () => {
  draft("new:a", "移すもの");
  const { route, id } = popoutOf("new:a");
  const { own, other } = start(id);
  openTab(WINDOW_PANEL, chatTab({ id: 5, project_id: 7 }));
  onTestFinished(onPopoutReopened(route, () => openTab(WINDOW_PANEL, newChatTab("new:a")), own));
  assert.equal(await reopenPopout(other, route), true);
  assert.deepEqual(
    own.sent.slice(-2).map((m) => m.type),
    ["windowDrafts", "windowRequestTaken"],
  );
});

test("ほかのウィンドウが消した下書きのタブだけを閉じる（残っている下書きとチャットのタブはそのまま）", () => {
  start(popoutOf("new:a").id);
  draft("new:a", "移したもの");
  draft("new:b", "残すもの");
  for (const tab of [newChatTab("new:a"), newChatTab("new:b"), chatTab({ id: 5, project_id: 7 })]) openTab(WINDOW_PANEL, tab);
  discardNewChatDraft("new:a");
  assert.deepEqual(keys(WINDOW_PANEL), ["new:b", "chat:5"]);
});

test("チャットの別ウィンドウ: 自分の下書きを、変わったとき・聞かれたときに知らせる（タブがない間は知らせない）", () => {
  draft("new:a");
  const { other, told } = start(popoutOf("new:a").id);
  other.post("windowDraftsWanted", null);
  assert.deepEqual(told(), []);
  openTab(WINDOW_PANEL, newChatTab("new:a"));
  openTab(WINDOW_PANEL, chatTab({ id: 5, project_id: 7 }));
  assert.deepEqual(told(), [["new:a"]]);
  other.post("windowDraftsWanted", null);
  assert.deepEqual(told(), [["new:a"], ["new:a"]]);
  closeTab(WINDOW_PANEL, "new:a");
  assert.deepEqual(told().at(-1), []);
  closeTab(WINDOW_PANEL, "chat:5");
  assert.equal(told().length, 3);
});

test("別ウィンドウの ⇧⌘A: 自分の下書きとメインのウィンドウにあるものを 1 回ずつ並べ（ほかの別ウィンドウのものは出さない）、メインのものはメインのウィンドウに開いてもらう", () => {
  const [w, far] = [popoutOf("new:a"), popoutOf("new:far")];
  let asked = 0;
  vi.stubGlobal("window", { kickoff: { windows: { focusMain: async () => void asked++ } } });
  vi.stubGlobal("location", { hash: `#${w.id}` });
  for (const key of ["new:main", "new:far", "new:a"]) draft(key, "書きかけ");
  const { show } = start(w.id);
  openTab(WINDOW_PANEL, newChatTab("new:a"));
  show(w, far);
  const [own, main] = placedDrafts();
  assert.deepEqual(placedDrafts().map((d) => [d.key, d.panel, d.showing]), [["new:a", WINDOW_PANEL, true], ["new:main", PANEL, false]]);
  openDraft(own);
  assert.equal(asked, 0);
  openDraft(main);
  assert.equal(asked, 1);
  // メインのウィンドウの欄を、このウィンドウの店に作らない
  assert.deepEqual([...allPanels().keys()], [WINDOW_PANEL]);
  // ほかの別ウィンドウが閉じたら、そこにあったものはメインのウィンドウが引き取る
  show(w);
  assert.deepEqual(placedDrafts().map((d) => d.key), ["new:a", "new:main", "new:far"]);
});

test("送ってからできるまでに別ウィンドウを閉じた: 引き取った書きかけのタブを、できたチャットのタブに替える", () => {
  const { other, show } = start();
  draft("new:a", "送ったもの");
  const w = popoutOf("new:a");
  show(w);
  other.post("windowDrafts", { window: w.id, keys: ["new:a"] });
  show();
  openTab(PANEL, chatTab({ id: 5, project_id: 7 }));
  assert.deepEqual(keys(PANEL), ["new:a", "chat:5"]);
  created("new:a", 9);
  assert.deepEqual(keys(PANEL), ["chat:9", "chat:5"]);
  assert.equal(newChatDraft("new:a"), undefined);
});

test("できてから、替える前に別ウィンドウを閉じた: もう送った書きかけは引き取らずに消す", () => {
  const { other, show } = start();
  draft("new:a", "送ったもの");
  draft("new:b", "送っていないもの");
  const w = popoutOf("new:a");
  show(w);
  other.post("windowDrafts", { window: w.id, keys: ["new:a", "new:b"] });
  created("new:a", 9);
  show();
  assert.deepEqual(keys(PANEL), ["new:b"]);
  assert.equal(newChatDraft("new:a"), undefined);
});

test("送ってからできるまでに、タブを別ウィンドウへ移した: タブを持たないウィンドウが、できたと知ったとき・聞かれたときに伝え、下書きが消えたら忘れる", () => {
  const { own, show } = start();
  const told = () => own.sent.flatMap((m) => (m.type === "draftsSent" ? (m.payload as [string, { id: number }][]).map(([key, chat]) => [key, chat.id]) : []));
  const asked = () => own.deliver("windowDraftsWanted", null);
  draft("new:a", "移したもの");
  show(popoutOf("new:a"));
  asked();
  assert.deepEqual(told(), []);
  created("new:a", 9);
  asked();
  assert.deepEqual(told(), [["new:a", 9], ["new:a", 9]]);
  discardNewChatDraft("new:a");
  asked();
  assert.equal(told().length, 2);
});

test.each(["先に知らせ", "先にタブ"])("移した先の別ウィンドウ: 開いている途中に伝えられた分も、開いたタブをできたチャットに替える（%s）", (first) => {
  draft("new:a", "移したもの");
  const { own, other } = start(popoutOf("new:a").id);
  const steps = [() => other.post("draftsSent", [["new:a", makeChat(9, { project_id: 7 })]]), () => openTab(WINDOW_PANEL, newChatTab("new:a"))];
  for (const step of first === "先に知らせ" ? steps : steps.reverse()) step();
  assert.deepEqual(keys(WINDOW_PANEL), ["chat:9"]);
  assert.equal(newChatDraft("new:a"), undefined);
  // 伝えられたものを、ほかのウィンドウへ伝え返さない
  assert.equal(own.sent.some((m) => m.type === "draftsSent"), false);
});

/** window のウィンドウが、下書き key の添付をアップロードしている途中 */
const uploadingIn = (key: string, window: string) => patchNewChatDraft(key, { waiting: [{ key: `${key}:図`, name: "図.png", mime: "image/png", size: 1, window }] });
/** このウィンドウ（thisWindowId はメイン）が、下書き key の添付をアップロードしている途中（終わらない） */
const uploadingHere = (key: string) => draftFiles(newChatComposerDraft(key)).add(new File(["x"], "図.png"), () => new Promise(() => {}));
const failed = (key: string) => newChatDraft(key)?.waiting?.map((w) => w.error !== undefined);

test("アップロードの途中で別ウィンドウが閉じたら、添付だけの下書きも消さずに戻し、失敗と見せる。ほかのウィンドウの途中のものは変えない", () => {
  const { show } = start();
  const [closing, staying] = [popoutOf("new:a"), popoutOf("new:b")];
  show(closing, staying);
  draft("new:a");
  draft("new:b");
  draft("new:c", "メイン");
  uploadingIn("new:a", closing.id);
  uploadingIn("new:b", staying.id);
  uploadingHere("new:c");
  show(staying);
  assert.deepEqual([keys(PANEL).includes("new:a"), failed("new:a"), failed("new:b"), failed("new:c")], [true, [true], [false], [false]]);
});

test("起動: 前のこのウィンドウの途中の添付は失敗にする。ほかのウィンドウの分は、開いているウィンドウの一覧が届くまで変えない", () => {
  const w = popoutOf("new:b");
  draft("new:a", "メイン");
  draft("new:b", "別ウィンドウ");
  uploadingIn("new:a", MAIN_WINDOW_ID);
  uploadingIn("new:b", w.id);
  const { show } = start();
  assert.deepEqual([failed("new:a"), failed("new:b")], [[true], [false]]);
  show(w);
  assert.deepEqual(failed("new:b"), [false]);
  show();
  assert.deepEqual(failed("new:b"), [true]);
});

test("メインのウィンドウを閉じていても、別ウィンドウが閉じたら、残った別ウィンドウが途中の添付を失敗にする。メインの分は、別ウィンドウからは閉じたか分からないので変えない", () => {
  const [here, closing] = [popoutOf("new:z"), popoutOf("new:a")];
  const { show } = start(here.id);
  draft("new:a", "移したもの");
  draft("new:b", "メインで始めた");
  uploadingIn("new:a", closing.id);
  uploadingIn("new:b", MAIN_WINDOW_ID);
  show(here, closing);
  assert.deepEqual([failed("new:a"), failed("new:b")], [[false], [false]]);
  show(here);
  assert.deepEqual([failed("new:a"), failed("new:b")], [[true], [false]]);
});

test.each(["メイン", "別ウィンドウ"])("ウィンドウが閉じる間際に、そのウィンドウの途中の添付を失敗にする（%s。ほかのウィンドウの分は変えない）", (which) => {
  const here = which === "メイン" ? MAIN_WINDOW_ID : popoutOf("new:z").id;
  const { leave } = start(here);
  draft("new:a", "このウィンドウ");
  draft("new:b", "ほかのウィンドウ");
  uploadingHere("new:a");
  patchNewChatDraft("new:a", { waiting: newChatDraft("new:a")!.waiting!.map((w) => ({ ...w, window: here })) });
  uploadingIn("new:b", "ほか");
  assert.deepEqual(failed("new:a"), [false]);
  leave();
  assert.deepEqual([failed("new:a"), failed("new:b")], [[true], [false]]);
});

test("ほかのウィンドウの古い書き込みで、終わった添付の印だけが戻ったら、失敗にする（ファイルはもうないので、待っても入らない）", async () => {
  start();
  draft("new:a", "書きかけ");
  const { promise, resolve } = Promise.withResolvers<Attachment>();
  const files = draftFiles(newChatComposerDraft("new:a"));
  files.add(new File(["x"], "図.png"), () => promise);
  const old = newChatDraft("new:a")!;
  assert.deepEqual(failed("new:a"), [false]);
  resolve(makeAttachment("図"));
  await files.uploaded();
  assert.deepEqual([newChatDraft("new:a")?.attachments?.length, failed("new:a")], [1, undefined]);
  patchNewChatDraft("new:a", { attachments: old.attachments, waiting: old.waiting });
  assert.deepEqual(failed("new:a"), [true]);
});

test("保存がいっぱいの間に終わった添付は、空いたあとも失敗にしない。次に書けたときに、添付が残って印が消える", async () => {
  start();
  draft("new:a", "書きかけ");
  draft("new:x", "要らないもの");
  const { promise, resolve } = Promise.withResolvers<Attachment>();
  const files = draftFiles(newChatComposerDraft("new:a"));
  files.add(new File(["x"], "図.png"), () => promise);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(local, "setItem").mockImplementation(() => {
    throw new Error("QuotaExceededError");
  });
  onTestFinished(() => void vi.restoreAllMocks());
  resolve(makeAttachment("図"));
  await files.uploaded();
  vi.restoreAllMocks();
  const chips = () => files.list().map((f) => f.attachment?.id ?? f.error ?? "途中");
  discardNewChatDraft("new:x");
  assert.deepEqual([chips(), failed("new:a")], [["図"], [false]]);
  // ほかのウィンドウが途中の添付を足しても、終わった添付を「途中」と二重に出さない
  patchNewChatDraft("new:a", { waiting: [...newChatDraft("new:a")!.waiting!, { key: "ほか", name: "表.csv", mime: "", size: 1, window: "ほか" }] });
  assert.deepEqual(chips(), ["図", "途中"]);
  files.remove("ほか");
  assert.deepEqual([newChatDraft("new:a")?.attachments?.map((a) => a.id), newChatDraft("new:a")?.waiting ?? []], [["図"], []]);
});
