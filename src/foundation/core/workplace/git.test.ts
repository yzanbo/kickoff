import assert from "node:assert/strict";
import { test } from "vitest";
import { bareRemote, gitRepo } from "@/foundation/core/testing/gitRepo";
import { git, literalUrl } from "./git";

test("literalUrl: 書き換えを通したあとの URL を、もう一度書き換えずに使う", async () => {
  const { dir, git: run } = gitRepo({ files: { "a.txt": "a\n" } });
  const remote = bareRemote();
  run("push", "-q", remote, "main");
  // 書き換えたあとの URL にも、同じ決まりが当たる設定
  run("config", `url.${remote}.insteadOf`, remote.slice(0, 4));
  await assert.rejects(git(dir).run(["ls-remote", remote]));
  assert.match(await git(dir).run([...literalUrl(remote), "ls-remote", remote]), /refs\/heads\/main/);
  assert.deepEqual(literalUrl("https://example.com/r?a=b"), []);
});
