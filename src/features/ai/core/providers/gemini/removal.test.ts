// agy の会話を消す手順（--dry-run で対象を確かめる → 消す → 残ったフォルダを消す）と、知らない答えのときに何も消さないこと。本物の agy・~/.gemini は触らない
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import { CommandError } from "@/foundation/core/system/exec";
import { fakeAgyConversations } from "@/features/ai/core/providers/testing/agyConversations";
import { agyCleanTargets, agySessionRemoval } from "./removal";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const MAIN = id(1);

function prepare(opts: { executable?: string | null } = {}) {
  const agy = fakeAgyConversations();
  const removal = agySessionRemoval({ executable: () => (opts.executable === undefined ? "agy" : opts.executable), env: {}, agyDir: agy.agyDir, run: agy.run, titles: async () => new Map([[MAIN, "題名"]]) });
  const saved: string[][] = [];
  const guards = { stillUnused: () => true, relativesInUse: () => false, saveLeftovers: (ids: string[]) => void saved.push(ids) };
  return { agy, removal, saved, guards, deletes: () => agy.calls.filter((args) => args.includes("--yes")) };
}

test("消す: 対象を確かめてから消し、agy が残すフォルダも消す。もうない会話は、残ったフォルダだけ消して「消えた」とする", async () => {
  const { agy, removal, guards } = prepare();
  agy.add(MAIN);
  agy.add(id(2));
  assert.deepEqual(await removal.remove(MAIN, guards), { kind: "gone" });
  assert.deepEqual(agy.calls, [["conversations", "clean", "--dry-run", MAIN], ["conversations", "clean", "--yes", MAIN]]);
  assert.deepEqual([agy.exists(MAIN), fs.existsSync(agy.brainOf(MAIN))], [false, false]);
  assert.deepEqual([agy.exists(id(2)), fs.existsSync(agy.brainOf(id(2)))], [true, true]);

  fs.mkdirSync(agy.brainOf(MAIN));
  assert.deepEqual(await removal.remove(MAIN, guards), { kind: "gone" });
  assert.equal(fs.existsSync(agy.brainOf(MAIN)), false);
});

test("サブエージェントは孫まで先に控え、親を消したあとに残ったフォルダを消せる。親がある間は消さない", async () => {
  const { agy, removal, guards, saved } = prepare();
  agy.add(id(3));
  agy.add(id(2), [id(3)]);
  agy.add(MAIN, [id(2)]);
  assert.deepEqual(await removal.removeLeftover?.(id(2), MAIN), { kind: "in_use" });
  assert.deepEqual(await removal.remove(MAIN, guards), { kind: "gone" });
  assert.deepEqual(saved, [[id(2), id(3)]]);
  assert.ok(fs.existsSync(agy.brainOf(id(2))));
  for (const child of saved[0]) assert.deepEqual(await removal.removeLeftover?.(child, MAIN), { kind: "gone" });
  assert.deepEqual([id(2), id(3)].map((x) => fs.existsSync(agy.brainOf(x))), [false, false]);
});

test("サブエージェントを持つ会話は、写した会話どうしのどれかが使われていれば残す", async () => {
  const { agy, removal, guards, saved, deletes } = prepare();
  agy.add(id(2));
  agy.add(MAIN, [id(2)]);
  assert.deepEqual(await removal.remove(MAIN, { ...guards, relativesInUse: () => true }), { kind: "kept", reason: "referenced" });
  assert.deepEqual([saved, deletes()], [[], []]);
});

test("命令を出す直前に使われていたら、何もしない", async () => {
  const { agy, removal, guards, deletes } = prepare();
  agy.add(MAIN);
  assert.deepEqual(await removal.remove(MAIN, { ...guards, stillUnused: () => false }), { kind: "in_use" });
  assert.deepEqual([deletes(), agy.exists(MAIN)], [[], true]);
  // もうない会話でも、使われているならフォルダを消さない
  fs.mkdirSync(agy.brainOf(id(9)), { recursive: true });
  assert.deepEqual(await removal.remove(id(9), { ...guards, stillUnused: () => false }), { kind: "in_use" });
  assert.ok(fs.existsSync(agy.brainOf(id(9))));
});

test("対象の表が知らない形・ほかの会話まで入っている・ID が UUID でないときは、消す命令を 1 回も出さない", async () => {
  const table = (...ids: string[]) => `Matched ${ids.length} conversation(s) to delete (1 KB on disk):\n  ID  SIZE\n${ids.map((x) => `  ${x}  1 KB`).join("\n")}\n`;
  for (const answer of ["", "ok", table(id(7)), table(MAIN, id(7)), `Matched 3 conversation(s) to delete:\n  ${MAIN}  1 KB\n`]) {
    const { agy, removal, guards, deletes } = prepare();
    agy.add(MAIN);
    agy.interrupt((args) => (args.includes("--dry-run") ? answer : undefined));
    assert.deepEqual(await removal.remove(MAIN, guards), { kind: "kept", reason: "unknown_answer" }, answer);
    assert.deepEqual([deletes(), agy.exists(MAIN)], [[], true]);
  }
  const { agy, removal, guards } = prepare();
  assert.deepEqual(await removal.remove("../x", guards), { kind: "kept", reason: "unknown_answer" });
  assert.deepEqual(agy.calls, []);
});

test("agy が会話の置き場を変えたと見えるとき（本体はないのに、対象には出る）は、消さない", async () => {
  const { agy, removal, guards, deletes } = prepare();
  agy.add(id(2));
  agy.interrupt((args) => (args.includes("--dry-run") ? `Matched 1 conversation(s) to delete:\n  ${MAIN}  1 KB\n` : undefined));
  fs.mkdirSync(agy.brainOf(MAIN), { recursive: true });
  assert.deepEqual(await removal.remove(MAIN, guards), { kind: "kept", reason: "unknown_answer" });
  assert.deepEqual([deletes(), fs.existsSync(agy.brainOf(MAIN))], [[], true]);
});

test("成功と答えても本体が残っていれば（開いている会話など）、フォルダも残す。失敗と答えても本体が消えていれば「消えた」とする", async () => {
  const { agy, removal, guards } = prepare();
  agy.add(MAIN);
  agy.interrupt((args) => (args.includes("--yes") ? "Deleted 0 conversation(s)" : undefined));
  assert.deepEqual(await removal.remove(MAIN, guards), { kind: "kept", reason: "unknown_answer" });
  assert.ok(fs.existsSync(agy.brainOf(MAIN)));
  agy.interrupt((args) => {
    if (!args.includes("--yes")) return;
    fs.unlinkSync(`${agy.agyDir}/conversations/${MAIN}.db`);
    throw new CommandError({ code: 1, stderr: "途中で失敗" });
  });
  assert.deepEqual(await removal.remove(MAIN, guards), { kind: "gone" });
});

test("本体は消えたのに brain のフォルダを消せなければ、サブエージェントを控えたうえで残す（控えがあれば、あとで消せる）", async () => {
  const { agy, removal, guards, saved } = prepare();
  agy.add(id(2));
  agy.add(MAIN, [id(2)]);
  const locked = path.join(agy.brainOf(MAIN), "locked");
  fs.mkdirSync(locked);
  fs.writeFileSync(path.join(locked, "a.txt"), "");
  fs.chmodSync(locked, 0o500);
  onTestFinished(() => fs.chmodSync(locked, 0o700));
  assert.deepEqual(await removal.remove(MAIN, guards), { kind: "kept", reason: "unknown_answer" });
  assert.deepEqual([agy.exists(MAIN), saved], [false, [[id(2)]]]);
  assert.deepEqual(await removal.removeLeftover?.(id(2), MAIN), { kind: "gone" });
});

test("CLI がない・時間切れは、それぞれの理由で残す", async () => {
  assert.deepEqual(await prepare({ executable: null }).removal.remove(MAIN, prepare().guards), { kind: "kept", reason: "cli_missing" });
  for (const [cause, reason] of [[{ code: "ENOENT" }, "cli_missing"], [{ killed: true }, "timeout"], [{ code: 1, stderr: `Error: conversation "${id(5)}" not found` }, "unknown_answer"]] as const) {
    const { agy, removal, guards } = prepare();
    agy.add(MAIN);
    agy.interrupt(() => {
      throw new CommandError(cause);
    });
    assert.deepEqual(await removal.remove(MAIN, guards), { kind: "kept", reason });
    assert.ok(agy.exists(MAIN));
  }
});

test("brain の下がリンクなら、リンクの先は消さない", async () => {
  const { agy, removal, guards } = prepare();
  agy.add(id(2));
  fs.symlinkSync(agy.brainOf(id(2)), agy.brainOf(MAIN));
  assert.deepEqual(await removal.remove(MAIN, guards), { kind: "kept", reason: "unknown_answer" });
  assert.ok(fs.existsSync(`${agy.brainOf(id(2))}/plan.md`));
});

test("名前は会話の一覧の題名から。一覧にないものは入れない", async () => {
  assert.deepEqual([...(await prepare().removal.labels!([MAIN, id(2)]))], [[MAIN, "題名"]]);
});

test("対象の表の読み方: 題名に ID の形の文字があっても数えない", () => {
  assert.deepEqual(agyCleanTargets(`Matched 1 conversation(s) to delete (1 KB on disk):\n  ID  SIZE\n  ${MAIN}  1 KB  2026-12-23  main  ${id(2)} を消す\n`), [MAIN]);
});
