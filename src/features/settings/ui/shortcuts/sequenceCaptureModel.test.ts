import assert from "node:assert/strict";
import { test } from "vitest";
import { digitKeys, localKey, type Command } from "@/foundation/ui/commands";
import { keyInput } from "@/foundation/ui/testing/keyInput";
import { firstStepToWait, secondStep, takesSequences } from "./sequenceCaptureModel";

const sidebar: Command = { id: "x.sidebar", title: "サイドバー", keys: "mod+b", run: () => {} };
const projectN: Command = { id: "x.n", title: "n 番目", keys: digitKeys("ctrl"), digits: true, run: () => {} };
const send = localKey({ id: "x.send", title: "送る", keys: "mod+Enter", where: "欄" });

test("takesSequences: どこでも効く操作（1〜9 をまとめない）と探す欄だけが 2 回押すキーを受ける", () => {
  assert.equal(takesSequences(sidebar), true);
  assert.equal(takesSequences(null), true);
  assert.equal(takesSequences(projectN), false);
  assert.equal(takesSequences(send), false);
});

test("firstStepToWait: ⌘・⌥・⌃ と一緒のキー 1 つのときだけ続きを待つ", () => {
  assert.equal(firstStepToWait(sidebar, ["mod+k"]), "mod+k");
  assert.equal(firstStepToWait(null, ["alt+Enter"]), "alt+Enter");
  assert.equal(firstStepToWait(sidebar, ["shift+F5"]), null);
  assert.equal(firstStepToWait(sidebar, ["F5"]), null);
  assert.equal(firstStepToWait(send, ["mod+k"]), null);
  assert.equal(firstStepToWait(sidebar, ["shift shift"]), null);
});

test("secondStep: 続きのキーで 2 つ続けるキーにする。修飾キーだけは待ち続け、Enter は 1 回押しに決め、Esc は閉じる", () => {
  assert.deepEqual(secondStep(keyInput("s", { code: "KeyS", metaKey: true }), "mod+k", true), { kind: "set", keys: ["mod+k mod+s"] });
  assert.deepEqual(secondStep(keyInput("s", { code: "KeyS" }), "mod+k", true), { kind: "set", keys: ["mod+k s"] });
  assert.deepEqual(secondStep(keyInput("Meta", { metaKey: true }), "mod+k", true), { kind: "hold", held: "" });
  assert.deepEqual(secondStep(keyInput("Enter", { code: "Enter" }), "mod+k", true), { kind: "set", keys: ["mod+k"] });
  assert.deepEqual(secondStep(keyInput("Escape", { code: "Escape" }), "mod+k", true), { kind: "close" });
});
