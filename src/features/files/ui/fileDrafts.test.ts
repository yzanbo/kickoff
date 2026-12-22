// 保存していないコードの控え: 残してよいファイル・合計の上限・名前の変更とゴミ箱での付け替えと片付け
import assert from "node:assert/strict";
import { test } from "vitest";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { readSetting, storedIds, writeSetting } from "@/foundation/ui/storage";
import { FILE_DRAFT_LIMIT, fileDocKey, fileDraftFits, fileDraftLostText, fileDraftOf, forgetFileDrafts, moveFileDrafts } from "./fileDrafts";
import { storage } from "./storage";

installMemoryStorage();

const { draft } = storage.settings;
const MAIN = "1:";
const WORKTREE = "1:/wt";
const keep = (root: string, path: string, text = "書きかけ") => writeSetting(draft(fileDocKey(root, path)), { text, hash: "h1" });
const kept = () => [...storedIds(draft)].sort();

test("fileDraftOf: 秘密の値が入っていそうなファイルは残さない（見本は残す）", () => {
  assert.equal(fileDraftOf("app/.env"), undefined);
  assert.equal(fileDraftOf("server.pem"), undefined);
  assert.equal(fileDraftOf("app/.env.example"), draft);
  assert.equal(fileDraftOf("src/a.ts"), draft);
});

test("fileDraftFits: ほかの控えと合わせて上限まで。同じファイルの前の控えは数えない", () => {
  const text = (length: number) => ({ text: "a".repeat(length), hash: "h1" });
  keep(MAIN, "a.ts", "a".repeat(FILE_DRAFT_LIMIT - 10));
  assert.equal(fileDraftFits(fileDocKey(MAIN, "b.ts"), text(10)), true);
  assert.equal(fileDraftFits(fileDocKey(MAIN, "b.ts"), text(11)), false);
  assert.equal(fileDraftFits(fileDocKey(MAIN, "a.ts"), text(FILE_DRAFT_LIMIT)), true);
});

test("fileDraftLostText: 場所を使っている大きい順に 3 つまで名前を添える（自分は入れない）", () => {
  assert.equal(fileDraftLostText(fileDocKey(MAIN, "a.ts")), "書きかけを残せません。保存してください");
  keep(MAIN, "a.ts", "a".repeat(9));
  keep(MAIN, "src/small.ts", "a");
  keep(MAIN, "src/big.ts", "a".repeat(5));
  keep(WORKTREE, "mid.ts", "a".repeat(3));
  keep(WORKTREE, "src/two.ts", "aa");
  assert.equal(fileDraftLostText(fileDocKey(MAIN, "a.ts")), "書きかけを残せません。保存してください（場所を使っている書きかけ: big.ts・mid.ts・two.ts）");
});

test("forgetFileDrafts: その作業場所の、そのフォルダの中だけを消す", () => {
  keep(MAIN, "src/a.ts");
  keep(MAIN, "src2/a.ts");
  keep(WORKTREE, "src/a.ts");
  forgetFileDrafts(MAIN, "src");
  assert.deepEqual(kept(), ["1:/wt:src/a.ts", "1::src2/a.ts"]);
});

test("moveFileDrafts: フォルダの名前を変えたら、中の控えも付いていく。秘密の名前になるものは前の名前のまま置く", () => {
  keep(MAIN, "src/a.ts", "本文");
  keep(MAIN, "memo.txt");
  moveFileDrafts(MAIN, "src", "lib");
  moveFileDrafts(MAIN, "memo.txt", ".env");
  assert.deepEqual(kept(), ["1::lib/a.ts", "1::memo.txt"]);
  assert.deepEqual(readSetting(draft("1::lib/a.ts")), { text: "本文", hash: "h1" });
});
