import assert from "node:assert/strict";
import { test } from "vitest";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { projectLeaveScope, projectWindows } from "./trashChoices";

test("projectLeaveScope: 登録された別ウィンドウと、そのプロジェクトの文書だけを確かめる（番号のつながるほかのプロジェクトは入れない）", () => {
  useTestContributions([projectWindows.item({ id: "a", heads: (id) => [`/popout/a?project=${id}`] }), projectWindows.item({ id: "b", heads: () => [] })]);
  const scope = projectLeaveScope(1);
  assert.deepEqual(scope.windows, ["/popout/a?project=1"]);
  assert.ok(scope.under.some((head) => "1:仕様.md".startsWith(head)));
  assert.ok(!scope.under.some((head) => "12:仕様.md".startsWith(head)));
});
