// 全 Docker の画面の状態と操作（欄の並び・Mac 全体と Kickoff の外の様子・いちばん下のアーカイブと共通・外のコンテナの操作・右に出すログとその覚え・2 欄の出し方。欄の中は AllDockerSections。描くのは AllDockerPage）
import { useMemo, useState } from "react";
import type { DockerOutsideActionBody, DockerOverview } from "@shared/docker/types";
import { COMMON_PROJECT_LABEL, isCommonProject } from "@shared/projects/kinds";
import { errorText } from "@/foundation/ui/query";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { useListDetail } from "@/foundation/ui/kit/layout/useListDetail";
import { useAllViewProjects, useAllViewSelection, useProjects } from "@/features/projects/ui";
import { allDockerApi } from "@/features/docker/ui/api/docker";
import { storage } from "@/features/docker/ui/storage";
import { useWatchedDocker } from "@/features/docker/ui/useWatchedDocker";
import { allDockerSections, allDockerSelectedText, isLiveSelection, parseAllDockerSelected, restProjects, type AllDockerSelection } from "./allDockerModel";
import { useShareAllDockerLogs } from "./allDockerUserView";

/** 右に出しているログ（覚えた開いたログと、チップを選び直す合図 nonce。開くたびに変え、覚えたものから開き直したときは 0） */
export type AllDockerLogs = AllDockerSelection & { nonce: number };

/** 全 Docker の画面の状態と操作（AllDockerPage が描く） */
export function useAllDockerPage() {
  // 共通は欄を作らない（Kickoff の外のコンテナのログを渡す先にだけ使う）
  const { projects, common } = useAllViewProjects();
  // ポートの持ち主の名前は、欄のないプロジェクト（アーカイブ・共通）も引く
  const { projects: all } = useProjects();
  const names = new Map(all.map((p) => [p.id, isCommonProject(p) ? COMMON_PROJECT_LABEL : p.name]));
  // Mac 全体と Kickoff の外は、どのプロジェクトの変化でも数・ポートが変わるので、どの docker_changed でも取り直す
  const { query, reload, openEngine } = useWatchedDocker<DockerOverview>(["allDocker"], { list: allDockerApi.overview, watch: allDockerApi.watch, openEngine: allDockerApi.openEngine }, () => true);
  const { setData } = query;
  // アーカイブしたプロジェクトと共通は、コンテナのあるものだけをいちばん下の欄にまとめる（数は様子から）
  const sections = allDockerSections(projects, restProjects(all, query.data?.projects ?? []));
  // 開いたログは覚え、画面を移って戻った・開き直したときも同じものを開く（全 GitHub と同じ決まり。もうないものは開かない = isLiveSelection）
  const outside = query.data?.outside ?? (query.error ? [] : null);
  const [selected, select] = useAllViewSelection(storage.settings.allSelected, { parse: parseAllDockerSelected, format: allDockerSelectedText }, (s) =>
    isLiveSelection(s, (id) => names.has(id), outside),
  );
  const [nonce, setNonce] = useState(0);
  // 残す: 覚えた文は描くたびに読み直すので、文が変わったときだけ作り直す（チップの配列が毎回新しいと、ログの画面がチップを選び直してしまう）
  const selectedText = selected && allDockerSelectedText(selected);
  const logs = useMemo((): AllDockerLogs | null => {
    const s = selectedText ? parseAllDockerSelected(selectedText) : null;
    return s && { ...s, nonce };
  }, [selectedText, nonce]);
  const open = (s: AllDockerSelection) => {
    select(s);
    setNonce(Date.now());
  };
  // ［↻］の回数（開いているプロジェクトの欄が、コアが覚えた compose の設定を捨てたあとに取り直す）
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const layout = useListDetail({ width: storage.settings.allListWidth, hidden: storage.settings.allListHidden, min: 420, keep: 420, detailMin: 420, hasSelection: logs !== null });
  // AI の get_user_view に右のログを伝える（外のコンテナは ID でなく名前で。もうなければ ID の頭）
  const outsideName = logs?.kind === "outside" ? (query.data?.outside.find((c) => c.id === logs.container)?.name ?? logs.container.slice(0, 12)) : null;
  useShareAllDockerLogs(logs?.kind === "compose" ? { kind: "compose", projectId: logs.projectId, compose: logs.compose } : outsideName !== null ? { kind: "outside", name: outsideName } : null);

  /** Kickoff の外のコンテナの操作（始めたあとの様子が届けばそのまま出し、届かなければ取り直す） */
  const act = async (body: DockerOutsideActionBody) => {
    try {
      const next = await allDockerApi.action(body);
      if (next) setData(next);
      else void reload();
    } catch (e) {
      reportFailure("Docker の操作ができませんでした")(e);
      void reload();
    }
  };

  /** ［↻］: 覚えた compose の設定を捨てて様子を取り直し、そのあと開いているプロジェクトの欄も取り直す */
  const refresh = async () => {
    setRefreshing(true);
    await reload({ refresh: true });
    setRefreshNonce((n) => n + 1);
    setRefreshing(false);
  };

  return {
    projects,
    commonId: common?.id ?? null,
    names,
    sections,
    overview: query.data ?? null,
    error: query.error ? errorText(query.error) : null,
    reload,
    refresh,
    refreshing,
    refreshNonce,
    openEngine,
    act,
    logs,
    openComposeLogs: (projectId: number, compose: string, chips: string[] | null) => open({ kind: "compose", projectId, compose, chips }),
    openOutsideLogs: (container: string) => open({ kind: "outside", container }),
    closeLogs: () => select(null),
    layout,
  };
}

export type AllDockerPageState = ReturnType<typeof useAllDockerPage>;
