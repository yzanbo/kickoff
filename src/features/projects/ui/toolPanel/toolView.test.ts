import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { projectViews, type ProjectViewDef } from "@/features/projects/ui/projectViews";
import { toolViewOf } from "./toolView";

const view = (id: string, places: ProjectViewDef["places"], more: Partial<ProjectViewDef> = {}): ProjectViewDef =>
  ({ id, label: id, icon: (() => null) as unknown as ProjectViewDef["icon"], group: "code", order: 0, places, Page: () => null, ...more });

test("覚えた値をツールパネルの中身にする（ツールパネルに置けない画面・アプリの外の desktopOnly・共通で出さない画面・空・知らない値はブラウザ）", () => {
  vi.stubGlobal("window", {});
  useTestContributions(
    [
      view("browser", ["toolPanel"], { common: true }),
      view("board", ["center"], { common: true }),
      view("notes", ["center", "toolPanel"], { common: true }),
      view("files", ["center", "toolPanel"]),
      view("ci", ["center", "toolPanel"], { desktopOnly: true }),
    ].map((v) => projectViews.item(v)),
  );
  assert.equal(toolViewOf("notes", false), "notes");
  assert.equal(toolViewOf("files", false), "files");
  assert.equal(toolViewOf("board", false), "browser");
  assert.equal(toolViewOf("ci", false), "browser");
  assert.equal(toolViewOf("", false), "browser");
  assert.equal(toolViewOf("nope", false), "browser");
  // 共通は common の画面だけ（ファイルを覚えていたらブラウザ）
  assert.equal(toolViewOf("notes", true), "notes");
  assert.equal(toolViewOf("files", true), "browser");
});
