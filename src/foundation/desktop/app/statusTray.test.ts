import assert from "node:assert/strict";
import { test } from "vitest";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { createStatusTray, type HelperProcess, type StatusTrayOptions } from "./statusTray";

/** 偽の補助コマンド（書かれた行を覚え、出力・終わりをテストから起こす） */
function fakeHelper() {
  const written: string[] = [];
  const listeners = { line: [] as ((l: string) => void)[], stderr: [] as ((l: string) => void)[], exit: [] as Parameters<HelperProcess["onExit"]>[0][] };
  let ended = false;
  const proc: HelperProcess = {
    writeLine: (line) => void written.push(line),
    end: () => void (ended = true),
    onLine: (fn) => void listeners.line.push(fn),
    onStderr: (fn) => void listeners.stderr.push(fn),
    onExit: (fn) => void listeners.exit.push(fn),
  };
  return {
    proc,
    written,
    ended: () => ended,
    say: (line: string) => listeners.line.forEach((fn) => fn(line)),
    complain: (line: string) => listeners.stderr.forEach((fn) => fn(line)),
    exit: (detail: { code?: number | null; signal?: string | null; error?: Error | null } = {}) =>
      listeners.exit.forEach((fn) => fn({ code: detail.code ?? 1, signal: detail.signal ?? null, error: detail.error ?? null })),
  };
}

function setup(overrides: Partial<StatusTrayOptions> = {}) {
  const clock = manualClock();
  const helpers: ReturnType<typeof fakeHelper>[] = [];
  const messages: unknown[] = [];
  const logs: string[] = [];
  const tray = createStatusTray({
    helper: "/x/kickoff-menubar",
    onMessage: (m) => void messages.push(m),
    log: (m) => void logs.push(m),
    clock,
    exists: () => true,
    start: () => {
      const helper = fakeHelper();
      helpers.push(helper);
      return helper.proc;
    },
    ...overrides,
  });
  return { tray, clock, helpers, messages, logs };
}

test("createStatusTray: 指示を 1 行の JSON で送り、同じものは送り直さない。届いた行は JSON にして渡し、読めない行は記録に書く", () => {
  const { tray, helpers, messages, logs } = setup();
  tray.show({ type: "state", n: 1 });
  tray.show({ type: "state", n: 1 });
  tray.show({ type: "state", n: 2 });
  assert.deepEqual(helpers[0]?.written, ['{"type":"state","n":1}', '{"type":"state","n":2}']);
  helpers[0]?.say('{"type":"select","id":"x"}');
  helpers[0]?.say("壊れた行");
  helpers[0]?.complain("警告");
  assert.deepEqual(messages, [{ type: "select", id: "x" }]);
  assert.equal(logs.length, 2);
});

test("createStatusTray: 落ちたら間を空けて起こし直し、最後の指示を送り直す。続けて落ちたら諦める", async () => {
  const { tray, clock, helpers } = setup();
  tray.show({ type: "state", n: 1 });
  helpers[0]?.exit({ code: 1 });
  assert.equal(helpers.length, 1);
  await clock.advance(500);
  assert.equal(helpers.length, 2);
  assert.deepEqual(helpers[1]?.written, ['{"type":"state","n":1}']);
  helpers[1]?.exit({ signal: "SIGKILL" });
  await clock.advance(2_000);
  helpers[2]?.exit({ code: 1 });
  // 5 分に 3 回落ちたので、もう起こさない
  await clock.advance(60_000);
  assert.equal(helpers.length, 3);
});

test("createStatusTray: 起動できない・補助コマンドがないときは記録に書いて諦める（show は何もしない）", async () => {
  const failed = setup();
  failed.helpers[0]?.exit({ error: new Error("spawn EACCES") });
  await failed.clock.advance(60_000);
  assert.equal(failed.helpers.length, 1);
  assert.match(failed.logs.join("\n"), /起動できません/);

  const missing = setup({ exists: () => false });
  missing.tray.show({ type: "state" });
  assert.equal(missing.helpers.length, 0);
  assert.match(missing.logs.join("\n"), /ありません/);
});

test("createStatusTray: close で標準入力を閉じ、そのあと終わっても起こし直さない", async () => {
  const { tray, clock, helpers } = setup();
  tray.close();
  assert.equal(helpers[0]?.ended(), true);
  helpers[0]?.exit({ code: 0 });
  await clock.advance(60_000);
  assert.equal(helpers.length, 1);
});

test("createStatusTray: その場かぎりの指示は覚えた指示の重ねとは別に送り、起こし直しても送り直さない", async () => {
  const { tray, helpers, clock } = setup();
  tray.show({ type: "state", n: 1 });
  tray.post({ type: "openMenu" });
  tray.post({ type: "openMenu" });
  assert.deepEqual(helpers[0]?.written, ['{"type":"state","n":1}', '{"type":"openMenu"}', '{"type":"openMenu"}']);
  helpers[0]?.exit();
  tray.post({ type: "openMenu" });
  await clock.advance(60_000);
  assert.deepEqual(helpers[1]?.written, ['{"type":"state","n":1}']);
});
