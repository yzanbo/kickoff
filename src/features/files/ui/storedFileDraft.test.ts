// まだ表示していないコードのタブの控え: 閉じる前の確かめの間だけ、未保存の登録簿に出す
import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { openDirtyDocument } from "@/foundation/ui/testing/openUnsaved";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { discardLeave, listLeave, saveLeave } from "@/foundation/ui/document/leaveLocal";
import { fileDraftUnder } from "./fileDrafts";
import { storage } from "./storage";
import { registerStoredDraft, storedDraftOf } from "./storedFileDraft";

installMemoryStorage();

const PLACE = { projectId: 1, worktree: null };
const setting = storage.settings.draft("1::src/a.ts");
const keep = (text = "書きかけ") => writeSetting(setting, { text, hash: "h1" });

/** 控えを登録簿に出す（終わったら外す） */
function register(at = "files:1\ntab") {
  onTestFinished(registerStoredDraft(PLACE, { path: "src/a.ts" }, at));
  return listLeave((e) => e.tab === at);
}

test("storedDraftOf: 差分のタブと秘密のファイルは見ない。中身・差分の「編集」のタブは見る", () => {
  assert.equal(storedDraftOf("1:", { path: "a.ts", staged: false }), undefined);
  assert.equal(storedDraftOf("1:", { path: ".env" }), undefined);
  assert.equal(storedDraftOf("1:", { path: "src/a.ts" })?.key, setting.key);
  assert.equal(storedDraftOf("1:", { path: "src/a.ts", staged: false, edit: true })?.key, setting.key);
});

test("registerStoredDraft: 控えがあれば書きかけとして並び、捨てると控えが消え、戻すと残る", () => {
  assert.deepEqual(register(), []);
  keep();
  const items = register();
  assert.deepEqual(
    items.map((i) => i.title),
    ["a.ts"],
  );
  const undo = discardLeave(items);
  assert.equal(readSetting(setting), null);
  undo();
  assert.equal(readSetting(setting)?.text, "書きかけ");
});

test("registerStoredDraft: もう表示したタブでは、開いた文書のほうだけを数える", () => {
  keep();
  openDirtyDocument({ key: "1::src/a.ts", tab: "files:1\ntab" });
  assert.equal(register().length, 1);
});

test("registerStoredDraft: 保存は控えの文を、書き始めたときの指紋で書く。ほかで変わっていれば控えを残す", async () => {
  keep();
  const bodies: unknown[] = [];
  const answers = [Response.json({ error: "ほかで変わりました" }, { status: 409 }), Response.json({ hash: "h2" })];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    return answers.shift();
  });
  const [item] = register();
  assert.deepEqual(await saveLeave(item), { ok: false });
  assert.equal(readSetting(setting)?.text, "書きかけ");
  assert.deepEqual(await saveLeave(item), { ok: true, hash: "h2" });
  assert.equal(readSetting(setting), null);
  assert.deepEqual(bodies[1], { path: "src/a.ts", content: "書きかけ", base_hash: "h1" });
});

test("fileDraftUnder: その作業場所の、そのファイル・フォルダの中だけを見る", () => {
  keep();
  assert.equal(fileDraftUnder("1:", ["src"]), true);
  assert.equal(fileDraftUnder("1:", ["lib", "src/a.ts"]), true);
  assert.equal(fileDraftUnder("1:", ["src/b.ts"]), false);
  assert.equal(fileDraftUnder("1:/wt", ["src"]), false);
});
