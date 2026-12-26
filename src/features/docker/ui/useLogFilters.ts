// ログの画面の絞り込み: サービスのチップ（開いたチップを選び直す）・エラーと警告だけ・行の名前と色。絞ったあとの行を返す
import { useCallback, useMemo, useState } from "react";
import type { DockerLogSource } from "@shared/docker/types";
import { chipOf, containerInfos, logChips, logLevelOf, prettyJson, type LogLevel, type LogRow, type LogService } from "./dockerLogView";

/** サービスの色の数（CSS の .docker-log-c0〜） */
export const HUES = 8;

/** 開いているログの画面（どの compose の、どのチップで開いたか。nonce が変わったらチップを選び直す） */
export interface DockerLogsRequest {
  compose: string;
  /** 選ぶチップ（null = すべて） */
  chips: string[] | null;
  nonce: number;
}

/** 行ごとのエラー・警告と JSON か（行は作り直さないので、行ごとに 1 回だけ見分ける） */
const rowFacts = new WeakMap<LogRow, { level: LogLevel | null; json: boolean }>();
export function factsOf(row: LogRow) {
  let facts = rowFacts.get(row);
  if (!facts) {
    facts = row.kind === "line" ? { level: logLevelOf(row.text), json: prettyJson(row.text) !== null } : { level: null, json: false };
    rowFacts.set(row, facts);
  }
  return facts;
}

export function useLogFilters(services: readonly LogService[], logs: { sources: DockerLogSource[]; rows: LogRow[] }, request: DockerLogsRequest) {
  const [problemsOnly, setProblemsOnly] = useState(false);
  const chips = useMemo(() => logChips({ services }, logs.sources), [services, logs.sources]);
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(request.chips && new Set(request.chips));
  // 開き直された（チップの配列は描くたびに新しいことがあるので、中身で比べる）
  const requestKey = JSON.stringify([request.nonce, request.chips]);
  const [pickedFor, setPickedFor] = useState(requestKey);
  if (pickedFor !== requestKey) {
    setPickedFor(requestKey);
    setPicked(request.chips && new Set(request.chips));
  }
  const isPicked = useCallback((chip: string) => picked === null || picked.has(chip), [picked]);
  const infos = useMemo(() => containerInfos({ services }, logs.sources), [services, logs.sources]);
  const chipOfContainer = useMemo(() => new Map(logs.sources.map((s) => [s.container, chipOf(s)])), [logs.sources]);
  const labelOf = useCallback((row: LogRow) => infos.get(row.container)?.label ?? row.container.slice(0, 12), [infos]);
  const hueOf = useCallback((row: LogRow) => Math.max(0, chips.indexOf(chipOfContainer.get(row.container) ?? "")) % HUES, [chips, chipOfContainer]);
  // チップ・エラーの絞り込みのあとの行
  const rows = useMemo(
    () => logs.rows.filter((r) => isPicked(chipOfContainer.get(r.container) ?? "") && (!problemsOnly || r.kind !== "line" || factsOf(r).level !== null)),
    [logs.rows, isPicked, chipOfContainer, problemsOnly],
  );
  // 選んだチップのコンテナ（さかのぼって読む対象）
  const containers = useMemo(() => logs.sources.filter((s) => isPicked(chipOf(s))).map((s) => s.container), [logs.sources, isPicked]);
  /** チップを 1 つ選ぶ・外す */
  const toggleChip = (chip: string) => setPicked(new Set(chips.filter((c) => (c === chip ? !isPicked(c) : isPicked(c)))));
  const title = picked === null || picked.size === chips.length ? "すべて" : [...picked].join("・") || "（チップなし）";
  return { chips, isPicked, toggleChip, title, infos, labelOf, hueOf, rows, containers, problemsOnly, setProblemsOnly };
}
