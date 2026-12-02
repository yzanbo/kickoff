import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { allProjectViewGroups, availableProjectViews, projectViewGroups, projectViews, resolveProjectView, type ProjectViewDef } from "./projectViews";

const Page = () => null;
const view = (id: string, order: number, group: ProjectViewDef["group"], more: Partial<ProjectViewDef> = {}): ProjectViewDef => ({
  id,
  label: id,
  icon: (() => null) as unknown as ProjectViewDef["icon"],
  group,
  order,
  places: ["rightSidebar"],
  Page,
  ...more,
});

/** 登録の順に関係なく order で並び、まとまりごとに分ける */
function install({ desktop }: { desktop: boolean }) {
  vi.stubGlobal("window", desktop ? { kickoff: {} } : {});
  useTestContributions(
    [
      view("files", 30, "code"),
      view("board", 10, "work", { places: ["center"], common: true }),
      view("chats", 20, "work", { places: ["center"], common: true }),
      view("search", 40, "code"),
      view("notes", 70, "notes", { common: true }),
      view("db", 80, "db", { desktopOnly: true }),
      view("browser", 0, "browser", { common: true, keepAlive: true }),
    ].map((v) => projectViews.item(v)),
  );
}

test("プロジェクトの画面の表: order の順にまとまりごとに分け、置き場所とこの Mac のアプリの中かで絞る", () => {
  install({ desktop: true });
  assert.deepEqual(availableProjectViews("center", false).map((v) => v.id), ["board", "chats"]);
  const groups = projectViewGroups(availableProjectViews("rightSidebar", false));
  assert.deepEqual(
    groups.map((g) => [g.key, g.label, g.tabs.map((t) => t.tab)]),
    [
      ["browser", "ブラウザ", ["browser"]],
      ["code", "コード", ["files", "search"]],
      ["notes", "ノート", ["notes"]],
      ["db", "DB", ["db"]],
    ],
  );
});

test("プロジェクトの画面の表: 共通は common を付けた画面だけ（作業フォルダ・Git・DB などは出さない）", () => {
  install({ desktop: true });
  assert.deepEqual(availableProjectViews("center", true).map((v) => v.id), ["board", "chats"]);
  assert.deepEqual(availableProjectViews("rightSidebar", true).map((v) => v.id), ["browser", "notes"]);
  // 右サイドバーの列の並べ替えの全体は共通でも絞らない（ふつうのプロジェクトの列のまとまり。いつも先頭のブラウザは並べ替えない）
  assert.deepEqual(allProjectViewGroups().flatMap((g) => g.tabs.map((t) => t.tab)), ["files", "search", "notes", "db"]);
});

test("プロジェクトの画面の表: URL の画面は、知らない名前・真ん中に置けない画面（右サイドバーの画面）をボードにする", () => {
  install({ desktop: false });
  assert.equal(resolveProjectView("files", false)?.id, "board");
  assert.equal(resolveProjectView("notes", true)?.id, "board");
  assert.equal(resolveProjectView("nope", false)?.id, "board");
  assert.equal(resolveProjectView("chats", false)?.id, "chats");
  assert.equal(resolveProjectView("chats", true)?.id, "chats");
});
