import assert from "node:assert/strict";
import { test } from "vitest";
import { DEVICE_FORBIDDEN, MOBILE_DISABLED } from "@shared/foundation/api/deviceRefusals";
import { EMPTY_GROUP_LAYOUT } from "@shared/projects/groups";
import { makeProjectGroup } from "@shared/projects/testing";
import { createHostApi, loadProjectGroups, sameAccess } from "./hostApi";

/** いつも同じ答えを返す本体 */
const hostAnswering = (status: number, body: unknown) => createHostApi({ url: "https://host", token: "t" }, async () => new Response(JSON.stringify(body), { status }));

test("loadProjectGroups: 一覧をそのまま返し、グループのない本体（404・端末に開いていない）ではグループなしにする", async () => {
  const layout = { groups: [makeProjectGroup(1)], ungrouped_position: null };
  assert.deepEqual(await loadProjectGroups(hostAnswering(200, layout)), layout);
  assert.deepEqual(await loadProjectGroups(hostAnswering(404, { error: "ありません" })), EMPTY_GROUP_LAYOUT);
  assert.deepEqual(await loadProjectGroups(hostAnswering(403, { error: "断り", code: DEVICE_FORBIDDEN })), EMPTY_GROUP_LAYOUT);
});

test("loadProjectGroups: ほかの失敗は投げる（スマホ連携がオフの 403・本体の失敗・つながらない）", async () => {
  await assert.rejects(loadProjectGroups(hostAnswering(403, { error: "オフ", code: MOBILE_DISABLED })), { code: MOBILE_DISABLED });
  await assert.rejects(loadProjectGroups(hostAnswering(500, { error: "失敗" })), { status: 500 });
  const offline = createHostApi({ url: "https://host", token: "t" }, async () => {
    throw new TypeError("Network request failed");
  });
  await assert.rejects(loadProjectGroups(offline), TypeError);
});

test("sameAccess: URL が同じでも、登録し直してトークンが替わったら別の道", () => {
  const access = { url: "https://host", token: "t" };
  assert.equal(sameAccess(access, { ...access }), true);
  assert.equal(sameAccess(access, { ...access, token: "new" }), false);
  assert.equal(sameAccess(access, { ...access, url: "https://other" }), false);
});
