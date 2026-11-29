import assert from "node:assert/strict";
import { test } from "vitest";
import { makeAttachment } from "@shared/chat/testing";
import { storage } from "@/features/conversation/ui/storage";
import { NO_APPROVAL_DRAFTS, parseApprovalDrafts, patchDenyDraft, patchQuestionEntry, pruneApprovalDrafts, withApprovalDraft, type ApprovalDrafts, type DenyDraft, type QuestionDraft } from "./storedApprovalDrafts";

const file = makeAttachment("a1", { name: "image.png" });
const question: QuestionDraft = { kind: "question", step: 1, folded: true, entries: [null, { selected: ["__other__"], other: "自由に", attachments: [file] }] };
const deny: DenyDraft = { kind: "deny", denying: false, message: "別の方法で", attachments: [] };

test("承認の書きかけの保存: チャットごとで ID を含み（DB を作り直したら捨てる）、空なら保存しない", () => {
  const setting = storage.settings.approvalDraft(1);
  assert.equal(setting.ids, true);
  assert.equal(setting.encode(NO_APPROVAL_DRAFTS), null);
  const drafts: ApprovalDrafts = { q: question, d: deny };
  assert.deepEqual(setting.decode(setting.encode(drafts) ?? ""), drafts);
});

test("承認の書きかけの解析: 種類の分からない・形の合わない承認の分は捨て、足りない項目は初めの値で埋める", () => {
  assert.equal(parseApprovalDrafts([]), undefined);
  assert.equal(parseApprovalDrafts("x"), undefined);
  const parsed = parseApprovalDrafts({
    ok: question,
    unknown: { kind: "plan" },
    broken: null,
    partial: { kind: "question", step: -1, entries: [{ selected: ["A", 1], attachments: [file, { id: 2 }] }, "x"] },
    denyPartial: { kind: "deny", denying: "yes", message: 3, attachments: "x" },
  });
  assert.deepEqual(parsed, {
    ok: question,
    partial: { kind: "question", step: 0, folded: false, entries: [{ selected: ["A"], other: "", attachments: [file] }, null] },
    denyPartial: { kind: "deny", denying: false, message: "", attachments: [] },
  });
});

test("承認の書きかけの差し替え: 初めの値と同じ・null なら消し、質問の空の問いは null にして末尾を落とす", () => {
  const one = withApprovalDraft(NO_APPROVAL_DRAFTS, "d", deny);
  assert.deepEqual(one, { d: deny });
  // 拒否の欄を閉じて文も添付もなければ残さない（開いているだけなら残す）
  assert.deepEqual(withApprovalDraft(one, "d", { ...deny, message: "" }), {});
  assert.deepEqual(withApprovalDraft(one, "d", { ...deny, message: "", denying: true }), { d: { ...deny, message: "", denying: true } });
  assert.deepEqual(withApprovalDraft(one, "d", null), {});
  // ない承認を消しても同じ表
  assert.equal(withApprovalDraft(one, "x", null), one);
  const blankEntry = { selected: [], other: "", attachments: [] };
  assert.deepEqual(withApprovalDraft({}, "q", { kind: "question", step: 0, folded: false, entries: [blankEntry, null] }), {});
  const tidied = withApprovalDraft({}, "q", { kind: "question", step: 0, folded: false, entries: [blankEntry, { ...blankEntry, other: "x" }, blankEntry] });
  assert.deepEqual(tidied, { q: { kind: "question", step: 0, folded: false, entries: [null, { ...blankEntry, other: "x" }] } });
});

test("pruneApprovalDrafts: 回答待ちの一覧にない承認の分を消し、全部あれば同じ表", () => {
  const drafts: ApprovalDrafts = { q: question, d: deny };
  assert.equal(pruneApprovalDrafts(drafts, new Set(["q", "d", "other"])), drafts);
  assert.deepEqual(pruneApprovalDrafts(drafts, new Set(["q"])), { q: question });
  // コアを開き直して ID がすべて変わった
  assert.deepEqual(pruneApprovalDrafts(drafts, new Set()), {});
  assert.equal(pruneApprovalDrafts(NO_APPROVAL_DRAFTS, new Set()), NO_APPROVAL_DRAFTS);
});

test("拒否の入力: 閉じた空の欄から一部だけ変え、「戻る」で閉じても文と添付は残す", () => {
  const opened = patchDenyDraft(undefined, { denying: true });
  assert.deepEqual(opened, { kind: "deny", denying: true, message: "", attachments: [] });
  const written = patchDenyDraft(patchDenyDraft(opened, { message: "理由" }), { attachments: [file] });
  const closed = patchDenyDraft(written, { denying: false });
  assert.deepEqual(closed, { kind: "deny", denying: false, message: "理由", attachments: [file] });
  assert.deepEqual(patchDenyDraft(closed, { denying: true }), { ...closed, denying: true });
  // 種類の違う書きかけからは、空の欄から
  assert.deepEqual(patchDenyDraft(question, { message: "x" }), { kind: "deny", denying: false, message: "x", attachments: [] });
});

test("質問の入力: その問いの文・添付だけを変え、まだない問いは空で埋める（欄が外れてから終わったアップロードを足す）", () => {
  const added = patchQuestionEntry(undefined, 2, { attachments: [file] });
  assert.deepEqual(added, { kind: "question", step: 0, folded: false, entries: [null, null, { selected: [], other: "", attachments: [file] }] });
  const kept = patchQuestionEntry(question, 1, { other: "書き直し" });
  assert.deepEqual(kept.entries[1], { selected: ["__other__"], other: "書き直し", attachments: [file] });
  assert.equal(kept.step, 1);
  assert.equal(kept.folded, true);
});
