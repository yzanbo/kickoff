import assert from "node:assert/strict";
import { test } from "vitest";
import { initialSourceKey, sourceLabel, sourceOptions } from "./sourceModel";

test("録る音の一覧: Mac の音すべて → 前回の動いていないアプリ → 動いているアプリ → なし。初めは前回の音", () => {
  const apps = [{ bundle_id: "com.google.Chrome", name: "Google Chrome" }];
  const last = { kind: "app" as const, bundle_id: "us.zoom.xos", name: "zoom.us" };
  const options = sourceOptions(apps, last);
  assert.deepEqual(
    options.map((o) => [o.key, o.label]),
    [
      ["all", "Mac の音すべて"],
      ["app:us.zoom.xos", "zoom.us の音（起動を待ちます）"],
      ["app:com.google.Chrome", "Google Chrome の音"],
      ["none", "なし（マイクだけ）"],
    ],
  );
  assert.equal(initialSourceKey(options, last), "app:us.zoom.xos");
  assert.equal(initialSourceKey(sourceOptions(apps, null), null), "all");
  // 前回のアプリが動いていれば、待つ行は足さない（動いているアプリの並びのまま）
  assert.deepEqual(
    sourceOptions([...apps, { bundle_id: "us.zoom.xos", name: "zoom.us" }], last).map((o) => [o.key, o.label]),
    [
      ["all", "Mac の音すべて"],
      ["app:com.google.Chrome", "Google Chrome の音"],
      ["app:us.zoom.xos", "zoom.us の音"],
      ["none", "なし（マイクだけ）"],
    ],
  );
});

test("録る音の呼び名: 英字で終わるアプリの名前だけ「の」の前に空白を入れる", () => {
  assert.equal(sourceLabel({ kind: "app", bundle_id: "us.zoom.xos", name: "zoom.us" }), "zoom.us の音");
  assert.equal(sourceLabel({ kind: "app", bundle_id: "com.apple.systempreferences", name: "システム設定" }), "システム設定の音");
  assert.equal(sourceLabel({ kind: "none" }), "なし（マイクだけ）");
});
