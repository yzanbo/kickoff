import { expect, onTestFinished, test, vi } from "vitest";
import type { DbConnection } from "@shared/database/types";
import type { DbClientTab } from "@/features/database/ui/dbClientTabs";
import { requestDbClient } from "@/features/database/ui/state/dbClientRequests";
import { dbSurfaceKey, type DbSurface } from "@/features/database/ui/state/surface";
import { storage } from "@/features/database/ui/storage";
import { swapContributions } from "@/foundation/ui/points";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { heldResponse } from "@/foundation/ui/testing/heldFetch";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { mount, run } from "@/foundation/ui/testing/render";
import { DatabaseClient } from "./DatabaseClient";

installMemoryStorage();

const PROJECT = 9160;
const surface: DbSurface = { kind: "all", projectId: PROJECT };
const surfaceKey = dbSurfaceKey(surface);
const PATH = { database: "app", schema: "public" };
const connectionOf = (id: number) => ({ id, project_id: PROJECT, engine: "postgres", host: "localhost", port: 5432, database: "app", environment: "dev", name: `接続${id}`, updated_at: "", note_path: null }) as unknown as DbConnection;
const tableTab = (id: number, name: string): DbClientTab => ({ key: `t-${name}`, kind: "table", connection_id: id, path: PATH, name, object: "table" });

// 全 DB の右として描く（選んでいる接続は 1。タブは渡した順で、先頭が表）
async function open(tabs: DbClientTab[]) {
  onTestFinished(swapContributions([]));
  vi.stubGlobal("fetch", async (url: string) => {
    const path = String(url);
    if (path.endsWith("/db-connections")) return Response.json([connectionOf(1), connectionOf(2)]);
    if (path.endsWith("/rows")) return Response.json({ columns: [{ name: "id", type: "int" }], rows: [[1]], truncated: false, affected: null, duration_ms: 1, in_transaction: false });
    if (path.endsWith("/table")) return Response.json({ kind: "table", columns: [], indexes: [], foreign_keys: [], referenced_by: [], triggers: [], ddl: null, estimated_rows: null, size_bytes: null, comment: null });
    // 左の木の中身などは読み終わらないままにする
    return heldResponse();
  });
  writeSetting(storage.settings.tabs(surfaceKey), { tabs, active: tabs[0].key });
  const selected: number[] = [];
  const inside = { connectionId: 1, onSelect: (id: number) => void selected.push(id) };
  const m = await mount(() => <DatabaseClient projectId={PROJECT} surface={surface} worktree={null} inside={{ ...inside }} />);
  const tab = (name: string) => m.host.querySelector<HTMLElement>(`[role="tab"][id$="-tab-t-${name}"]`)!;
  await vi.waitFor(() => expect(m.host.textContent).toContain("接続1"));
  return {
    selected,
    tab,
    closeButton: () => m.host.querySelector<HTMLButtonElement>('.db-main button[aria-label*="閉じる"]')!,
    keys: () => readSetting(storage.settings.tabs(surfaceKey)).tabs.map((t) => t.key),
    select: (id: number) => ((inside.connectionId = id), m.draw()),
  };
}

test("ほかの接続のタブに替わったら、左の選択をその接続へ移す（描き始め・同じ接続のタブでは移さない）", async () => {
  const t = await open([tableTab(1, "users"), tableTab(1, "posts"), tableTab(2, "orders")]);
  expect(t.selected).toEqual([]);
  await run(() => t.tab("posts").click());
  expect(t.selected).toEqual([]);
  await run(() => t.tab("orders").click());
  expect(new Set(t.selected)).toEqual(new Set([2]));
});

test("表のタブを閉じて、隣のほかの接続のタブが表に出たときも移す", async () => {
  const t = await open([tableTab(1, "users"), tableTab(2, "orders")]);
  await run(() => t.closeButton().click());
  expect(t.keys()).toEqual(["t-orders"]);
  expect(new Set(t.selected)).toEqual(new Set([2]));
});

test("頼まれてほかの接続のテーブルを開いたときも移す", async () => {
  const t = await open([tableTab(1, "users")]);
  await run(() => requestDbClient(surfaceKey, { kind: "table", connectionId: 2, path: PATH, name: "orders", object: "table" }));
  expect(new Set(t.selected)).toEqual(new Set([2]));
});

test("左で選び直しただけでは、表に残った前の接続のタブで選択を引き戻さない。そのタブを押し直したら移す", async () => {
  const t = await open([tableTab(1, "users")]);
  await t.select(2);
  expect(t.selected).toEqual([]);
  await run(() => t.tab("users").click());
  expect(new Set(t.selected)).toEqual(new Set([1]));
});
