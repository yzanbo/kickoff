// チャットに添える進みの見張り（progressWatch.ts）: 進みの変わったタスクの、前と後の付けるチャットだけを知らせ直すこと。bus と店は偽物
import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import type { TaskProgress } from "./chatProgress";
import type { TaskRow } from "./db/tasks";
import { watchTaskProgress } from "./progressWatch";
import { makeTaskRow, watchBus } from "./testing";

const progress = (checked: number, path: number[]): TaskProgress => ({ counts: { checked, total: 9, name: "実装 1 のステップ", worker_chat_id: path[0]! }, path });

/** 見張りを組む（知らせ直しは、本物と同じく chat の知らせとして bus に戻る） */
function watcher(rows: { list: TaskRow[] }, found: Map<number, TaskProgress>, broken: ReadonlySet<number> = new Set()) {
  const [looked, republished, warned]: [number[], number[][], unknown[]] = [[], [], []];
  let noRows = false;
  const { emit } = watchBus(({ subscribe, send }) =>
    watchTaskProgress({
      subscribe,
      rows: () => {
        if (noRows) throw new Error("行を読めない");
        return rows.list;
      },
      progressOf: (row) => {
        looked.push(row.id);
        if (broken.has(row.id)) throw new Error("数を読めない");
        return found.get(row.id) ?? null;
      },
      republish: (ids) => {
        republished.push([...ids]);
        for (const id of ids) send({ type: "chat", chat: makeChat(id) });
      },
      log: { warn: (...args) => void warned.push(args) },
    }),
  );
  /** その知らせで知らせ直したチャット（なければ空） */
  const after = async (e: Parameters<typeof emit>[0]) => {
    republished.length = 0;
    looked.length = 0;
    await emit(e);
    return republished.flat();
  };
  return { after, looked, warned, unreadable: (on: boolean) => void (noRows = on) };
}

test("進みの見張り: 数が変わったら、作業を頼まれたチャットと先祖だけを知らせ直し、変わらなければ何もしない（自分の知らせ直しでは求め直さない）", async () => {
  const found = new Map([[1, progress(0, [7, 5])], [2, progress(3, [8])]]);
  const w = watcher({ list: [makeTaskRow(1, { worker_chat_id: 7 }), makeTaskRow(2, { worker_chat_id: 8 })] }, found);
  // 始めるときに覚えるので、初めの知らせで全部を配り直さない
  assert.deepEqual(w.looked, [1, 2]);
  assert.deepEqual(await w.after({ type: "tasks", project_id: 1, number: 1 }), []);
  found.set(1, progress(1, [7, 5]));
  assert.deepEqual(await w.after({ type: "tasks", project_id: 1, number: 1 }), [7, 5]);
  assert.deepEqual(w.looked, [1]);
  assert.deepEqual(await w.after({ type: "tasks", project_id: 1, number: 1 }), []);
  // 関わりのないチャットの知らせでは求め直さない
  await w.after({ type: "chat", chat: makeChat(99) });
  assert.deepEqual(w.looked, []);
});

test("進みの見張り: 別のチャットに頼み直す・親から外す・割合を出さなくなると、前に付けていたチャットも知らせ直す", async () => {
  const rows = { list: [makeTaskRow(1, { worker_chat_id: 7 })] };
  const found = new Map([[1, progress(2, [7, 5])]]);
  const w = watcher(rows, found);
  // 起動してすぐ親から外した（tasks の知らせは出ない）: 前の親 5 の色も消す
  found.set(1, progress(2, [7]));
  assert.deepEqual(await w.after({ type: "chat", chat: makeChat(7) }), [7, 5]);
  rows.list = [makeTaskRow(1, { worker_chat_id: 8 })];
  found.set(1, progress(2, [8]));
  assert.deepEqual(await w.after({ type: "tasks", project_id: 1, number: 1 }), [7, 8]);
  // 作業を頼まれたチャットの記録がなくなり、見張りから外れた
  rows.list = [];
  assert.deepEqual(await w.after({ type: "tasks", project_id: 1, number: 1 }), [8]);
});

test("進みの見張り: まだタスクにつながっていない頼まれたチャットも、つながった知らせで付ける", async () => {
  const found = new Map<number, TaskProgress>();
  const w = watcher({ list: [makeTaskRow(1, { worker_chat_id: 7 })] }, found);
  found.set(1, progress(0, [7]));
  assert.deepEqual(await w.after({ type: "chat", chat: makeChat(7) }), [7]);
});

test("進みの見張り: 1 つのタスクの進みを読めなくても、ほかのタスクの変化は知らせ、読めなかったものは関わりのない次の知らせで求め直す。記録は 1 回だけ", async () => {
  const found = new Map([[1, progress(0, [7])], [2, progress(0, [8, 5])]]);
  const broken = new Set<number>();
  const w = watcher({ list: [makeTaskRow(1, { worker_chat_id: 7 }), makeTaskRow(2, { worker_chat_id: 8 })] }, found, broken);
  found.set(1, progress(1, [7]));
  found.set(2, progress(1, [8]));
  broken.add(2);
  // 番号のない知らせは、プロジェクトの全部を求め直す
  assert.deepEqual(await w.after({ type: "tasks", project_id: 1, number: null }), [7]);
  assert.deepEqual(await w.after({ type: "chat", chat: makeChat(99) }), []);
  assert.deepEqual([w.looked, w.warned.length], [[2], 1]);
  broken.clear();
  // 前の様子を持ったままなので、もう付けない親 5 の色も消せる
  assert.deepEqual(await w.after({ type: "chat", chat: makeChat(99) }), [8, 5]);
  await w.after({ type: "chat", chat: makeChat(99) });
  assert.deepEqual(w.looked, []);
});

test("進みの見張り: 行を読めなかった回の知らせは捨てず、次の回に求め直す", async () => {
  const found = new Map([[1, progress(0, [7])]]);
  const row = makeTaskRow(1, { worker_chat_id: 7 });
  const rows = { list: [row] };
  const w = watcher(rows, found);
  found.set(1, progress(1, [7]));
  w.unreadable(true);
  assert.deepEqual(await w.after({ type: "tasks", project_id: 1, number: 1 }), []);
  w.unreadable(false);
  assert.deepEqual(await w.after({ type: "chat", chat: makeChat(99) }), [7]);
});
