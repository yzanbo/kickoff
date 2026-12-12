import assert from "node:assert/strict";
import { test } from "vitest";
import { onPills, pillRows, pillsToStore, type PillSource } from "./pillModel";

const sources: PillSource[] = [
  { id: "project", family: "name", byDefault: true },
  { id: "chat", family: "name", byDefault: true },
  { id: "note", family: "name", byDefault: true },
  { id: "command", family: "name", byDefault: true },
  { id: "message", family: "text" },
  { id: "noteText", family: "text" },
];

test("onPills: 何も覚えていなければ初めの値（名前の仲間は ON・中の文は OFF）", () => {
  assert.deepEqual(onPills(sources, {}, []), ["project", "chat", "note", "command"]);
});

test("onPills: 覚えた ON / OFF は変えず、覚えていないピルだけを初めの値で足す", () => {
  // 操作のピルが増える前に、ノートを外してチャット内の文言を入れていた
  const stored = { project: true, chat: true, note: false, message: true, noteText: false };
  assert.deepEqual(onPills(sources, stored, []), ["project", "chat", "command", "message"]);
});

test("onPills: 前の保存（ON だけの targets）は、そのころからある 5 つを読み替え、新しいピルは初めの値", () => {
  assert.deepEqual(onPills(sources, {}, ["chat", "message"]), ["chat", "command", "message"]);
  // 覚えた値があれば前の保存より先
  assert.deepEqual(onPills(sources, { chat: false, project: true }, ["chat", "message"]), ["project", "command", "message"]);
});

test("onPills: 1 つも ON がなければ初めの値に戻す（1 つは必ず残す）", () => {
  const off = { project: false, chat: false, note: false, command: false, message: false, noteText: false };
  assert.deepEqual(onPills(sources, off, []), ["project", "chat", "note", "command"]);
  // 覚えたピルの持ち主がなくなったときも
  assert.deepEqual(onPills(sources.slice(0, 2), { project: false, chat: false, gone: true }, []), ["project", "chat"]);
});

test("pillsToStore: いまあるピル全部の ON / OFF を覚え、いまはないピルの覚えた値は残す", () => {
  assert.deepEqual(pillsToStore(sources.slice(0, 3), { gone: true, chat: true }, ["project"]), { gone: true, chat: false, project: true, note: false });
});

test("pillRows: 仲間ごとの行（名前 → 画面の中 → 中の文の順）にし、ピルのない仲間は出さない", () => {
  const rows = pillRows([...sources, { id: "file", family: "inView", byDefault: true }]);
  assert.deepEqual(
    rows.map((r) => [r.family, r.sources.map((s) => s.id)]),
    [
      ["name", ["project", "chat", "note", "command"]],
      ["inView", ["file"]],
      ["text", ["message", "noteText"]],
    ],
  );
  assert.deepEqual(
    pillRows(sources).map((r) => r.family),
    ["name", "text"],
  );
});
