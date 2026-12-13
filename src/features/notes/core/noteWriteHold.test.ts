// いま AI に書かせないノート: 登録した関数に字面とリンクを解いた実体で聞く・Claude の書き込みのツールを断る守り
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { createNoteWriteHolds, heldNoteRuleSource } from "./noteWriteHold";

type Holds = ReturnType<typeof createNoteWriteHolds>;

/** 守りを出して呼び出しを当てる（守りがない・見ない呼び出しはそう返す。材料は使わない） */
async function judge(holds: Holds, name: string, input: Record<string, unknown>) {
  const rule = heldNoteRuleSource(holds).rulesFor({} as never).at(0);
  if (!rule) return "no-rule";
  const call = { name, input, cwd: "/" };
  if (!rule.sees(call)) return "unseen";
  return (await rule.check(call)).kind;
}

test("登録がなければ、どのノートも書かせてよく、門に守りを足さない（今までと同じ守りの並び）", async () => {
  const holds = createNoteWriteHolds();
  assert.equal(holds.reasonFor("/notes/a.md"), null);
  assert.equal(await judge(holds, "Write", { file_path: "/notes/a.md" }), "no-rule");
});

test("登録したら、書き込みのツール（Write・Edit・NotebookEdit）だけを理由の文で断り、読む・探す・ほかのノートは通す", async () => {
  const holds = createNoteWriteHolds();
  holds.add(() => null);
  holds.add((target) => (target === "/notes/会議.md" ? "会議の録音中のノートです" : null));
  assert.equal(await judge(holds, "Write", { file_path: "/notes/会議.md" }), "deny");
  assert.equal(await judge(holds, "Edit", { file_path: "/notes/会議.md" }), "deny");
  assert.equal(await judge(holds, "NotebookEdit", { notebook_path: "/notes/会議.md" }), "deny");
  const rule = heldNoteRuleSource(holds).rulesFor({} as never).at(0);
  assert.deepEqual(await rule?.check({ name: "Write", input: { file_path: "/notes/会議.md" }, cwd: "/" }), { kind: "deny", reason: "会議の録音中のノートです" });
  assert.equal(await judge(holds, "Write", { file_path: "/notes/ほか.md" }), "pass");
  assert.equal(await judge(holds, "Read", { file_path: "/notes/会議.md" }), "unseen");
  assert.equal(await judge(holds, "Grep", { path: "/notes" }), "unseen");
  // 相対のパスは門が作業フォルダで解いてから渡すので、ここに届いた相対のパスは見ない
  assert.equal(await judge(holds, "Write", { file_path: "会議.md" }), "pass");
});

test("リンクを通した書き方でも、リンクを解いた実体で聞く", () => {
  const root = tempDir();
  const real = path.join(root, "real");
  fs.mkdirSync(real);
  fs.symlinkSync(real, path.join(root, "link"));
  const held = path.join(fs.realpathSync(real), "会議.md");
  const holds = createNoteWriteHolds();
  holds.add((target) => (target === held ? "録音中" : null));
  assert.equal(holds.reasonFor(path.join(root, "link", "会議.md")), "録音中");
  assert.equal(holds.reasonFor(path.join(root, "link", "ほか.md")), null);
});
