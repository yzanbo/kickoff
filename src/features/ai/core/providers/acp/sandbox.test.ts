// ACP の CLI をまるごと包む砂場（sandbox-exec）の決まりを作る純粋関数
import { test } from "vitest";
import assert from "node:assert/strict";
import type { SandboxPlan } from "@/features/ai/core/providers/types";
import { sbplString, seatbeltArgs, seatbeltPolicy, seatbeltProfile, seatbeltWritable } from "./sandbox";

const plan = (patch: Partial<SandboxPlan> = {}): SandboxPlan => ({
  writableDirs: ["/w", "/notes", "/private/tmp"],
  readOnlyDirs: ["/kickoff/uploads"],
  unsandboxedCommands: ["brew install:*"],
  proxyPort: null,
  deniedReadDirs: ["/notes/_ai-hidden"],
  ...patch,
});
const own = ["/Users/u/.gemini", "/Users/u/Library/Caches"];

test("決まり: 書ける場所は Kickoff の一覧・OS の一時フォルダと /dev・CLI の置き場。書かせない場所と見せない場所は後から止める", () => {
  const policy = seatbeltPolicy(plan({ commandTempDir: "/w/.kickoff-tmp" }), { ownDirs: own, planMode: false });
  assert.deepEqual(policy, {
    writable: ["/w", "/notes", "/private/tmp", "/w/.kickoff-tmp", "/private/var/folders", "/dev", ...own],
    readOnly: ["/kickoff/uploads"],
    deniedRead: ["/notes/_ai-hidden"],
  });
  assert.equal(
    seatbeltProfile(policy),
    [
      "(version 1)",
      "(allow default)",
      "(deny file-write*)",
      '(allow file-write* (subpath "/w") (subpath "/notes") (subpath "/private/tmp") (subpath "/w/.kickoff-tmp") (subpath "/private/var/folders") (subpath "/dev") (subpath "/Users/u/.gemini") (subpath "/Users/u/Library/Caches"))',
      '(deny file-write* (subpath "/kickoff/uploads"))',
      '(deny file-read* file-write* (subpath "/notes/_ai-hidden"))',
    ].join("\n"),
  );
});

test("計画モード: 書けるのは CLI の置き場と一時フォルダだけ（作業場所・ノートフォルダは書かせない）", () => {
  const policy = seatbeltPolicy(plan(), { ownDirs: own, planMode: true });
  assert.deepEqual(policy.writable, ["/private/tmp", "/private/var/folders", "/dev", ...own]);
  assert.equal(seatbeltWritable(policy, "/w/a.ts"), false);
  assert.equal(seatbeltWritable(policy, "/Users/u/.gemini/antigravity-cli/brain/plan.md"), true);
  assert.equal(seatbeltWritable(policy, "/notes/_ai-hidden/x.md"), false);
});

test("書けるか: 書ける場所の中だけ。書かせない場所・見せない場所は中でも書けない", () => {
  const policy = seatbeltPolicy(plan({ readOnlyDirs: ["/private/tmp/user-project"] }), { ownDirs: own, planMode: false });
  assert.equal(seatbeltWritable(policy, "/w/src/a.ts"), true);
  assert.equal(seatbeltWritable(policy, "/w"), true);
  assert.equal(seatbeltWritable(policy, "/wx/a.ts"), false, "名前の頭が同じだけのフォルダは外");
  assert.equal(seatbeltWritable(policy, "/Users/u/.zshrc"), false);
  assert.equal(seatbeltWritable(policy, "/private/tmp/user-project/a.ts"), false);
  assert.equal(seatbeltWritable(policy, "/private/tmp/other.txt"), true);
  assert.equal(seatbeltWritable(policy, "/notes/_ai-hidden/secret.md"), false);
});

test("決まりの文字列: \\ と \" は \\ を付けて書き、制御文字のパスは決まりを作らずに失敗にする", () => {
  assert.equal(sbplString('/a "b"\\c'), '"/a \\"b\\"\\\\c"');
  assert.equal(sbplString("/日本語 のフォルダ"), '"/日本語 のフォルダ"');
  assert.throws(() => sbplString("/a\nb"), /砂場の決まりに書けない文字/);
  assert.throws(() => seatbeltProfile({ writable: ["/a\u0000"], readOnly: [], deniedRead: [] }), /砂場の決まりに書けない文字/);
});

test("起動の引数: sandbox-exec -p <決まり> <CLI の実体> <CLI の引数>", () => {
  assert.deepEqual(seatbeltArgs("(version 1)", "/opt/agy", ["acp", "--process-per-session"]), ["-p", "(version 1)", "/opt/agy", "acp", "--process-per-session"]);
});
