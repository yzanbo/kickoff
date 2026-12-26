// ノートのチャットをノートから外す（createNoteChatLink の unlink）: 途中で失敗したら、外した・ゴミ箱に入れたチャットも含めて全部を元に戻す
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import { Conflict } from "@/foundation/core/errors";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { testStore } from "@/app/core/testing/testStore";
import { createNoteChatLink } from "./notesLink";

/** フォルダ「設計」に 2 つのノートのチャット（先に作った方に子チャット）を置く。unlink は新しいものから順に扱う */
function setupLink(opts: { busy?: (chatId: number) => boolean; failAddAt?: number } = {}) {
  const store = testStore();
  const project = store.projects.create({ name: "案", repo_path: tempDir(), provider: "claude" });
  const chat = (title: string, extra: { note_path?: string; parent_chat_id?: number }) => store.chats.create({ project_id: project.id, provider: "claude", title, status: "completed", ...extra });
  const older = chat("古い", { note_path: "設計/a.md" });
  const child = chat("子", { parent_chat_id: older.id });
  const newer = chat("新しい", { note_path: "設計/b.md" });
  const forgotten: number[] = [];
  const published: BusEvent[] = [];
  let adds = 0;
  const link = createNoteChatLink({
    store,
    publish: (e) => void published.push(e),
    runner: {
      occupiedBy: () => null,
      requireIdle: () => {},
      cancelReservations: async () => {},
      isBusy: (chatId) => opts.busy?.(chatId) ?? false,
      reservationOf: () => null,
      requireNoWork: (chatId) => {
        if (opts.busy?.(chatId)) throw new Conflict("作業中");
      },
      forget: (chatId) => void forgotten.push(chatId),
    },
    trashBin: {
      addRecord: (item) => {
        if (++adds === opts.failAddAt) throw new Error("入れられない");
        return store.trash.add({ ...item, id: randomUUID(), trashed_at: new Date().toISOString() });
      },
    },
  });
  /** どれもノートを指したまま・ゴミ箱の行もなく・作業中の状態も捨てていないか */
  const untouched = () => {
    assert.deepEqual([store.chats.get(older.id)?.note_path, store.chats.get(newer.id)?.note_path, store.chats.get(child.id)?.parent_chat_id], ["設計/a.md", "設計/b.md", older.id]);
    assert.deepEqual([store.trash.list(project.id), forgotten], [[], []]);
  };
  return { store, project, link, older, child, newer, forgotten, published, untouched };
}

test("ゴミ箱へ: 2 つめのチャットを入れられなければ、1 つめも外さず・入れず（ゴミ箱の行も増えない）に失敗を返し、戻ったチャットを知らせ直す", () => {
  const { link, project, older, child, newer, published, untouched } = setupLink({ failAddAt: 2 });
  assert.throws(() => link.unlink(project.id, "設計", "trash"), /入れられない/);
  untouched();
  // 取引の中で出た知らせは巻き戻らないので、戻ったチャットを知らせ直す
  const resent = published.flatMap((e) => (e.type === "chat" ? [[e.chat.id, e.chat.note_path]] : []));
  assert.deepEqual(resent.sort(), [[older.id, "設計/a.md"], [child.id, null], [newer.id, "設計/b.md"]].sort());
});

test("ゴミ箱へ: あとで扱うチャットの子が作業中なら、変える前に断る", () => {
  const ctx = setupLink({ busy: (chatId) => chatId === ctx.child.id });
  assert.throws(() => ctx.link.unlink(ctx.project.id, "設計", "trash"), /作業中/);
  ctx.untouched();
});

test("ゴミ箱へ: 入れられれば、子孫ごとゴミ箱の行に入れ、作業中の状態を捨てる。残すならつながりを外すだけ", () => {
  const { store, link, project, older, child, newer, forgotten } = setupLink();
  link.unlink(project.id, "設計", "trash");
  assert.equal(store.trash.list(project.id).length, 2);
  assert.deepEqual([store.chats.get(older.id), store.chats.get(newer.id)], [undefined, undefined]);
  assert.deepEqual([...forgotten].sort(), [older.id, child.id, newer.id].sort());

  const kept = setupLink();
  kept.link.unlink(kept.project.id, "設計", "keep");
  assert.deepEqual([kept.store.chats.get(kept.older.id)?.note_path, kept.store.chats.get(kept.newer.id)?.note_path, kept.store.trash.list(kept.project.id)], [null, null, []]);
});

test("ノートと一緒にゴミ箱へ: 子孫ごと同じ行に入れ、作業中に数えているもの（子だけでも。状態の列が変わらない、作業場所を移している途中も）は、そのまま残す", () => {
  const { store, link, project, older, child, newer, forgotten } = setupLink({ busy: (chatId) => chatId === child.id });
  const { id } = store.trash.add({ id: "note", project_id: project.id, kind: "file", label: "設計", trashed_at: "2026-12-01T00:00:00Z" });
  link.trashed(project.id, "設計", id);
  assert.deepEqual([older, child, newer].map((c) => store.chats.get(c.id) !== undefined), [true, true, false]);
  assert.deepEqual(forgotten, [newer.id]);
});
