import { useEffect, useEffectEvent, useRef } from "react";
import type { ServerEvent, ServerEventType } from "@/foundation/ui/api/events";
import { useQuery, type QueryKey } from "@/foundation/ui/query";
import { reportFailure } from "@/foundation/ui/kit/ask";

/** 「見ています」を送る間隔（コアは 45 秒届かなければ docker events を止める） */
const WATCH_INTERVAL_MS = 20_000;
/** エンジンを開いたあとに調べ直す間隔と長さ */
const ENGINE_POLL_MS = 2_000;
const ENGINE_POLL_LIMIT_MS = 30_000;

/** 次の取り直しの頼み方（重なったら強いほう: ［↻］ > 見ています > ふつう） */
type LoadMode = "list" | "watch" | "refresh";
const MODE_RANK: Record<LoadMode, number> = { list: 0, watch: 1, refresh: 2 };

/** 取り直しの API（プロジェクトの一覧か全 Docker の様子） */
export interface WatchedDockerLoad<T> {
  list(refresh: boolean): Promise<T>;
  watch(): Promise<T>;
  openEngine(): Promise<void>;
}

/**
 * Docker の画面の取り直しと「見ています」（プロジェクトの Docker の画面 useDocker と全 Docker が同じ決まりで使う）:
 * 開いている間は 20 秒ごとに「見ています」を送り（ウィンドウが隠れている間は送らず、戻ったらすぐ送る）、SSE の docker_changed で取り直す
 * （重なった取り直しは 1 回にまとめ、終わってからもう 1 回）。エンジンを開いたら 2 秒ごとに 30 秒まで調べ直す。
 * deps が変わったときも取り直す（全 Docker の［↻］の回数）
 */
export function useWatchedDocker<T extends { engine: string }>(key: QueryKey, load: WatchedDockerLoad<T>, refetchWhen: (event: ServerEvent<"docker_changed">) => boolean, deps?: readonly unknown[]) {
  // 次の取り直しで送る頼み（開いた瞬間は「見ています」。取りに行くときに読んでふつうに戻す）
  const mode = useRef<LoadMode>("watch");
  const refetchOn: { [E in ServerEventType]?: (event: ServerEvent<E>) => boolean } = { docker_changed: refetchWhen };
  const query = useQuery<T>(
    key,
    () => {
      const next = mode.current;
      mode.current = "list";
      return next === "watch" ? load.watch() : load.list(next === "refresh");
    },
    { dedupe: "trailing", keepPrevious: true, refetchOn, refetchOnOpen: false, deps },
  );
  const { setData } = query;

  /** 取り直す（refresh = 覚えた compose の設定も読み直す ［↻］・watch = 「見ています」として送る） */
  const reload = (opts: { refresh?: boolean; watch?: boolean } = {}) => {
    const want: LoadMode = opts.refresh ? "refresh" : opts.watch ? "watch" : "list";
    if (MODE_RANK[want] > MODE_RANK[mode.current]) mode.current = want;
    return query.reload();
  };

  // 20 秒ごとに「見ています」を送る。隠れている間は送らず、隠れていたウィンドウに戻ったらすぐ送る
  const watchNow = useEffectEvent(() => {
    if (!document.hidden) void reload({ watch: true });
  });
  useEffect(() => {
    const timer = setInterval(watchNow, WATCH_INTERVAL_MS);
    document.addEventListener("visibilitychange", watchNow);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", watchNow);
    };
  }, []);

  // 調べ直しの何回目か（画面を閉じた・もう一度押したら古い調べ直しを止める。閉じたあとに一覧を取り続けない）
  const pollRun = useRef(0);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(
    () => () => {
      pollRun.current++;
      clearTimeout(pollTimer.current);
    },
    [],
  );

  /** エンジンを開き（OrbStack・Docker Desktop）、2 秒ごとに 30 秒まで調べ直す */
  const openEngine = async () => {
    const run = ++pollRun.current;
    clearTimeout(pollTimer.current);
    await load.openEngine().catch(reportFailure("開けませんでした"));
    const until = Date.now() + ENGINE_POLL_LIMIT_MS;
    const later = () => {
      if (pollRun.current === run) pollTimer.current = setTimeout(() => void poll(), ENGINE_POLL_MS);
    };
    const poll = async () => {
      const next = await load.list(false).catch(() => null);
      if (pollRun.current !== run) return;
      if (next) setData(next);
      if (next?.engine === "ok") return void reload({ watch: true });
      if (Date.now() < until) later();
    };
    later();
  };

  return { query, reload, openEngine };
}
