import assert from "node:assert/strict";
import { test } from "vitest";
import { localKey, type Command } from "@/foundation/ui/commands";
import { reassignSourceOf, sourceNoticesOf } from "./reassignModel";

const palette: Command = { id: "palette.open", title: "検索・移動", keys: ["mod+k", "mod+p"], run: () => {} };
const save: Command = { id: "x.save", title: "メモを保存", keys: "mod+s", run: () => {} };
const send = localKey({ id: "composer.send", title: "送る", keys: "Enter", where: "チャット欄" });

test("reassignSourceOf: 付け替え元の「まとまり › 名前」・効く場所・いまのキーと、付け替えたあとに残るキー", () => {
  assert.deepEqual(reassignSourceOf({ entry: palette, keys: ["mod+k"], message: "" }, {}, true), {
    id: "palette.open",
    path: "探す・移動 › 検索・移動",
    where: "どこでも",
    keys: "⌘K・⌘P",
    after: "付け替えると ⌘P が残ります",
  });
  assert.equal(reassignSourceOf({ entry: send, keys: ["Enter"], message: "" }, {}, true).after, "付け替えると、この操作のキーはなくなります");
  // 一覧のまとまりにない項目は名前だけ
  assert.equal(reassignSourceOf({ entry: save, keys: ["mod+s"], message: "" }, {}, true).path, "メモを保存");
});

test("sourceNoticesOf: 付け替え元の行に、どの操作のどのキーに付け替えたかを出す", () => {
  assert.deepEqual(sourceNoticesOf(save, ["mod+k mod+s"], [{ entry: palette, keys: ["mod+k"], message: "" }], true), {
    "palette.open": ["⌘K は「メモを保存」の ⌘K ⌘S に付け替えたので外しました"],
  });
});
