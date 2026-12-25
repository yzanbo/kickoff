import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { popoutKinds } from "@/foundation/ui/navigation/popout";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { closeTab, dispatchPanel, focusedTabOf, newChatTab, openTab, panelStateOf } from "@/features/panel/ui";
import type { Attachment } from "@shared/chat/types";
import { draftFiles, hasUploading, newChatComposerDraft, patchNewChatDraft } from "@/features/composer/ui";
import { useChatPanelTestStore } from "@/features/chatPanel/ui/testing";
import { discardDraft, draftGroupOf, draftOfPanelTab, moveDraftToProject, openDraft, openNewChat, placedDrafts, setDraftGroup, setDraftTitle, togglePinDraft } from "./panelDrafts";

installMemoryStorage();

const keys = (panel: string) => panelStateOf(panel).tabs.map((t) => t.key);
/** 下書きの店の中身（タブのある欄によらない） */
const draftOf = (key: string) => draftOfPanelTab("", { kind: "new", key });

test("下書き: 下書きの店に作ってタブを開き、タブのある欄と表示しているかを添えて出す。グループを変える・消すは店とタブに効く", () => {
  useChatPanelTestStore();
  const a = openNewChat("kanban:7", { projectId: 7 });
  const b = openNewChat("kanban:8", { projectId: 8, group: 2 });
  assert.deepEqual(keys("kanban:7"), [a]);
  assert.deepEqual(
    placedDrafts().map((d) => [d.key, d.panel, d.group, d.showing]),
    [
      [a, "kanban:7", undefined, true],
      [b, "kanban:8", 2, true],
    ],
  );
  // 下書きも置き場所も変わらなければ同じ配列
  assert.equal(placedDrafts(), placedDrafts());
  setDraftGroup({ panel: "kanban:7", key: a }, 3);
  assert.equal(draftOf(a)?.group, 3);
  assert.equal(draftOf(b)?.group, 2);
  discardDraft({ panel: "kanban:8", key: b });
  assert.deepEqual(keys("kanban:8"), []);
  assert.equal(draftOf(b), undefined);
  discardDraft({ panel: "kanban:7", key: a });
  assert.equal(draftOf(a), undefined);
});

test("下書き: タブに出すグループは、グループの店から引く（作成先にしたあとで消えたグループの名前は出さない）", () => {
  useChatPanelTestStore();
  const key = openNewChat("kanban:7", { projectId: 7 });
  setDraftGroup({ panel: "kanban:7", key }, 3);
  assert.deepEqual(draftGroupOf(key, (projectId, id) => (projectId === 7 && id === 3 ? { name: "実装", hue: 200 } : undefined)), { name: "実装", hue: 200 });
  assert.equal(draftGroupOf(key, () => undefined), undefined);
  discardDraft({ panel: "kanban:7", key });
});

test("下書き: 続けて 2 回開いても、作成先も初めの中身も同じなら 1 つにまとめる（開発時の effect の二重実行）。タスクや文が違えば別の下書きにする", () => {
  useChatPanelTestStore();
  vi.spyOn(Date, "now").mockReturnValue(1_000);
  onTestFinished(() => void vi.restoreAllMocks());
  const panel = "kanban:7";
  const task = (number: number) => ({ task: { number, name: `タスク${number}` } });
  const first = openNewChat(panel, { projectId: 7 }, undefined, task(1));
  assert.equal(openNewChat(panel, { projectId: 7 }, undefined, task(1)), first);
  const second = openNewChat(panel, { projectId: 7 }, undefined, task(2));
  const third = openNewChat(panel, { projectId: 7 }, undefined, { text: "書きかけ" });
  assert.deepEqual(keys(panel), [first, second, third]);
  assert.deepEqual([first, second, third].map((key) => [draftOf(key)?.task?.number, draftOf(key)?.text]), [[1, ""], [2, ""], [undefined, "書きかけ"]]);
  for (const key of [first, second, third]) discardDraft({ panel, key });
});

test("下書きを別のプロジェクトへ移すと、移す先のパネルで開き直し、文・名前・固定は残してグループは外し、元の下書きとタブは消す", () => {
  const store = useChatPanelTestStore();
  // 移す先の画面が出ている（移る操作はしない）
  onTestFinished(store.mount("kanban:8"));
  const key = openNewChat("kanban:7", { projectId: 7, group: 3 }, undefined, { text: "書きかけ", title: "名前", pinned: true });
  const upload = Promise.withResolvers<Attachment>();
  draftFiles(newChatComposerDraft(key)).add(new File([], "図.png"), () => upload.promise);
  moveDraftToProject({ panel: "kanban:7", key }, 8);
  assert.deepEqual(keys("kanban:7"), []);
  const [moved] = keys("kanban:8");
  assert.equal(hasUploading(draftFiles(newChatComposerDraft(moved)).list()), true, "アップロードの途中の添付も付いていく");
  draftFiles(newChatComposerDraft(moved)).clear();
  assert.deepEqual(draftOf(moved), { key: moved, projectId: 8, text: "書きかけ", attachments: undefined, title: "名前", pinned: true, panel: "", showing: false });
  assert.equal(draftOf(key), undefined);
  discardDraft({ panel: "kanban:8", key: moved });
});

test("下書きを別のプロジェクトへ移すと、ほかのウィンドウがアップロードしている添付は、移した先で失敗と見せる（黙って消さない・待ち続けない）", () => {
  const store = useChatPanelTestStore();
  onTestFinished(store.mount("kanban:8"));
  const key = openNewChat("kanban:7", { projectId: 7 }, undefined, { text: "書きかけ" });
  // このウィンドウのアップロードもあり、そちらは付いていく
  const own = Promise.withResolvers<Attachment>();
  draftFiles(newChatComposerDraft(key)).add(new File([], "表.csv"), () => own.promise);
  patchNewChatDraft(key, { waiting: [...(draftOf(key)?.waiting ?? []), { key: "図", name: "図.png", mime: "image/png", size: 1, window: "win" }] });
  moveDraftToProject({ panel: "kanban:7", key }, 8);
  const [moved] = keys("kanban:8");
  const files = draftFiles(newChatComposerDraft(moved)).list();
  assert.deepEqual(files.map((f) => [f.file.name, f.error !== undefined]), [["図.png", true], ["表.csv", false]]);
  draftFiles(newChatComposerDraft(moved)).clear();
  discardDraft({ panel: "kanban:8", key: moved });
});

test("チャットの別ウィンドウの下書きは、別のプロジェクトへ移しても、そのウィンドウの同じ位置のタブで前に出す（移す先のパネルは、そのウィンドウにない）", () => {
  const store = useChatPanelTestStore();
  const panel = "cwin:win-7-x";
  store.setOwnership((key) => key === panel);
  const first = openNewChat(panel, { projectId: 7 }, undefined, { text: "大事な文" });
  const second = openNewChat(panel, { projectId: 7 }, undefined, { text: "2 つ目" });
  moveDraftToProject({ panel, key: first }, 8);
  const [moved, rest] = keys(panel);
  assert.equal(rest, second);
  assert.deepEqual([draftOf(moved)?.projectId, draftOf(moved)?.text], [8, "大事な文"]);
  assert.equal(focusedTabOf(panelStateOf(panel))?.key, moved);
  assert.equal(draftOf(first), undefined);
  assert.deepEqual(keys("kanban:8"), []);
  for (const key of [moved, second]) discardDraft({ panel, key });
});

test("下書きを開く: 頼まれた欄にもうなければ、いまタブのある欄で表示する（頼んだウィンドウは、置き場所を知らないか古いことがある）", () => {
  const store = useChatPanelTestStore();
  onTestFinished(store.mount("kanban:8"));
  const key = openNewChat("kanban:7", { projectId: 7 });
  openTab("kanban:8", newChatTab(key));
  closeTab("kanban:7", key, { keep: true });
  openNewChat("kanban:8", { projectId: 8 });
  openDraft({ panel: "kanban:7", key });
  assert.equal(focusedTabOf(panelStateOf("kanban:8"))?.key, key);
});

test("写しの店（サイドバーの別ウィンドウ）: 下書きの操作はパネルを変えない", () => {
  const store = useChatPanelTestStore();
  const key = "kanban:9102";
  const draftKey = openNewChat(key, { projectId: 9102 });
  const state = panelStateOf(key);
  store.setReplica(true);
  onTestFinished(() => store.setReplica(false));
  dispatchPanel(key, { type: "close", keys: [draftKey], dismiss: false });
  discardDraft({ panel: key, key: draftKey });
  assert.equal(panelStateOf(key), state);
});

test("サイドバーの別ウィンドウの中では、下書きを開く操作はメインのウィンドウに頼み、名前・グループ・固定・消すのは中身の店をその場で変える（メインのウィンドウを閉じていても効く。パネルの写しは変えない）", () => {
  const store = useChatPanelTestStore();
  // サイドバーの別ウィンドウの種類（本物の表は sidebar の ui/popoutKinds.ts）
  useTestContributions([popoutKinds.item({ kind: "sidebar", fields: {}, label: "", Page: () => null })]);
  vi.stubGlobal("window", { kickoff: { windows: { focusMain: async () => {} } } });
  vi.stubGlobal("location", { hash: "#/projects/1" });
  const key = "kanban:9103";
  const draftKey = openNewChat(key, { projectId: 9103 });
  vi.stubGlobal("location", { hash: "#/popout/sidebar" });
  const before = panelStateOf(key);
  const draft = { panel: key, key: draftKey };
  openDraft(draft);
  assert.equal(panelStateOf(key), before);
  store.setReplica(true);
  setDraftTitle(draft, "名前");
  setDraftGroup(draft, 3);
  togglePinDraft({ ...draft, pinned: false });
  assert.deepEqual([draftOf(draftKey)?.title, draftOf(draftKey)?.group, draftOf(draftKey)?.pinned], ["名前", 3, true]);
  discardDraft(draft);
  assert.equal(draftOf(draftKey), undefined);
  assert.equal(panelStateOf(key), before);
});
