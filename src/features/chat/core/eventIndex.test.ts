import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { onTestFinished, test } from "vitest";
import { AI_SHOW_VISUAL_TOOL } from "@shared/chat/indexedTools";
import { visualIdLine } from "@shared/chat/visualEvent";
import { testStore } from "@/app/core/testing/testStore";
import { DB_FILE } from "@/foundation/core/db/db";
import { appDataDir } from "@/foundation/core/system/appEnv";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { databaseStats } from "./db/stats";
import { siblingSessionCheck } from "./sessions/siblingSessions";

type Store = ReturnType<typeof testStore>;

/**
 * prepare を包んでから店を開く（openDb は開いたときの prepare を取り込むので、後から包むと店の文を拾えない）。
 * record は、run の間にどの接続でも（自分で DB を開く読み取りも）prepare された chat_events の文を返す
 */
function recordedStore() {
  const original = DatabaseSync.prototype.prepare;
  let seen: Set<string> | null = null;
  DatabaseSync.prototype.prepare = function (this: DatabaseSync, ...args: Parameters<typeof original>) {
    seen?.add(args[0]);
    return original.apply(this, args);
  };
  onTestFinished(() => {
    DatabaseSync.prototype.prepare = original;
  });
  const record = (run: () => void): string[] => {
    const found = new Set<string>();
    seen = found;
    try {
      run();
    } finally {
      seen = null;
    }
    return [...found].filter((sql) => /\bchat_events\b/.test(sql));
  };
  return { store: testStore(), record };
}

/** 記録の店のすべての関数の呼び方（関数を足して書き忘れると型の検査で落ちる。SQL を流さずに返る引数では呼ばない） */
function eventCalls(store: Store): Record<keyof Store["events"], () => void> {
  const project = store.projects.create({ name: "p", repo_path: "/tmp/p", provider: "claude" });
  const create = (title: string) => store.chats.create({ project_id: project.id, provider: "claude", title, status: "completed" }).id;
  const chat = create("c");
  const other = create("d");
  const e = store.events;
  const a = e.add(chat, { type: "user", text: "はじめ", message_uuid: "u1" }).id;
  e.add(chat, { type: "tool_use", id: "v_old", name: AI_SHOW_VISUAL_TOOL, input: { kind: "svg", code: "<svg/>", lead: "旧", title: "旧題" } });
  e.add(chat, { type: "tool_result", tool_use_id: "v_old", content: visualIdLine("v-11111111"), is_error: false });
  e.add(chat, { type: "visual", action: "show", visual_id: "v-22222222", kind: "svg", code: "<svg/>", lead: "新", title: "新題" });
  const answer = e.add(chat, { type: "text", text: "答え" });
  const b = e.add(chat, { type: "result", status: "completed", session_id: "s1" }).id;
  return {
    get: () => e.get(a),
    recent: () => e.recent(chat, 5),
    list: () => {
      e.list(chat);
      e.list(chat, { after: a, types: ["user"], limit: 1 });
      e.list(chat, { before: b, desc: true });
      e.list(chat, { types: ["tool_use"], light: true, mainOnly: true });
    },
    after: () => e.after(chat, a),
    before: () => {
      e.before(chat, b, 5);
      e.before(chat, null, 5);
    },
    range: () => e.range(chat, a, b),
    byIds: () => e.byIds(chat, [a, b]),
    metas: () => e.metas(chat, a, b),
    resultIdsBefore: () => e.resultIdsBefore(chat, b, 5),
    resultIdsFrom: () => e.resultIdsFrom(chat, a, b, 5),
    latestMainTextId: () => e.latestMainTextId(chat),
    maxId: () => e.maxId(),
    hasBetween: () => e.hasBetween(chat, a, b),
    mainTexts: () => e.mainTexts(chat, b),
    hasBefore: () => e.hasBefore(chat, b),
    has: () => e.has(chat, a),
    findVisualTitle: () => {
      for (const id of ["v-11111111", "v-22222222"]) {
        e.findVisualTitle(chat, id);
        e.findVisualTitle(chat, id, { mainOnly: true });
      }
    },
    parentedVisualsInRange: () => e.parentedVisualsInRange(chat, a, b),
    turnVisualBindingEvents: () => e.turnVisualBindingEvents(chat, a),
    conversation: () => e.conversation(chat),
    latestUserId: () => e.latestUserId(chat),
    latestResultId: () => e.latestResultId(chat),
    latestUnreadId: () => e.latestUnreadId(chat),
    sessionRecords: () => e.sessionRecords(chat),
    pendingWorkplaceMove: () => e.pendingWorkplaceMove(chat),
    pendingHandoff: () => e.pendingHandoff(chat),
    pendingRestrictionChange: () => e.pendingRestrictionChange(chat),
    finishedWorkIds: () => e.finishedWorkIds(chat, a),
    workplaceMoves: () => e.workplaceMoves(chat),
    uploadIdsIn: () => e.uploadIdsIn([chat, other]),
    uploadsInUse: () => e.uploadsInUse(["x"]),
    latestId: () => {
      e.latestId(chat);
      e.latestId(chat, { type: ["result", "error"], mainText: true, before: b });
    },
    exists: () => e.exists(chat, { after: a, type: "compact" }),
    latestResult: () => e.latestResult(chat, { withSession: true, before: b }),
    forSubagents: () => e.forSubagents(chat),
    feed: () => e.feed(),
    search: () => {
      e.search("索引を");
      e.search("索引を", { projectId: project.id, chatId: chat });
      e.search("索引");
      e.search("索引", { chatId: chat });
      e.search("索引", { projectId: project.id });
    },
    add: () => e.add(chat, { type: "text", text: "追加" }),
    write: () => e.write(chat, { type: "text", text: "追加" }),
    publish: () => e.publish(chat, answer),
    patchData: () => e.patchData(chat, b, "result", {}),
    setParent: () => e.setParent(chat, answer.id, "text", "t1"),
    workflowArgs: () => e.workflowArgs(chat, "v_old"),
    updateWorkflow: () => e.updateWorkflow(chat, b, { task_id: "w", tool_use_id: null, name: "", run_id: null, script: null, session_id: "s", status: "running", phase: null, agents: [], duration_ms: null }),
    copy: () => e.copy(chat, other, b),
    remapSession: () => e.remapSession(chat, "s1", "s2"),
    deleteFrom: () => e.deleteFrom(chat, b),
    purgeBatch: () => e.purgeBatch(other),
  };
}

/** 文の計画（値は NULL で見る） */
function planOf(store: Store, sql: string): string[] {
  const params = (sql.match(/\?/g) ?? []).map((): SQLInputValue => null);
  return (store.db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as { detail: string }[]).map((r) => r.detail);
}

test("記録の店のチャットごとの読み取りは、どれも覆う索引 idx_chat_events_meta か主キーで引く（(chat_id, id) の索引 idx_chat_events_chat を足しても引き方は同じなので作らない）", () => {
  const { store, record } = recordedStore();
  // feed・search はチャットをまたぐ（端から読まないことは下のテストで見る）。uploadIdsIn も、チャットの数が多いと SQLite が添付の部分索引を選ぶ
  // （全部のチャットの添付のある記録を読んでから絞る。続けて呼ぶ uploadsInUse と同じ量）。ここで見るのは少ないとき
  const { feed: _feed, search: _search, ...calls } = eventCalls(store);
  const statements = record(() => Object.values(calls).forEach((call) => call())).filter((sql) => /^\s*SELECT/i.test(sql) && /\bchat_id\b/.test(sql));
  assert.ok(statements.length >= 20, `読み取りの文が少ない: ${statements.length}`);
  assert.equal(store.db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = 'idx_chat_events_chat'").get()?.n, 0);
  const plans = statements.map((sql) => planOf(store, sql));
  statements.forEach((sql, i) => {
    const steps = plans[i].filter((d) => /^(SEARCH|SCAN) /.test(d));
    assert.ok(steps.length > 0, sql);
    for (const step of steps) assert.match(step, /USING (COVERING )?INDEX idx_chat_events_meta|USING INTEGER PRIMARY KEY/, `${sql}\n→ ${step}`);
  });
  // 足すと、覆わない読み取りは細い方の索引を選ぶが、引く列（chat_id・id の範囲）は同じ（索引の名前と覆うかだけが違う）
  const way = (plan: string[]) => plan.map((d) => d.replace(/USING (COVERING )?INDEX idx_chat_events_(chat|meta)/, "USING INDEX"));
  store.db.exec("CREATE INDEX idx_chat_events_chat ON chat_events(chat_id, id)");
  statements.forEach((sql, i) => assert.deepEqual(way(planOf(store, sql)), way(plans[i]), sql));
});

/** chat_events を読み書きしない関数 */
const NO_SQL: readonly string[] = ["publish"];

/** 全部の記録を読んでよい文と、その理由 */
const FULL_READS: readonly { reason: string; sql: RegExp }[] = [
  // チャットかプロジェクトで絞る検索には当てない（絞る条件が後ろに続く。そのチャットの記録だけを読める）
  { reason: "どこでも探す 2 文字以下の検索は、全文検索の索引（trigram）が使えない", sql: /e\.text LIKE \$pattern ESCAPE '\\'\s+ORDER BY/ },
  { reason: "記録の件数は、診断の記録を取るときだけ数える", sql: /^SELECT COUNT\(\*\) AS n FROM chat_events$/ },
  { reason: "記録の多いチャットは、診断の記録を取るときだけ数える", sql: /GROUP BY e\.chat_id ORDER BY events DESC/ },
];

/** 記録の表（別名も）を端から読むか。idx_chat_events_session を端から読むのは、セッションを指す記録だけなので数えない */
function readsAll(store: Store, sql: string): boolean {
  const names = new Set(["chat_events", ...[...sql.matchAll(/\bchat_events (?:AS )?([a-z]\w*)\b/g)].map((m) => m[1])]);
  return planOf(store, sql).some((step) => names.has(/^SCAN (\w+)/.exec(step)?.[1] ?? "") && !/ USING INDEX idx_chat_events_session$/.test(step));
}

test("記録を読み書きする文は、全部の記録を端から読まない（読んでよい文は FULL_READS に理由を書く。ここで流さない文は見つけられない）", () => {
  const { store, record } = recordedStore();
  const statements = new Set<string>();
  for (const [name, call] of Object.entries(eventCalls(store))) {
    const found = record(call);
    assert.equal(found.length === 0, NO_SQL.includes(name), `${name}: chat_events の文が ${found.length} 件`);
    for (const sql of found) statements.add(sql);
  }
  // ほかの Kickoff の DB は、店を通さずに読む
  const root = tempDir();
  const sibling = path.join(appDataDir(root, "production"), DB_FILE);
  fs.mkdirSync(path.dirname(sibling), { recursive: true });
  testStore({ file: sibling }).close();
  const elsewhere = record(() => siblingSessionCheck(appDataDir(root, "development"), root)(["s1", "s2"], { remembered: () => new Set(), awaiting: () => new Set() }));
  assert.equal(elsewhere.length, 1);
  const own = record(() => store.sessionUse.held(["s1", "s2"]));
  assert.equal(own.length, 1);
  for (const sql of [...elsewhere, ...own, ...record(() => databaseStats(store.db, null))]) statements.add(sql);

  const full = [...statements].filter((sql) => readsAll(store, sql));
  assert.deepEqual(full.filter((sql) => !FULL_READS.some((r) => r.sql.test(sql))), []);
  // 直して要らなくなった例外を残さない（残すと、同じ形の全件読みを見逃す）
  for (const r of FULL_READS) assert.ok(full.some((sql) => r.sql.test(sql)), `もう当たる文がない例外: ${r.reason}`);
});
