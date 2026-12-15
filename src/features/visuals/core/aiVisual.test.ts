// チャットの AI が返答の中に描く図のツールの中身（コア記録への保存・図の ID 発行・過去図の描き直しと題名引き継ぎ・失敗時の記録・中断ガード・書き方の説明）
import assert from "node:assert/strict";
import { test } from "vitest";
import { VISUAL_ERROR_CODE_MAX, VISUAL_TITLE_MAX, collectVisuals, visualIdOf } from "@shared/visuals/aiVisual";
import { ScriptedProvider } from "@/features/ai/core/testing";
import { setupCore } from "@/app/core/testing/testCore";
import { createAiVisualTools } from "./aiVisual";

function setup(opts?: { signal?: AbortSignal }) {
  const ctx = setupCore(new ScriptedProvider(async () => ({ status: "completed", sessionId: "s", turns: 1, result: "" })));
  const base = { project_id: ctx.project.id, provider: "claude" as const, status: "completed" as const, model: null, effort: null, permission_mode: "default" as const, fast_mode: false, group_id: null, worktree_path: null, parent_event_id: null, parent_chat_id: null, note_path: null };
  const chat = ctx.store.chats.create({ ...base, title: "図" });
  const other = ctx.store.chats.create({ ...base, title: "ほか" });
  return { ...ctx, chat, other, tools: createAiVisualTools(ctx.store, chat.id, opts), otherTools: createAiVisualTools(ctx.store, other.id) };
}

/** 過去チャット互換用のツール呼び出しと結果を記録に残す */
function recordOld(ctx: ReturnType<typeof setup>, chatId: number, id: string, name: string, input: Record<string, unknown>, result: string) {
  ctx.store.events.add(chatId, { type: "tool_use", id, name: `mcp__kickoff_chat__${name}`, input });
  ctx.store.events.add(chatId, { type: "tool_result", tool_use_id: id, content: result, is_error: false });
  ctx.store.events.add(chatId, { type: "result", status: "completed" });
}

test("show_visual: 図の ID を返して chat_events に保存し、空・長すぎる中身・知らない種類は失敗記録を残して断る", () => {
  const ctx = setup();
  const shown = ctx.tools.show({ lead: "図です。", kind: "svg", code: "<svg viewBox='0 0 10 10'></svg>", title: "構成" });
  assert.match(shown, /「構成」を返答のこの位置に描きました/);
  assert.match(shown, /本文に visual_id や図の目印（<!-- … --> の HTML のコメント・\[図: …\] など）を書かないでください/);
  const id = visualIdOf(shown) ?? "";
  assert.match(id, /^v-[a-z0-9]{8}$/);
  assert.notEqual(visualIdOf(ctx.tools.show({ lead: "図です。", kind: "mermaid", code: "flowchart LR\nA-->B" })), id);

  const saved = ctx.store.events.list(ctx.chat.id).filter((e) => e.type === "visual");
  assert.equal(saved.length, 2);
  assert.deepEqual(saved[0].data, {
    action: "show",
    visual_id: id,
    kind: "svg",
    code: "<svg viewBox='0 0 10 10'></svg>",
    title: "構成",
    lead: "図です。",
  });

  // 入力エラー時も error アクションで記録し、長い code は VISUAL_ERROR_CODE_MAX で切り詰める
  assert.throws(() => ctx.tools.show({ lead: "図です。", kind: "svg", code: "  " }), /code が空です/);
  assert.throws(() => ctx.tools.show({ lead: "図です。", kind: "svg", code: "x".repeat(200_001) }), /長すぎます/);
  assert.throws(() => ctx.tools.show({ lead: "図です。", kind: "png" as never, code: "x" }), /kind は svg \/ html \/ mermaid/);
  assert.throws(() => ctx.tools.show({ lead: " ", kind: "svg", code: "<svg></svg>" }), /lead が空です/);
  assert.throws(() => ctx.tools.show({ lead: "x".repeat(2_001), kind: "svg", code: "<svg></svg>" }), /lead は 2000 文字までです/);

  const errors = ctx.store.events.list(ctx.chat.id).filter((e) => e.type === "visual" && e.data.action === "error");
  assert.equal(errors.length, 5);
  const longErr = errors[1];
  assert.ok(longErr.type === "visual" && longErr.data.action === "error");
  assert.equal(longErr.data.code?.length, VISUAL_ERROR_CODE_MAX);
  assert.equal(longErr.data.code_truncated, true);
});

test("update_visual: このチャットで描いた図だけを描き直し（題名引き継ぎ・題名変更フラグ）、過去チャットの旧図も描き直せる", () => {
  const ctx = setup();
  const result = ctx.tools.show({ lead: "図です。", kind: "html", code: "<p>1</p>", title: "表" });
  const id = visualIdOf(result)!;
  // show 直後から DB に残っているためそのまま描き直せる
  assert.match(ctx.tools.update({ visual_id: id, code: "<p>2</p>" }), new RegExp(`visual_id: ${id}`));
  // 同じ題名を渡しても title_changed は付かない・新しい題名なら title_changed: true
  ctx.tools.update({ visual_id: id, code: "<p>3</p>", title: "表" });
  ctx.tools.update({ visual_id: id, code: "<p>4</p>", title: "新しい表" });
  // 過去チャットの旧形式の図を先に記録しておく（別ターンの完了後）
  recordOld(ctx, ctx.other.id, "old1", "show_visual", { lead: "旧", kind: "svg", code: "<svg>old</svg>", title: "旧題" }, "visual_id: v-aaaaaaaa");
  assert.throws(() => ctx.otherTools.update({ visual_id: id, code: "<p>2</p>" }), /このチャットにありません/);
  assert.throws(() => ctx.tools.update({ visual_id: "v-zzzzzzzz", code: "<p>2</p>" }), /このチャットにありません/);
  assert.throws(() => ctx.tools.update({ visual_id: "なにか", code: "<p>2</p>" }), /このチャットにありません/);

  const updates = ctx.store.events.list(ctx.chat.id).filter((e) => e.type === "visual" && e.data.action === "update");
  assert.equal(updates.length, 3);
  assert.deepEqual(updates[0].data, { action: "update", visual_id: id, code: "<p>2</p>", title: "表" });
  assert.deepEqual(updates[1].data, { action: "update", visual_id: id, code: "<p>3</p>", title: "表" });
  assert.deepEqual(updates[2].data, { action: "update", visual_id: id, code: "<p>4</p>", title: "新しい表", title_changed: true });

  // 過去チャットの旧形式の図に対する描き直しと 2 回目の題名引き継ぎ
  assert.match(ctx.otherTools.update({ visual_id: "v-aaaaaaaa", code: "<svg>new1</svg>" }), /visual_id: v-aaaaaaaa/);
  assert.match(ctx.otherTools.update({ visual_id: "v-aaaaaaaa", code: "<svg>new2</svg>", title: "旧題改" }), /visual_id: v-aaaaaaaa/);
  assert.match(ctx.otherTools.update({ visual_id: "v-aaaaaaaa", code: "<svg>new3</svg>" }), /visual_id: v-aaaaaaaa/);

  const otherVisuals = collectVisuals(ctx.store.events.list(ctx.other.id));
  assert.equal(otherVisuals.get("v-aaaaaaaa")?.title, "旧題改");
  assert.equal(otherVisuals.get("v-aaaaaaaa")?.code, "<svg>new3</svg>");
});

test("中断ガード: AbortSignal が中断済みのときは DB へ図や失敗記録を書かない", () => {
  const abort = new AbortController();
  abort.abort();
  const ctx = setup({ signal: abort.signal });
  assert.throws(() => ctx.tools.show({ lead: "図です。", kind: "svg", code: "<svg/>" }), /中断/);
  assert.throws(() => ctx.tools.show({ lead: " ", kind: "svg", code: "<svg/>" }), /lead が空です/);
  ctx.tools.recordInvalid("show", { kind: "png" }, "invalid");
  assert.equal(ctx.store.events.list(ctx.chat.id).length, 0);
});

test("collectVisuals: コア記録から図を組み立て、描き直しは元の図に重ねる（失敗したものは数えない）", () => {
  const ctx = setup();
  const first = ctx.tools.show({ lead: "図です。", kind: "svg", code: "<svg>1</svg>", title: "A" });
  const id = visualIdOf(first)!;
  ctx.tools.update({ visual_id: id, code: "<svg>2</svg>" });
  assert.throws(() => ctx.tools.update({ visual_id: id, code: "   " }), /code が空です/);
  const visuals = collectVisuals(ctx.store.events.list(ctx.chat.id));
  const events = ctx.store.events.list(ctx.chat.id);
  assert.deepEqual(visuals.get(id), {
    id,
    kind: "svg",
    code: "<svg>2</svg>",
    title: "A",
    lead: "図です。",
    shownBy: `visual:${events[0].id}`,
    updatedBy: [`visual:${events[1].id}`],
  });
  // 長い code・長い visual_id・空白のみの visual_id の正規化を確かめる
  assert.throws(() => ctx.tools.update({ visual_id: "   ", code: "<svg/>" }), /このチャットにありません/);
  assert.throws(() => ctx.tools.update({ visual_id: `  ${"x".repeat(VISUAL_TITLE_MAX + 30)}  `, code: "<svg/>" }), /このチャットにありません/);
  const updateErrors = ctx.store.events.list(ctx.chat.id).filter((e) => e.type === "visual" && e.data.action === "error" && e.data.tool === "update");
  const lastTwo = updateErrors.slice(-2);
  assert.equal(lastTwo[0].type === "visual" && lastTwo[0].data.action === "error" && lastTwo[0].data.visual_id, undefined);
  assert.equal(lastTwo[1].type === "visual" && lastTwo[1].data.action === "error" ? lastTwo[1].data.visual_id : undefined, "x".repeat(VISUAL_TITLE_MAX));
});

test("visual_guide: 共通の決まりと、頼んだ種類の書き方を返す（省けば全部）", () => {
  const ctx = setup();
  const chart = ctx.tools.guide(["chart"]);
  assert.match(chart, /共通の決まり/);
  assert.match(chart, /本文に visual_id や図の目印（<!-- … --> の HTML のコメント/);
  assert.match(chart, /--vis-chart-1/);
  assert.match(chart, /cdn\.jsdelivr\.net/);
  assert.match(chart, /# グラフ/);
  assert.doesNotMatch(chart, /# 画面のラフ/);
  const all = ctx.tools.guide([]);
  for (const heading of ["# 構造の図", "# グラフ", "# 画面のラフ", "# 動く部品", "# 数式"]) assert.ok(all.includes(heading), heading);
});
