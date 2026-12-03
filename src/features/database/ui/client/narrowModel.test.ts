import assert from "node:assert/strict";
import { test } from "vitest";
import { DB_MAIN_KEEP, dbNarrowWidth } from "./narrowModel";

test("dbNarrowWidth: 右サイドバー・チャットの右の欄・別ウィンドウは一覧の幅によらず 720", () => {
  assert.equal(dbNarrowWidth({ kind: "side", projectId: 1 }, 260), 720);
  assert.equal(dbNarrowWidth({ kind: "window", projectId: 1 }, 400), 720);
  assert.equal(dbNarrowWidth({ kind: "chat", chatId: 3 }, 260), 720);
});

test("dbNarrowWidth: 全 DB の右は、左の一覧のいまの幅の横に中身の幅が残らないときだけ狭い扱い（714px なら既定の一覧の幅で並べる）", () => {
  const all = { kind: "all", projectId: 1 } as const;
  assert.equal(dbNarrowWidth(all, 260), 260 + DB_MAIN_KEEP);
  assert.ok(714 >= dbNarrowWidth(all, 260));
  // 一覧を広げていれば、そのぶん早く重ねる
  assert.ok(714 < dbNarrowWidth(all, 400));
});
