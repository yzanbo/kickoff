import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import { setAskHost, type AskRequest } from "@/foundation/ui/kit/ask";
import { openDirtyDocument, openUnsaved } from "@/foundation/ui/testing/openUnsaved";
import { confirmLeave, listLeave, saveAll } from "./leaveLocal";

/** 確かめのダイアログに、出た順に answers で答える（null はキャンセル） */
function answer(...answers: (string | null)[]): AskRequest[] {
  const asked: AskRequest[] = [];
  setAskHost((req) => {
    asked.push(req);
    if (req.kind === "choice") req.resolve(answers.shift() ?? null, false, []);
  });
  onTestFinished(() => setAskHost(undefined));
  return asked;
}
const all = () => true;

test("confirmLeave: 当てはまる書きかけがなければ聞かずに進めてよい", async () => {
  const asked = answer();
  openDirtyDocument({ key: "a", surface: "notes" });
  openUnsaved({ key: "b", surface: "files" });
  assert.equal(await confirmLeave((e) => e.surface === "files"), true);
  assert.equal(asked.length, 0);
});

test("confirmLeave: 途中でキャンセルしたら、先に「保存しない」「保存」と答えたものも、捨てず・保存しない", async () => {
  answer("discard", "0", null);
  const docs = [openDirtyDocument({ key: "a" }), openDirtyDocument({ key: "b" }), openDirtyDocument({ key: "c" })];
  assert.equal(await confirmLeave(all), false);
  assert.deepEqual(docs.map((d) => [d.saves, d.discarded, d.text]), docs.map(() => [0, false, "書きかけ"]));
});

test("confirmLeave: 答えを集めてから、保存 → 捨てるの順。保存できなければ何も捨てない", async () => {
  answer("discard", "0", "discard", "0");
  const [drop, keep] = [openDirtyDocument({ key: "a" }), openDirtyDocument({ key: "b" })];
  keep.ok = false;
  assert.equal(await confirmLeave(all), false);
  assert.equal(drop.discarded, false);
  keep.ok = true;
  assert.equal(await confirmLeave(all), true);
  assert.equal(drop.discarded, true);
  assert.equal(keep.saved, "書きかけ");
});

test("confirmLeave: 保存している間に書き足されたら、その文書だけ聞き直す（「保存しない」と答えたものは聞き直さない）", async () => {
  const asked = answer("discard", "0", "0");
  const drop = openDirtyDocument({ key: "a", title: "a" });
  const doc = openDirtyDocument({ key: "b", title: "b" });
  doc.onSave = () => {
    doc.text = "書き足した";
    doc.onSave = () => {};
  };
  assert.equal(await confirmLeave(all), true);
  assert.deepEqual(asked.map((r) => r.title), ["「a」への変更を保存しますか？", "「b」への変更を保存しますか？", "「b」への変更を保存しますか？"]);
  assert.equal(doc.saved, "書き足した");
  assert.equal(drop.discarded, true);
});

test("confirmLeave: 本文と題名はまとめて 1 回だけ聞き、本文 → 題名の順に保存する", async () => {
  const asked = answer("0");
  const order: string[] = [];
  const name = openDirtyDocument({ key: "a", step: "name" }, "新しい題名");
  const body = openDirtyDocument({ key: "a" });
  name.onSave = () => order.push("name");
  body.onSave = () => order.push("body");
  assert.equal(await confirmLeave(all), true);
  assert.equal(asked.length, 1);
  assert.deepEqual(order, ["body", "name"]);
});

test("confirmLeave: 同じ文を 2 か所で開いていれば 1 回だけ保存して、もう片方はそろえる", async () => {
  answer("0");
  const [one, two] = [openDirtyDocument({ key: "a" }), openDirtyDocument({ key: "a" })];
  assert.equal(await confirmLeave(all), true);
  assert.equal(one.saves + two.saves, 1);
  assert.equal(two.saved, "書きかけ");
});

test("confirmLeave: 2 か所で文が違えば、どちらを残すかを選んでもらい、選ばなかったほうは捨てる", async () => {
  const asked = answer("1");
  const [one, two] = [openDirtyDocument({ key: "a" }, "先"), openDirtyDocument({ key: "a" }, "後")];
  assert.equal(await confirmLeave(all), true);
  assert.ok(asked[0].kind === "choice" && asked[0].choices.length === 3);
  assert.equal(two.saved, "後");
  assert.equal(one.saves, 0);
  assert.equal(one.discarded, true);
});

test("confirmLeave: 保存できたと返っても、同じ文が書きかけのままなら離れない", async () => {
  answer("0");
  openUnsaved({ key: "a", dirty: () => true });
  assert.equal(await confirmLeave(all), false);
});

test("saveAll: 書きかけのある文書だけを順に保存し、失敗しても残りを保存して数を返す", async () => {
  const docs = ["a", "c", "d", "e"].map((key) => openDirtyDocument({ key }));
  const clean = openDirtyDocument({ key: "b" }, "");
  docs[1].ok = false;
  docs[2].onSave = () => {
    throw new Error("x");
  };
  assert.deepEqual(await saveAll(), { saved: 2, failed: 2, differing: 0 });
  assert.equal(clean.saves, 0);
  docs.forEach((d) => d.off());
  assert.deepEqual(await saveAll(), { saved: 0, failed: 0, differing: 0 });
});

test("listLeave: 控えに残っているか・聞く扱いかを添えて並べる", () => {
  openDirtyDocument({ key: "note", exit: "keep", kept: () => true });
  assert.deepEqual(
    listLeave(all, 7).map((i) => [i.window, i.key, i.exit, i.kept]),
    [[7, "note", "keep", true]],
  );
});

test("confirmLeave: 「保存しない」は当てはまる欄だけを捨て、ほかの欄の同じ文書は書きかけのまま控えも残し直す", async () => {
  answer("discard");
  const [closing, staying] = [openDirtyDocument({ key: "a", surface: "side" }), openDirtyDocument({ key: "a", surface: "notes" })];
  assert.equal(await confirmLeave((e) => e.surface === "side"), true);
  assert.equal(closing.discarded, true);
  assert.deepEqual([staying.discarded, staying.text, staying.rekept], [false, "書きかけ", 1]);
});

test("confirmLeave: 「保存」は当てはまる欄から保存し、ほかの欄の同じ文は保存済みにそろえる。違う文は触らない", async () => {
  answer("0");
  const other = openDirtyDocument({ key: "a", surface: "notes" });
  const differing = openDirtyDocument({ key: "a", surface: "notes" }, "違う文");
  const closing = openDirtyDocument({ key: "a", surface: "side" });
  assert.equal(await confirmLeave((e) => e.surface === "side"), true);
  assert.deepEqual([closing.saves, other.saves, other.saved], [1, 0, "書きかけ"]);
  assert.deepEqual([differing.text, differing.saved], ["違う文", ""]);
});

test("confirmLeave: 保存を待つ間にもう一方で書き足されたら、書き足した分を保存済みにしない", async () => {
  answer("0");
  const [one, two] = [openDirtyDocument({ key: "a", surface: "side" }), openDirtyDocument({ key: "a", surface: "notes" })];
  one.onSave = () => void (two.text = "書き足した");
  assert.equal(await confirmLeave((e) => e.surface === "side"), true);
  assert.deepEqual([two.text, two.saved], ["書き足した", ""]);
});

test("saveAll: 2 か所で違う文なら、保存しなかった所の数も返す", async () => {
  openDirtyDocument({ key: "a" }, "先");
  openDirtyDocument({ key: "a" }, "後");
  assert.deepEqual(await saveAll(), { saved: 1, failed: 0, differing: 1 });
});
