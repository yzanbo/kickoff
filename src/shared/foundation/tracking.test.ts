import assert from "node:assert/strict";
import { test } from "vitest";
import { headRemoteOf, OUTSIDE, publishRemoteOf, shownRemoteOf } from "./tracking";

test("公開するリモート: origin があれば origin、なければ 1 つだけのリモート。2 つ以上で origin がなければ決めない", () => {
  assert.equal(publishRemoteOf(["fork", "origin"]), "origin");
  assert.equal(publishRemoteOf(["github"]), "github");
  assert.equal(publishRemoteOf(["fork", "github"]), null);
  assert.equal(publishRemoteOf([]), null);
});

test("PR を出すリモート: 同じ名前を追いかけていればそのリモート（消えたあとも）、名前がずれていれば公開するリモート", () => {
  const remotes = ["hub", "fork"];
  assert.equal(headRemoteOf("feat", { remote: "fork", branch: "feat", gone: false }, [...remotes, "origin"]), "fork");
  assert.equal(headRemoteOf("feat", { remote: "fork", branch: "feat", gone: true }, remotes), "fork");
  assert.equal(headRemoteOf("feat", { remote: "fork", branch: "develop", gone: false }, remotes), null);
  assert.equal(headRemoteOf("feat", { remote: "fork", branch: "develop", gone: false }, [...remotes, "origin"]), "origin");
  assert.equal(headRemoteOf("feat", null, ["hub"]), "hub");
  assert.equal(headRemoteOf("feat", OUTSIDE, ["origin"]), null);
});

test("見せるリモートの名前: 一覧の長いものから当て、一覧になければ「/」の前。「/」のない名前は削らない", () => {
  assert.deepEqual(["team/x/main", "gone/feat/a", "main"].map((name) => shownRemoteOf(name, ["team", "team/x"])), ["team/x", "gone", "main"]);
});
