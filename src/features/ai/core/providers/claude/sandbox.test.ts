import assert from "node:assert/strict";
import { test } from "vitest";
import { claudeSandbox, claudeSandboxOption } from "./sandbox";

test("Claude Code の砂場: 書く場所だけを絞り、外で流し直す道は切る。この Mac の中の接続・ソケット・システムのサービスは通し、通信は Kickoff の中継へ", () => {
  const s = claudeSandbox({ writableDirs: ["/w"], readOnlyDirs: ["/r"], unsandboxedCommands: ["brew install:*"], proxyPort: 1234 });
  assert.equal(s.enabled, true);
  assert.equal(s.failIfUnavailable, true);
  assert.equal(s.allowUnsandboxedCommands, false);
  assert.deepEqual(s.excludedCommands, ["brew install:*"]);
  assert.deepEqual(s.filesystem, { allowWrite: ["/w"], denyWrite: ["/r"] });
  assert.deepEqual(s.network, { allowLocalBinding: true, allowAllUnixSockets: true, allowMachLookup: ["*"], httpProxyPort: 1234 });
  // 中継がなければ Claude Code の中継のまま（承認は canUseTool が聞かずに許す）
  assert.equal(claudeSandbox({ writableDirs: [], readOnlyDirs: [], unsandboxedCommands: [], proxyPort: null }).network?.httpProxyPort, undefined);
});

test("Claude Code の砂場: AI に見せないノートの場所は読みも止める（denyRead。なければ付けない）", () => {
  const s = claudeSandbox({ writableDirs: ["/w"], readOnlyDirs: ["/r"], unsandboxedCommands: [], proxyPort: null, deniedReadDirs: ["/notes/_ai-hidden"] });
  assert.deepEqual(s.filesystem, { allowWrite: ["/w"], denyWrite: ["/r"], denyRead: ["/notes/_ai-hidden"] });
  assert.equal(claudeSandbox({ writableDirs: [], readOnlyDirs: [], unsandboxedCommands: [], proxyPort: null, deniedReadDirs: [] }).filesystem?.denyRead, undefined);
});

test("Claude Code の砂場: 保存先は denyRead で読みを止め、中の例外は allowRead で戻す。書きは、中に書ける例外がないときだけ denyWrite に入れる（denyWrite の中を書けるように戻す設定がない）", () => {
  const store = { dir: "/kf", readable: ["/kf/bin", "/kf/uploads"], writable: ["/kf/trash"] };
  const base = { writableDirs: ["/w", "/kf/trash"], readOnlyDirs: ["/kf/uploads"], unsandboxedCommands: [], proxyPort: null, deniedReadDirs: ["/kf/_ai-hidden"] };
  assert.deepEqual(claudeSandbox({ ...base, store }).filesystem, {
    allowWrite: ["/w", "/kf/trash"],
    denyWrite: ["/kf/uploads"],
    denyRead: ["/kf/_ai-hidden", "/kf"],
    allowRead: ["/kf/bin", "/kf/uploads", "/kf/trash"],
  });
  assert.deepEqual(claudeSandbox({ ...base, writableDirs: ["/w"], store: { ...store, writable: [] } }).filesystem, {
    allowWrite: ["/w"],
    denyWrite: ["/kf/uploads", "/kf"],
    denyRead: ["/kf/_ai-hidden", "/kf"],
    allowRead: ["/kf/bin", "/kf/uploads"],
  });
});

test("Claude Code の砂場: 中に書ける例外がある保存先を書ける場所が含むときは、guard が作った書かせない項目（unwritable）を denyWrite に入れる", () => {
  const store = { dir: "/home/kf", readable: ["/home/kf/uploads"], writable: ["/home/kf/trash"], unwritable: ["/home/kf/kickoff.db", "/home/kf/token", "/home/kf/uploads"] };
  const s = claudeSandbox({ writableDirs: ["/home", "/home/kf/trash"], readOnlyDirs: ["/home/kf/uploads"], unsandboxedCommands: [], proxyPort: null, store });
  assert.deepEqual(s.filesystem?.denyWrite, ["/home/kf/uploads", "/home/kf/kickoff.db", "/home/kf/token"]);
  // 中に書ける例外がなければ丸ごと（unwritable は見ない）
  assert.deepEqual(claudeSandbox({ writableDirs: ["/home"], readOnlyDirs: [], unsandboxedCommands: [], proxyPort: null, store: { ...store, writable: [] } }).filesystem?.denyWrite, ["/home/kf"]);
});

test("利用者が砂場オフを選んだら Claude Code の設定も無効にし、省略時は従来どおりにする", () => {
  const sandbox = { writableDirs: ["/w"], readOnlyDirs: [], unsandboxedCommands: [], proxyPort: null };
  assert.deepEqual(claudeSandboxOption(sandbox, true), { enabled: false });
  assert.equal(claudeSandboxOption(sandbox, false)?.enabled, true);
  assert.equal(claudeSandboxOption(null, undefined), undefined);
});
