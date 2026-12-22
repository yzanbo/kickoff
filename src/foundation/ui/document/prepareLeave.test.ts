import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { openDirtyDocument } from "@/foundation/ui/testing/openUnsaved";
import { prepareLeave } from "./prepareLeave";

const scope = { windows: ["/popout/x?project=1"], under: ["1:タスク/"] };

test("prepareLeave: アプリの中では全部のウィンドウの確かめを頼み、終え方をその番号で伝える。やめたら null", async () => {
  const prepare = vi.fn(async (): Promise<number | null> => 7);
  const finish = vi.fn(async () => {});
  vi.stubGlobal("window", { kickoff: { leave: { prepare, finish } } });
  const leave = await prepareLeave(scope, "消します。");
  assert.deepEqual(prepare.mock.calls, [[scope, "消します。"]]);
  await leave?.close();
  await leave?.release();
  assert.deepEqual(finish.mock.calls, [[7, "close"], [7, "release"]]);
  prepare.mockResolvedValue(null);
  assert.equal(await prepareLeave(scope, "消します。"), null);
});

test("prepareLeave: ブラウザで開いた画面では、このウィンドウの範囲の中だけを見る（なければ聞かずに進む）", async () => {
  vi.stubGlobal("window", {});
  const other = openDirtyDocument({ key: "1:ほか/a.md" });
  assert.ok(await prepareLeave(scope, "消します。"));
  assert.equal(other.discarded, false);
});
