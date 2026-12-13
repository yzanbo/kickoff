import assert from "node:assert/strict";
import { test } from "vitest";
import { defaultObjectPath } from "./defaultPath";

test("defaultObjectPath: いまつないでいる DB、なければ一覧の初め。スキーマは PostgreSQL（スキーマの階層がある）なら public", () => {
  assert.deepEqual(defaultObjectPath({ databases: ["app", "postgres"], current: "postgres", has_schemas: true }), { database: "postgres", schema: "public" });
  assert.deepEqual(defaultObjectPath({ databases: ["main", "extra"], current: null, has_schemas: false }), { database: "main", schema: null });
  assert.deepEqual(defaultObjectPath({ databases: [], current: null, has_schemas: false }), { database: null, schema: null });
});
