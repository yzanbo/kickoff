import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { deniedWritePaths, sandboxDeniedNote } from "./sandboxDenied";
import type { SandboxPlan } from "@/features/ai/core/index";

test("出力から断られた場所を読む（zsh・bash のリダイレクト・コマンド・Python・Node の形。重なりは 1 つ）", () => {
  const out = [
    "(eval):1: operation not permitted: /Users/a/main.txt",
    "touch: /Users/a/x.txt: Operation not permitted",
    "bash: /Users/a/y.txt: Operation not permitted",
    "PermissionError: [Errno 1] Operation not permitted: '/Users/a/py.txt'",
    "Error: EPERM: operation not permitted, open '/Users/a/node.txt'",
    "touch: /Users/a/x.txt: Operation not permitted",
  ].join("\n");
  assert.deepEqual(deniedWritePaths(out).sort(), ["/Users/a/main.txt", "/Users/a/node.txt", "/Users/a/py.txt", "/Users/a/x.txt", "/Users/a/y.txt"]);
  assert.deepEqual(deniedWritePaths("ok\nexit=0"), []);
});

test("説明: ほかの作業場所は守りの断る文、外は Edit を案内、書ける場所の中なら砂場が守るファイル。読めなければ null", async () => {
  const work = tempDir({ real: true });
  const other = tempDir({ real: true });
  const sandbox: SandboxPlan = { writableDirs: [work], readOnlyDirs: [], unsandboxedCommands: [], proxyPort: null };
  const judge = async (target: string) =>
    target.startsWith(other) ? { kind: "deny" as const, reason: "同じリポジトリの別の作業場所です（提案してください）" } : { kind: "ask" as const, title: "", description: "", deniedReason: "" };
  const out = [`(eval):1: operation not permitted: ${path.join(other, "a.txt")}`, `touch: /Users/nobody/.zshrc: Operation not permitted`, `touch: ${path.join(work, ".claude", "settings.json")}: Operation not permitted`].join("\n");
  const note = await sandboxDeniedNote(out, sandbox, judge);
  assert.ok(note);
  assert.match(note, /Kickoff の砂場が/);
  assert.match(note, /試し直しても通りません/);
  assert.match(note, /a\.txt: 同じリポジトリの別の作業場所です/);
  assert.match(note, /\.zshrc: 書ける場所の外です。.*Edit \/ Write/);
  assert.match(note, /settings\.json: 砂場がいつも書かせないファイル/);
  // 判定がなければ外として案内する
  assert.match((await sandboxDeniedNote(out, sandbox, null)) ?? "", /a\.txt: 書ける場所の外です/);
  assert.equal(await sandboxDeniedNote("exit=0", sandbox, judge), null);
});

test("説明: 保存先の中（例外の外）は、書ける場所の中でも読み書きできない場所として説明し、例外の中はふつうの説明", async () => {
  const tmp = tempDir({ real: true });
  const store = path.join(tmp, "kf");
  const sandbox: SandboxPlan = {
    writableDirs: [tmp],
    readOnlyDirs: [],
    unsandboxedCommands: [],
    proxyPort: null,
    store: { dir: store, readable: [path.join(store, "uploads")], writable: [path.join(store, "trash")] },
  };
  const note = await sandboxDeniedNote(`cat: ${path.join(store, "token")}: Operation not permitted\ntouch: ${path.join(store, "trash", ".git")}: Operation not permitted`, sandbox, null);
  assert.match(note ?? "", /token: Kickoff の保存先か AI に見せないノートなので、読むことも書くこともできません/);
  assert.match(note ?? "", /\.git: 砂場がいつも書かせないファイル/);
});
