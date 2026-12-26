import { expect, onTestFinished, test, vi } from "vitest";
import type { DbConnection, DbErTable } from "@shared/database/types";
import type { DbErTab } from "@/features/database/ui/dbClientTabs";
import { DbClientContext, type DbClientActions } from "@/features/database/ui/state/dbClientContext";
import { swapContributions } from "@/foundation/ui/points";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { mount, run } from "@/foundation/ui/testing/render";
import ErView from "./ErView";

installMemoryStorage();

const connection = { id: 1, engine: "postgres", database: "app", environment: "dev", name: "db", updated_at: "" } as DbConnection;
const client = { projectId: 1, surfaceKey: "s", unsavedSurface: "u", narrow: false, worktreeOf: () => null, openTable: () => {} } as unknown as DbClientActions;
const column = (name: string, primary_key = false) => ({ name, type: "int", nullable: false, default: null, primary_key, comment: null });
const TABLES = [
  { name: "users", kind: "table", comment: null, columns: [column("id", true), column("age")], foreign_keys: [], unique_sets: [] },
  { name: "posts", kind: "table", comment: null, columns: [column("id", true), column("user_id")], foreign_keys: [{ columns: ["user_id"], ref_schema: null, ref_table: "users", ref_columns: ["id"], on_delete: null }], unique_sets: [] },
  { name: "logs", kind: "table", comment: null, columns: [column("id", true)], foreign_keys: [], unique_sets: [] },
] as unknown as DbErTable[];

test("ER 図の箱: 位置を読み終えてから出し、絞り込み・乗せたテーブルに合わせて作り直す（位置はそのまま）", async () => {
  onTestFinished(swapContributions([]));
  let sendLayout!: () => void;
  vi.stubGlobal("DOMMatrixReadOnly", class { m22 = 1; });
  vi.stubGlobal("fetch", async (url: string) => {
    const path = String(url);
    if (path.includes("/er-layout")) {
      await new Promise<void>((resolve) => (sendLayout = resolve));
      return Response.json({ users: { x: 10, y: 20 }, posts: { x: 300, y: 20 }, logs: { x: 10, y: 400 } });
    }
    if (path.endsWith("/er")) return Response.json({ names: TABLES.map((t) => t.name), tables: TABLES });
    return Response.json([]);
  });
  const tab: DbErTab = { key: "e", kind: "er", connection_id: 1, path: { database: "app", schema: "public" }, focus: null, depth: 1, names: null };
  const props = { tab };
  const m = await mount(() => (
    <DbClientContext.Provider value={client}>
      <ErView {...props} connection={connection} active onChange={() => {}} />
    </DbClientContext.Provider>
  ));
  const names = () => [...m.host.querySelectorAll(".db-er-node-name")].map((el) => el.textContent);
  const node = (name: string) => m.host.querySelector<HTMLElement>(`.react-flow__node[data-id="${name}"]`);
  await vi.waitFor(() => expect(m.host.querySelector(".db-er-canvas")).toBeTruthy());
  expect(names()).toEqual([]);

  await run(() => sendLayout());
  await vi.waitFor(() => expect(names()).toEqual(["users", "posts", "logs"]));
  expect(node("posts")?.style.transform).toBe("translate(300px,20px)");
  expect(node("users")?.textContent).toContain("age");

  // まわりだけに絞ると、つながりのない箱が消え、中心の箱に印が付く
  props.tab = { ...tab, focus: "users" };
  await m.draw();
  expect(names()).toEqual(["users", "posts"]);
  expect(node("users")?.querySelector(".db-er-node.center")).toBeTruthy();
  expect(node("posts")?.style.transform).toBe("translate(300px,20px)");

  // 乗せたら、その箱とつながった箱の見た目が変わり、離れたら戻る
  await run(() => node("users")!.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
  expect(node("users")?.querySelector(".tone-focus")).toBeTruthy();
  expect(node("posts")?.querySelector(".tone-near")).toBeTruthy();
  await run(() => node("users")!.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body })));
  expect(m.host.querySelector(".tone-focus")).toBeNull();
});
