// AI の会話を「使っている」かの判定。会話を消してよいかは、必ずここで決める（自分の DB も、ほかの Kickoff の DB も同じ関数で読む）。
// 会話の ID を持つ表・記録の種類を増やしたら、ここで数えるか、数えない理由を書く（見張り: db/eventReferences.ts の一覧と src/app/core/sessionColumns.test.ts）
import type { DatabaseSync } from "node:sqlite";
import { sessionIdsAmong } from "@/features/chat/core/db/eventReferences";
import type { SessionHolderIds } from "@/features/chat/core/ports";
import { SESSION_LINEAGE_SELECT } from "./sessionLineage";

/** chat の表のほかで会話の ID を持つ所（どれも、ids のうち持っているものを db で調べる） */
export interface SessionHolders {
  /** 離れた AI の会話の覚え（providerSwitch） */
  remembered: SessionHolderIds;
  /** ゴミ箱の行で待っている会話（trash） */
  awaiting: SessionHolderIds;
}

/**
 * どちらから見るか。own = 自分の DB（ゴミ箱の行で待つ会話そのものは守らない。守ると、行が自分自身を守っていつまでも消えない）/
 * sibling = ほかの Kickoff の DB（待っている会話も守る。片方で戻せるはずの会話を、もう片方が先に消さないように）
 */
export type SessionUseView = "own" | "sibling";

/** 判定で数えるものを変える（省けば全部を数える） */
interface SessionUseOptions {
  /** 写している最中の会話 */
  copying?: ReadonlySet<string>;
  /** false = 「元に戻す」で戻した会話そのものは数えない（写し元は守る。戻した会話を、利用者が一覧から選んでまた片付けられるように） */
  restored?: boolean;
  /** false = ゴミ箱の行で待つ会話の写し元は数えない（写した会話と写し元の行が一緒に待っていて、順に消せば済むのかを見分ける） */
  awaitingCopies?: boolean;
}

/** 1 つの SQL に渡す ID の数（引数の数の上限より十分小さく） */
const CHUNK = 500;

function chunksOf(ids: Iterable<string>): string[][] {
  const all = [...new Set(ids)];
  return Array.from({ length: Math.ceil(all.length / CHUNK) }, (_, i) => all.slice(i * CHUNK, (i + 1) * CHUNK));
}

const hasTable = (db: DatabaseSync, name: string) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));

/**
 * ids のうち、使っている会話。使っているのは、チャット（ゴミ箱のものも）の session_id と記録・離れた AI の覚え・ゴミ箱から戻した会話・写している最中の会話と、
 * それらの写し元（ゴミ箱の行で待つ会話の写し元も。消すのは写した会話が先）。候補の ID を索引で引くだけなので、重さは候補の数で決まる。
 * 相手の DB の版が古くて chats・chat_events がないなど、読めなければ投げる
 */
export function heldSessionIds(db: DatabaseSync, ids: Iterable<string>, holders: SessionHolders, view: SessionUseView, opts: SessionUseOptions = {}): Set<string> {
  const { copying, restored: restoredToo = true, awaitingCopies = true } = opts;
  // 戻した会話の表がまだない Kickoff には、戻す仕組みそのものがない
  const restores = hasTable(db, "restored_sessions");
  const directly = (chunk: string[], awaiting: boolean, restored = true): Set<string> => {
    const held = new Set([...sessionIdsAmong(db, chunk), ...holders.remembered(chunk, db), ...chunk.filter((id) => copying?.has(id))]);
    if (restores && restored) for (const id of restoredAmong(db, chunk)) held.add(id);
    if (awaiting) for (const id of holders.awaiting(chunk, db)) held.add(id);
    return held;
  };
  // 写し元の表がまだない Kickoff では、記録から割り出す（写し元が 1 件もないことにすると、相手の子チャットが頼る会話を消してしまう）
  const recorded = hasTable(db, "session_sources");
  const asSource = (chunk: string[]): string[] => {
    if (!recorded) return lineageSourcesAmong(db, chunk);
    const copies = copiesOf(db, chunk);
    const live = new Set(chunksOf(copies.map((c) => c.session_id)).flatMap((part) => [...directly(part, awaitingCopies)]));
    return copies.flatMap((c) => (live.has(c.session_id) ? [c.source_id] : []));
  };
  const held = new Set<string>();
  for (const chunk of chunksOf(ids)) {
    for (const id of directly(chunk, view === "sibling", restoredToo)) held.add(id);
    const rest = chunk.filter((id) => !held.has(id));
    if (rest.length > 0) for (const id of asSource(rest)) held.add(id);
  }
  return held;
}

const marksOf = (ids: readonly string[]) => ids.map(() => "?").join(", ");

const restoredAmong = (db: DatabaseSync, ids: readonly string[]): string[] =>
  (db.prepare(`SELECT session_id FROM restored_sessions WHERE session_id IN (${marksOf(ids)})`).all(...ids) as { session_id: string }[]).map((r) => r.session_id);

const copiesOf = (db: DatabaseSync, sourceIds: readonly string[]) =>
  db.prepare(`SELECT session_id, source_id FROM session_sources WHERE source_id IN (${marksOf(sourceIds)})`).all(...sourceIds) as { session_id: string; source_id: string }[];

/** 記録から割り出した写し元のうち ids にあるもの（写した会話はどれもチャットが持っているので、写し元はすべて使っている） */
const lineageSourcesAmong = (db: DatabaseSync, ids: readonly string[]): string[] =>
  (db.prepare(`SELECT DISTINCT source_id FROM (${SESSION_LINEAGE_SELECT}) WHERE source_id IN (${marksOf(ids)})`).all(...ids) as { source_id: string }[]).map((r) => r.source_id);

/** 自分の DB での判定（写している最中の会話はプロセスの中だけで覚える） */
export function createSessionUse(db: DatabaseSync, holders: SessionHolders) {
  const copying = new Map<string, number>();
  const held = (ids: Iterable<string>, opts: Omit<SessionUseOptions, "copying"> = {}): Set<string> => heldSessionIds(db, ids, holders, "own", { ...opts, copying: new Set(copying.keys()) });
  return {
    held,
    isHeld: (sessionId: string, opts?: Pick<SessionUseOptions, "awaitingCopies">): boolean => held([sessionId], opts).size > 0,
    /** ゴミ箱の行で待っている会話 */
    awaiting: (ids: Iterable<string>): Set<string> => new Set(chunksOf(ids).flatMap((chunk) => [...holders.awaiting(chunk, db)])),
    /** 写し終えて写し元を書くまで、写す元の会話を使っているものに数える（写している間に片付けない） */
    async whileCopying<T>(sourceId: string, copy: () => Promise<T>): Promise<T> {
      copying.set(sourceId, (copying.get(sourceId) ?? 0) + 1);
      try {
        return await copy();
      } finally {
        const left = (copying.get(sourceId) ?? 1) - 1;
        if (left > 0) copying.set(sourceId, left);
        else copying.delete(sourceId);
      }
    },
  };
}
