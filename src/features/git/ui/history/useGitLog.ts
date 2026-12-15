import { useEffect, useMemo, useState } from "react";
import type { GitCommit, GitLog, GitRefs } from "@shared/git/types";
import { errorText, useQuery } from "@/foundation/ui/query";
import { useServerEvent } from "@/foundation/ui/api/events";
import { useWorktrees, worktreesStore } from "@/foundation/ui/workplace/worktreesStore";
import { useWorkplace } from "@/foundation/ui/workplace/workplaceContext";
import { workplaceKey } from "@/foundation/ui/workplace/workplace";
import { layoutGraph, linearChain } from "./commitGraph";
import { appendPage, readLogRange, sameLogStart } from "./gitLogPages";
import { gitApi } from "@/features/git/ui/api";
import { workdirInput } from "@/foundation/ui/api/workdir";

const NO_COMMITS: GitCommit[] = [];

/**
 * 履歴（すべてのブランチ）とグラフ。active（履歴を表示している）の間だけ読み、version が変わったら
 * （変更の一覧を取り直したら）読み込んだ範囲ごと読み直す。中身が同じなら描き直さない。「さらに読み込む」で続きを足す。
 * file を渡せば、そのファイルを変えたコミットだけ（ファイルの履歴。グラフは表の並びの 1 本の線: linearChain）
 */
export function useGitLog(projectId: number, active: boolean, version: number, file: string | null = null) {
  // 履歴・ブランチは作業場所ごと（ワークツリーの一覧はプロジェクトで共通）
  const target = useWorkplace(projectId);
  const at = workplaceKey(target);
  // 表の中身の印（作業場所と、絞っているファイル）
  const logKey = file === null ? at : `${at}\0${file}`;
  const [loadingMore, setLoadingMore] = useState(false);
  const [reload, setReload] = useState(0);
  // 読み込んだ範囲（コミットの数。作業場所・絞っているファイルごと。0 = 1 ページ）
  const [range, setRange] = useState({ at: logKey, count: 0 });
  // ブランチ・リモート・タグ・stash（左の一覧）。取れなくても履歴は出す
  const refs = useQuery(at, () => gitApi("GET /api/projects/:projectId/git/refs", workdirInput(target)), { enabled: active, deps: [version, reload], same: sameJson });
  // 読み込んだところまで（初めは 1 ページ）を読み直す。先頭が同じなら描き直さない（読み込んだ続きも残す）
  const readPage = (skip: number) => gitApi("GET /api/projects/:projectId/git/log", workdirInput(target, file === null ? { skip } : { skip, path: file }));
  const log = useQuery(logKey, () => readLogRange(readPage, range.at === logKey ? range.count : 0), { enabled: active, deps: [version, reload], same: sameLogStart });
  // ワークツリー（プロジェクトで共通の一覧。作る・消すと取り直される）。見ている間は、古くなっていれば取り直す
  const worktrees = useWorktrees(projectId);
  useEffect(() => {
    if (active) worktreesStore.ensure(projectId);
  }, [projectId, active, version, reload]);
  // ゴミ箱から「リセットで外れたコミット」を戻すとブランチができるが、Git の状態（version）は変わらないので、このプロジェクトのゴミ箱が変わったら読み直す
  useServerEvent("trash", (e) => {
    if (active && e.project_id === projectId) setReload((n) => n + 1);
  });
  const loaded = log.data?.commits.length ?? 0;

  // 続きを足す（読む間に取り直しが先に返って一覧が変わったら足さない）
  const loadMore = async () => {
    const base = log.data;
    if (!base) return;
    setLoadingMore(true);
    await readPage(loaded)
      .then((page) => {
        log.setData((prev) => appendPage(prev, base, page));
        setRange({ at: logKey, count: loaded + page.commits.length });
      })
      .finally(() => setLoadingMore(false));
  };

  // 失敗したときは空の一覧（読み込み中とは区別する）
  const commits = log.data?.commits ?? (log.error ? NO_COMMITS : undefined);
  const more = Boolean(log.data?.more);
  const graph = useMemo(() => layoutGraph(file === null ? (commits ?? NO_COMMITS) : linearChain(commits ?? NO_COMMITS, more)), [commits, file, more]);
  const showRange = (next: GitLog) => {
    log.setData(next);
    setRange({ at: logKey, count: next.commits.length });
  };
  return { worktrees, refs: refs.data, commits, more, file, loading: log.loading, error: errorText(log.error), graph, loadMore, loadingMore, showRange, refresh: () => setReload((n) => n + 1) };
}

const sameJson = (a: GitRefs, b: GitRefs) => JSON.stringify(a) === JSON.stringify(b);

export type GitLogController = ReturnType<typeof useGitLog>;
