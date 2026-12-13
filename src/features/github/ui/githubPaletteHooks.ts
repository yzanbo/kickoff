// ⌘K の「PR」「Issue」「CI の実行」の節が同じ形で使う hook: 最近開いたものを持ち主の API で引き直した行・続きの頁を足りない間だけ読み足すこと・
// PR と Issue が 1 回の読みを分け合う「最後に読んだ issue・PR」。行は ./githubItemPaletteSource.tsx・./ci/ciRunPaletteSource.tsx
import { useEffect, useEffectEvent } from "react";
import type { GitHubSeenItems } from "@shared/github/types";
import type { Project } from "@shared/projects/types";
import { useQuery } from "@/foundation/ui/query";
import { createKeyedStore } from "@/foundation/ui/store/keyedStore";
import { useKeyedStore } from "@/foundation/ui/store/useStore";
import type { PaletteItem, RecentEntry } from "@/features/palette/ui";
import { recentProjectIds, useToolViewRecents } from "@/features/projects/ui";
import { githubPaletteApi } from "./api/palette";

/** GitHub に聞けなかったときの見出しの右の注意 */
export const GITHUB_OFFLINE_NOTE = "GitHub に聞けないので、前に読んだものから";

/** 最近開いたものの引き直し方（節ごと。R は最近開いたもの 1 件が指すもの、I は引いたもの） */
export interface RecentLookup<R, I> {
  /** 最近開いたものの種類（RecentRef の kind） */
  recentKind: string;
  /** 引き直す問い合わせの鍵の頭（節ごとに分ける） */
  queryKey: readonly string[];
  /** 最近開いたもの 1 件が指すもの（この節のものでなければ null） */
  refOf: (entry: RecentEntry) => R | null;
  /** 鍵に入れる、指すものの文字 */
  refText: (ref: R) => string;
  /** そのプロジェクトの指すものをまとめて引く（もうないものは返さない） */
  lookup: (projectId: number, refs: R[]) => Promise<readonly I[]>;
  /** 引いたものが指すものか */
  same: (item: I, ref: R) => boolean;
  /** 最近開いたものにだけ出す行 */
  row: (project: Project, item: I) => PaletteItem;
}

/** 最近開いたものの行（新しい順。プロジェクトごとにまとめて引き直し、引けなければそのプロジェクトのものは出さない。もうないものも出さない） */
export function useRecentLookupRows<R, I>(def: RecentLookup<R, I>, on: boolean): PaletteItem[] {
  const recents = useToolViewRecents(def.recentKind, on);
  const refs = recents.flatMap(({ entry, project }) => {
    const ref = def.refOf(entry);
    return ref === null ? [] : [{ project, ref }];
  });
  const ids = recentProjectIds(refs);
  const { data } = useQuery(
    refs.length > 0 ? [...def.queryKey, ...refs.map((r) => `${r.project.id}:${def.refText(r.ref)}`)] : null,
    () =>
      Promise.all(
        ids.map(async (id) => {
          const mine = refs.filter((r) => r.project.id === id).map((r) => r.ref);
          return [id, await def.lookup(id, mine).catch((): readonly I[] => [])] as const;
        }),
      ),
    { keepPrevious: true },
  );
  const found = new Map(data ?? []);
  return refs.flatMap(({ project, ref }) => {
    const item = found.get(project.id)?.find((i) => def.same(i, ref));
    return item ? [def.row(project, item)] : [];
  });
}

/**
 * 続きの頁（useCursorPages）を、足りない間（short）だけ読み足す。読める間（続きがあり、読んでいる最中・失敗のあとでない）か・頁・short が
 * 変わるたびに決め直す（読める間を依存に入れないと、頁が届いてから読み込み中が外れたときに決め直さず、続きを読むのが止まる）。
 * short は中で読む値が変わったときだけ別の関数になる（React Compiler が覚える）。足りないかは描いたあとに数える（頁から行を作ると描くたびに別の行になる）。
 * loadMore は描くたびに作り直されるので、依存に入れない（入れると描くたびに effect が走る）
 */
export function useLoadMoreWhileShort<P extends { cursor: string | null }>(
  page: P | undefined,
  { loadingMore, moreError, loadMore }: { loadingMore: boolean; moreError: Error | null; loadMore: () => void },
  short: (page: P) => boolean,
): void {
  const canLoad = !!page?.cursor && !loadingMore && !moreError;
  const loadIfShort = useEffectEvent(() => {
    if (canLoad && page && short(page)) loadMore();
  });
  useEffect(() => loadIfShort(), [canLoad, page, short]);
}

/**
 * 最後に読んだ issue・PR（コアが覚えたもの。GitHub に聞かない）。PR と Issue の節が 1 回の読みを分け合う。
 * ⌘K で使い始めるたびに読み直す（読み直しが届くまでは前に読んだもの）
 */
const seenStore = createKeyedStore<number, GitHubSeenItems>({ load: (projectId) => githubPaletteApi.seen(projectId), maxAge: 0 });

/** そのプロジェクトの最後に読んだ issue・PR（projectId が undefined なら読まない。届くまでは undefined） */
export function useGitHubSeen(projectId: number | undefined): GitHubSeenItems | undefined {
  return useKeyedStore(seenStore, projectId).data;
}
