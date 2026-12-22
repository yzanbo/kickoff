import assert from "node:assert/strict";
import { test } from "vitest";
import { isRouteUnder } from "./popoutRoutes";

test("isRouteUnder: 同じ行き先か、頭の後ろに次の項目が続くものだけ（番号の途中までの一致は選ばない）", () => {
  const heads = ["/popout/taskRelated?projectId=1&number=1", "/popout/taskRelatedTab?projectId=1&number=1"];
  assert.equal(isRouteUnder("/popout/taskRelated?projectId=1&number=1", heads), true);
  assert.equal(isRouteUnder("/popout/taskRelatedTab?projectId=1&number=1&id=a", heads), true);
  assert.equal(isRouteUnder("/popout/taskRelated?projectId=1&number=12", heads), false);
  assert.equal(isRouteUnder("/popout/taskRelatedTab?projectId=1&number=12&id=a", heads), false);
  assert.equal(isRouteUnder("/popout/taskRelated?projectId=1&number=1", []), false);
});
