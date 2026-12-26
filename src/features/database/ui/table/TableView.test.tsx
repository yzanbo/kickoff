import { expect, onTestFinished, test, vi } from "vitest";
import type { DbConnection, DbRowFilter } from "@shared/database/types";
import type { DbTableTab } from "@/features/database/ui/dbClientTabs";
import { DbClientContext, type DbClientActions } from "@/features/database/ui/state/dbClientContext";
import { swapContributions } from "@/foundation/ui/points";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { mount, run } from "@/foundation/ui/testing/render";
import { TableView } from "./TableView";

installMemoryStorage();

const connection = { id: 1, engine: "postgres", database: "app", environment: "dev", name: "db", write_check: "dangerous", read_only: false } as DbConnection;
const client = { projectId: 1, surfaceKey: "s", unsavedSurface: "u", narrow: false, worktreeOf: () => null } as unknown as DbClientActions;
const tabWith = (filter: DbRowFilter | undefined): DbTableTab => ({ key: "t", kind: "table", connection_id: 1, path: { database: "app", schema: "public" }, name: "docs", object: "table", filter });
const FILTER: DbRowFilter = { filters: [{ column: "id", op: "eq", value: "1" }], where: null };

async function open() {
  onTestFinished(swapContributions([]));
  const counting: ((count: number) => void)[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    const path = String(url);
    if (path.endsWith("/count")) return Response.json({ count: await new Promise<number>((resolve) => counting.push(resolve)) });
    if (path.endsWith("/rows")) return Response.json({ columns: [{ name: "id", type: "int" }, { name: "title", type: "text" }], rows: [[1, "甲"], [2, "乙"]], truncated: false, affected: null, duration_ms: 1, in_transaction: false });
    if (path.endsWith("/table")) {
      const column = (name: string, primary_key: boolean) => ({ name, type: "text", nullable: false, default: null, primary_key, comment: null });
      return Response.json({ kind: "table", columns: [column("id", true), column("title", false)], indexes: [], foreign_keys: [], referenced_by: [], triggers: [], ddl: null, estimated_rows: null, size_bytes: null, comment: null });
    }
    return Response.json([]);
  });
  let filter: DbRowFilter | undefined;
  const m = await mount(() => (
    <DbClientContext.Provider value={client}>
      <TableView tab={tabWith(filter)} connection={connection} active onFilter={() => {}} />
    </DbClientContext.Provider>
  ));
  const button = (text: string) => [...m.host.querySelectorAll("button")].find((b) => b.textContent?.includes(text));
  const cell = (row: number, col: number) => m.host.querySelectorAll(".db-grid-row")[row]?.querySelectorAll('[role="gridcell"]')[col];
  await vi.waitFor(() => expect(cell(1, 1)?.textContent).toBe("乙"));
  await vi.waitFor(() => expect(button("行を足す")?.disabled).toBe(false));
  return {
    m,
    button,
    cell,
    text: () => m.host.textContent ?? "",
    editor: () => m.host.querySelector<HTMLTextAreaElement>(".db-grid-editor"),
    picked: () => m.host.querySelector(".db-grid-cell.picked"),
    pick: (row: number, col: number) => run(() => cell(row, col)!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))),
    startEdit: (row: number, col: number) => run(() => cell(row, col)!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))),
    click: (text: string) => run(() => button(text)!.click()),
    finishCount: (index: number, count: number) => run(() => counting[index](count)),
    setFilter: (next: DbRowFilter | undefined) => ((filter = next), m.draw()),
  };
}

test("数え終わったら、その行数を出す", async () => {
  const t = await open();
  await t.click("正確に数える");
  await t.finishCount(0, 1_234);
  expect(t.text()).toContain("1,234 行");
});

test("数えている間に絞り込みを変えたら、前の絞り込みの行数は出さない", async () => {
  const t = await open();
  await t.click("正確に数える");
  await t.setFilter(FILTER);
  await t.finishCount(0, 1_234);
  expect(t.text()).not.toContain("1,234 行");
  // 変えたあとの絞り込みで数え直せる
  await t.click("正確に数える");
  await t.finishCount(1, 56);
  expect(t.text()).toContain("当てはまる行 56 行");
});

test("選んだセルの行を詳細に出し、結果が変わったら選んだセルも書き直し中の欄も外す", async () => {
  const t = await open();
  await t.click("行の詳細");
  expect(t.text()).toContain("セルを押すと、その行の詳細を出します");
  await t.pick(1, 1);
  expect(t.picked()?.textContent).toBe("乙");
  expect(t.text()).not.toContain("セルを押すと、その行の詳細を出します");
  await t.startEdit(1, 1);
  expect(t.editor()?.value).toBe("乙");

  await t.setFilter(FILTER);
  await vi.waitFor(() => expect(t.picked()).toBeNull());
  expect(t.editor()).toBeNull();
  expect(t.text()).toContain("セルを押すと、その行の詳細を出します");
});

test("行を足すと、足した行の頭のセルを選んで表にピントを置き、取り消すと選びも外れる", async () => {
  const t = await open();
  await t.click("行の詳細");
  await t.click("行を足す");
  expect(t.cell(2, 0)?.classList.contains("picked")).toBe(true);
  expect(document.activeElement?.classList.contains("db-grid")).toBe(true);
  expect(t.text()).not.toContain("セルを押すと、その行の詳細を出します");

  answerConfirm(true);
  await t.click("取り消す");
  await vi.waitFor(() => expect(t.cell(2, 0)).toBeUndefined());
  expect(t.picked()).toBeNull();
  expect(t.text()).toContain("セルを押すと、その行の詳細を出します");
});
