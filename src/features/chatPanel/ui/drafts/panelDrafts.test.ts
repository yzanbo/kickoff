import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { popoutKinds } from "@/foundation/ui/navigation/popout";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { discardNewChatDraft } from "@/features/composer/ui";
import { chatTab, dispatchPanel, focusedTabOf, openTab, panelStateOf } from "@/features/panel/ui";
import { useChatPanelTestStore } from "@/features/chatPanel/ui/testing";
import { closeTabsOfGoneDrafts, discardDraft, draftOfPanelTab, moveDraftToProject, openDraft, openNewChat, placedDrafts, restoreDraftTabs, setDraftGroup } from "./panelDrafts";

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
  setDraftGroup({ panel: "kanban:7", key: a }, 3, "実装");
  assert.equal(draftOf(a)?.group, 3);
  assert.equal(draftOf(b)?.group, 2);
  discardDraft({ panel: "kanban:8", key: b });
  assert.deepEqual(keys("kanban:8"), []);
  assert.equal(draftOf(b), undefined);
  discardDraft({ panel: "kanban:7", key: a });
  assert.equal(draftOf(a), undefined);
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

test("下書き: 起動したら、残した下書きを作成先のプロジェクトのチャットのパネルの閉じたタブとして戻す", () => {
  useChatPanelTestStore();
  const a = openNewChat("cwin:9:x", { projectId: 9 });
  // 店を作り直す（再起動）
  useChatPanelTestStore();
  restoreDraftTabs();
  assert.deepEqual(keys("kanban:9"), [a]);
  assert.equal(panelStateOf("kanban:9").open, false);
  discardDraft({ panel: "kanban:9", key: a });
});

test("下書きを別のプロジェクトへ移すと、移す先のパネルで開き直し、文・名前・固定は残してグループは外し、元の下書きとタブは消す", () => {
  const store = useChatPanelTestStore();
  // 移す先の画面が出ている（移る操作はしない）
  onTestFinished(store.mount("kanban:8"));
  const key = openNewChat("kanban:7", { projectId: 7, group: 3 }, undefined, { text: "書きかけ", title: "名前", pinned: true });
  moveDraftToProject({ panel: "kanban:7", key }, 8);
  assert.deepEqual(keys("kanban:7"), []);
  const [moved] = keys("kanban:8");
  assert.deepEqual(draftOf(moved), { key: moved, projectId: 8, text: "書きかけ", attachments: undefined, title: "名前", pinned: true, panel: "", showing: false });
  assert.equal(draftOf(key), undefined);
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

test("チャットの別ウィンドウ: ほかのウィンドウが消した下書きのタブだけを閉じる（残っている下書きとチャットのタブはそのまま）", () => {
  useChatPanelTestStore();
  const panel = "cwin:win-7-y";
  const gone = openNewChat(panel, { projectId: 7 }, undefined, { text: "移したもの" });
  const kept = openNewChat(panel, { projectId: 7 }, undefined, { text: "残すもの" });
  openTab(panel, chatTab({ id: 5, project_id: 7 }));
  const stop = closeTabsOfGoneDrafts(panel);
  onTestFinished(stop);
  // 本体のウィンドウは、下書きの店からだけ消せる（このウィンドウのタブは持っていない）
  discardNewChatDraft(gone);
  assert.deepEqual(keys(panel), [kept, "chat:5"]);
  stop();
  discardNewChatDraft(kept);
  assert.deepEqual(keys(panel), [kept, "chat:5"]);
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

test("サイドバーの別ウィンドウの中では、下書きを開く操作もこのウィンドウのパネルを変えずにメインのウィンドウに頼むだけ", () => {
  useChatPanelTestStore();
  // サイドバーの別ウィンドウの種類（本物の表は sidebar の ui/popoutKinds.ts）
  useTestContributions([popoutKinds.item({ kind: "sidebar", fields: {}, label: "", Page: () => null })]);
  vi.stubGlobal("window", { kickoff: { windows: { focusMain: async () => {} } } });
  vi.stubGlobal("location", { hash: "#/projects/1" });
  const key = "kanban:9103";
  const draftKey = openNewChat(key, { projectId: 9103 });
  vi.stubGlobal("location", { hash: "#/popout/sidebar" });
  const before = panelStateOf(key);
  openDraft({ panel: key, key: draftKey });
  discardDraft({ panel: key, key: draftKey });
  assert.equal(panelStateOf(key), before);
});
