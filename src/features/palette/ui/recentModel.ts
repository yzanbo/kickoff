// ⌘K の「最近開いたもの」と使い方の点数の計算（純粋）。覚えるのは何をいつ開いたかだけ（名前・中身は覚えず、出すときに持ち主の行から引く）。
// 使い方は「開いた重み」を時刻と一緒に覚え、古いほど軽く数える（半減期 HALF_LIFE_MS で減らしてから 1 を足す）。
// 打った言葉と選んだ行の組（「へ」→「変更」）も同じ形で覚え、打った言葉が同じ・頭が同じときに点数を足す
import { foldQuery } from "@shared/foundation/search/nameMatch";

/**
 * 開いたものを指すもの（kind は持ち主が決める種類・id はその種類の中の ID で、プロジェクト・作業場所は入れない。
 * projectId はそのもののプロジェクトで、プロジェクトに属さないもの（アプリの設定・「全〇〇」の画面）と、id だけで決まりプロジェクトを移ることもあるもの
 * （チャット。移しても同じ鍵にする）は null。作業場所はワークツリーのフォルダ、本体・持たないものは null）
 */
export interface RecentRef {
  kind: string;
  id: string;
  projectId: number | null;
  worktree?: string | null;
}

/** 最近開いたもの 1 件（新しい順に並べて覚える） */
export interface RecentEntry extends RecentRef {
  /** 最後に開いた時刻（ms） */
  at: number;
  /** 開いた重み（at の時点の値。開くたびに減らしてから 1 を足す） */
  weight: number;
  /** AI のツールが開いた（最後の開き方。人が開き直せば外れる） */
  byAi?: boolean;
}

/** 打った言葉と選んだ行の組 1 つ */
export interface PickEntry {
  /** 比べる形にそろえた打った言葉 */
  query: string;
  key: string;
  at: number;
  weight: number;
}

/** 覚える件数の上限（古いものから捨てる。何も打たないときに出すのは RECENT_MORE 件まで） */
export const RECENT_LIMIT = 300;
/** 何も打たないときにふだん出す数と、「もっと見る」で広げる数（開き直すとふだんの数に戻る） */
export const RECENT_SHOWN = 5;
export const RECENT_MORE = 20;
export const PICK_LIMIT = 300;
/** 同じものの「開いた」がこの間に続いたら 1 回に数える（⌘K で選んだ知らせと、画面が描いた知らせ・AI が開いた知らせが重なるため） */
export const MERGE_MS = 5000;
/** 使い方の重みが半分になるまでの時間 */
export const HALF_LIFE_MS = 3 * 24 * 60 * 60 * 1000;
/** 使い方で足す点数の上限（合い方の点数 0〜100 に足す。開いた分と、打った言葉と選んだ行の組の分） */
const OPEN_BOOST = 20;
const PICK_BOOST = 15;

/** 開いたものの鍵（同じものは 1 行にまとめる。プロジェクト・作業場所が違えば別のもの。JSON の配列なので、id に何が入っていてもほかの欄と混ざらない） */
export const recentKey = (r: RecentRef): string => JSON.stringify([r.kind, r.projectId, r.id, r.worktree ?? null]);

/** at の時点の重みを now まで減らした値 */
export const decayed = (weight: number, at: number, now: number): number => weight * 2 ** (-Math.max(0, now - at) / HALF_LIFE_MS);

/** 開いたことを足す（いちばん上へ。MERGE_MS の中で続いた同じものは 1 回に数え、AI が開いた印は残す） */
export function addOpened(entries: readonly RecentEntry[], ref: RecentRef, { now, byAi = false }: { now: number; byAi?: boolean }): RecentEntry[] {
  const key = recentKey(ref);
  const before = entries.find((e) => recentKey(e) === key);
  const merged = before !== undefined && now - before.at < MERGE_MS;
  const weight = !before ? 1 : merged ? before.weight : decayed(before.weight, before.at, now) + 1;
  const ai = merged ? byAi || before.byAi === true : byAi;
  const entry: RecentEntry = { kind: ref.kind, id: ref.id, projectId: ref.projectId, ...(ref.worktree ? { worktree: ref.worktree } : {}), at: now, weight, ...(ai ? { byAi: true } : {}) };
  return [entry, ...entries.filter((e) => recentKey(e) !== key)].slice(0, RECENT_LIMIT);
}

/** 打った言葉と選んだ行の組を足す（空の言葉は覚えない） */
export function addPicked(picks: readonly PickEntry[], query: string, key: string, now: number): PickEntry[] {
  const q = foldQuery(query);
  if (!q) return [...picks];
  const before = picks.find((p) => p.query === q && p.key === key);
  const weight = before ? decayed(before.weight, before.at, now) + 1 : 1;
  return [{ query: q, key, at: now, weight }, ...picks.filter((p) => p !== before)].slice(0, PICK_LIMIT);
}

/**
 * 使い方で足す点数を、使ったことのある行の鍵ごとに求める（開いた重みと、いま打った言葉に合う組の重みから。どちらも重いほど上限に近づく。
 * 載っていない鍵は 0）。打った言葉をそろえるのは 1 回だけ（数の多いファイルなどの行ごとに求め直さない）
 */
export function usageBoosts(entries: readonly RecentEntry[], picks: readonly PickEntry[], query: string, now: number): ReadonlyMap<string, number> {
  const opened = new Map<string, number>();
  for (const e of entries) opened.set(recentKey(e), decayed(e.weight, e.at, now));
  const picked = new Map<string, number>();
  const q = foldQuery(query);
  if (q) {
    for (const p of picks) {
      // 同じ言葉なら全部、頭が同じ（「へ」と「へんこう」）なら半分
      const share = p.query === q ? 1 : p.query.startsWith(q) || q.startsWith(p.query) ? 0.5 : 0;
      if (share > 0) picked.set(p.key, (picked.get(p.key) ?? 0) + share * decayed(p.weight, p.at, now));
    }
  }
  const boosts = new Map<string, number>();
  for (const key of new Set([...opened.keys(), ...picked.keys()])) {
    const o = opened.get(key) ?? 0;
    const k = picked.get(key) ?? 0;
    boosts.set(key, OPEN_BOOST * (o / (o + 2)) + PICK_BOOST * (k / (k + 1)));
  }
  return boosts;
}

/** 1 件を最近開いたものから消す（右クリックの「最近開いたものから消す」。使い方の点数も消すので、打った言葉と選んだ行の組からも外す） */
export function forgetRecent(entries: readonly RecentEntry[], picks: readonly PickEntry[], key: string): { entries: RecentEntry[]; picks: PickEntry[] } {
  return { entries: entries.filter((e) => recentKey(e) !== key), picks: picks.filter((p) => p.key !== key) };
}

/** 何も打たないときに出す最近開いたもの（新しい順。いま見ているものと、出せないもの（もう開けない・OFF の種類）を除いて limit 件まで） */
export function recentToShow(entries: readonly RecentEntry[], { shown, canShow, limit }: { shown: ReadonlySet<string>; canShow: (entry: RecentEntry) => boolean; limit: number }): RecentEntry[] {
  return entries.filter((e) => !shown.has(recentKey(e)) && canShow(e)).slice(0, limit);
}

const isString = (v: unknown): v is string => typeof v === "string";
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** 保存から読み直す（形の合わない項目は捨てる。壊れた値は空） */
export function parseRecents(value: unknown): RecentEntry[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.flatMap((v): RecentEntry[] => {
    if (!v || typeof v !== "object") return [];
    const { kind, id, projectId, worktree, at, weight, byAi } = v as Record<string, unknown>;
    if (!isString(kind) || !isString(id) || !(projectId === null || isNumber(projectId)) || !isNumber(at) || !isNumber(weight)) return [];
    return [{ kind, id, projectId, ...(isString(worktree) && worktree ? { worktree } : {}), at, weight, ...(byAi === true ? { byAi: true } : {}) }];
  });
}

/** recentKey の形の鍵か（形の違う鍵はどの行にも当たらず、点数を足さないまま上限の数を埋めるので読まない） */
function isRecentKey(key: string): boolean {
  let value: unknown;
  try {
    value = JSON.parse(key);
  } catch {
    return false;
  }
  if (!Array.isArray(value) || value.length !== 4) return false;
  const [kind, projectId, id, worktree] = value as unknown[];
  return isString(kind) && (projectId === null || isNumber(projectId)) && isString(id) && (worktree === null || isString(worktree));
}

export function parsePicks(value: unknown): PickEntry[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.flatMap((v): PickEntry[] => {
    if (!v || typeof v !== "object") return [];
    const { query, key, at, weight } = v as Record<string, unknown>;
    return isString(query) && isString(key) && isRecentKey(key) && isNumber(at) && isNumber(weight) ? [{ query, key, at, weight }] : [];
  });
}
