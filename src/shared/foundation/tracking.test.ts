import assert from "node:assert/strict";
import { test } from "vitest";
import { publishRemoteOf } from "./tracking";

test("公開するリモート: origin があれば origin、なければ 1 つだけのリモート。2 つ以上で origin がなければ決めない", () => {
  assert.equal(publishRemoteOf(["fork", "origin"]), "origin");
  assert.equal(publishRemoteOf(["github"]), "github");
  assert.equal(publishRemoteOf(["fork", "github"]), null);
  assert.equal(publishRemoteOf([]), null);
});
