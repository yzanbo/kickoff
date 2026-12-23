import assert from "node:assert/strict";
import { test } from "vitest";
import { allProjectsScope, projectScope } from "@shared/snippets/snippets";
import { storage } from "@/features/snippets/ui/storage";
import { draftInForm, editedDraft, newSnippetDraftKey, parseSnippetDraft, sameSnippetDraft } from "./snippetDraft";

test("定型文の書きかけ: 名前・本文・範囲がそろったものだけを読み、ないなら保存しない", () => {
  const draft = { label: "", text: "テストを流して", scope: { all_projects: true, project_ids: [3], project_group_ids: [7] } };
  assert.deepEqual(parseSnippetDraft(draft), draft);
  // 範囲を変えていない書きかけ
  assert.deepEqual(parseSnippetDraft({ ...draft, scope: null }), { ...draft, scope: null });
  assert.equal(parseSnippetDraft({ text: "x" }), undefined);
  assert.equal(parseSnippetDraft("x"), undefined);
  // 前の形（範囲が文字）は読まない
  assert.equal(parseSnippetDraft({ label: "", text: "x", scope: "all" }), undefined);
  assert.equal(parseSnippetDraft({ label: "", text: "x", scope: { all_projects: false, project_ids: ["1"], project_group_ids: [] } }), undefined);
  const setting = storage.settings.formDraft(newSnippetDraftKey(3));
  assert.equal(setting.ids, true);
  assert.equal(setting.encode(null), null);
  assert.deepEqual(setting.decode(setting.encode(draft) ?? ""), draft);
});

test("定型文の書きかけ: 書き始める前と同じかを中身で比べ、新規のキーは開いた所ごと", () => {
  assert.equal(sameSnippetDraft({ label: "a", text: "b", scope: allProjectsScope() }, { label: "a", text: "b", scope: allProjectsScope() }), true);
  assert.equal(sameSnippetDraft({ label: "a", text: "b", scope: allProjectsScope() }, { label: "a", text: "b", scope: projectScope(3) }), false);
  assert.equal(sameSnippetDraft({ label: "a", text: "b", scope: projectScope(3) }, { label: "a", text: "b", scope: { ...projectScope(3), project_group_ids: [7] } }), false);
  assert.equal(sameSnippetDraft({ label: "a", text: "b", scope: null }, { label: "a", text: "b", scope: null }), true);
  assert.equal(sameSnippetDraft({ label: "a", text: "b", scope: null }, { label: "a", text: "b", scope: projectScope(3) }), false);
  assert.equal(newSnippetDraftKey(null), "new:all");
  assert.equal(newSnippetDraftKey(3), "new:3");
});

test("定型文の書きかけ: 範囲をタグで選んだ形も読む。保存した定型文なら範囲は保存してあるものを使い、新規ならタグだけを落とす", () => {
  const read = (tags: string[]) => parseSnippetDraft({ label: "a", text: "直した", scope: { all_projects: false, project_ids: [3], tags } });
  const tagged = read(["Pin"]);
  assert.ok(tagged?.scopeOutdated);
  // もう一度保存しても、範囲が古い印は残る
  assert.deepEqual(parseSnippetDraft(JSON.parse(JSON.stringify(tagged))), tagged);
  const saved = { label: "a", text: "元", scope: { all_projects: false, project_ids: [3], project_group_ids: [7] } };
  assert.deepEqual(draftInForm(tagged, saved, "12"), { label: "a", text: "直した", scope: saved.scope });
  assert.deepEqual(draftInForm(tagged, saved, newSnippetDraftKey(3)), { label: "a", text: "直した", scope: projectScope(3) });
  // タグが入っていなければ、範囲もそのまま使える
  assert.deepEqual(draftInForm(read([]) ?? null, saved, "12"), { label: "a", text: "直した", scope: projectScope(3) });
  assert.equal(draftInForm(null, saved, "12"), saved);
});

test("定型文の書きかけ: 範囲は変えたときだけ残し、変えていなければ、いま保存してある範囲を使う", () => {
  const saved = { label: "", text: "元", scope: { all_projects: false, project_ids: [3], project_group_ids: [7] } };
  const text = editedDraft(null, { text: "直した" }, saved, "12");
  assert.deepEqual(text, { label: "", text: "直した", scope: null });
  // 書いている間にグループ 7 が消され、中のプロジェクト 4・5 に置き換わった
  const kept = { ...saved, scope: { all_projects: false, project_ids: [3, 4, 5], project_group_ids: [] } };
  assert.deepEqual(draftInForm(text, kept, "12"), { label: "", text: "直した", scope: kept.scope });
  const picked = editedDraft(text, { scope: projectScope(3) }, saved, "12");
  assert.deepEqual(picked?.scope, projectScope(3));
  assert.deepEqual(editedDraft(picked, { label: "名前" }, saved, "12"), { label: "名前", text: "直した", scope: projectScope(3) });
  // 書き始める前と同じに戻したら残さない
  assert.equal(editedDraft(picked, { text: "元", scope: saved.scope }, saved, "12"), null);
});
