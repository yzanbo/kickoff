import "./DockerTab.css";
import { useRef, useState, type CSSProperties } from "react";
import { Container, ShieldCheck } from "lucide-react";
import type { DockerList } from "@shared/docker/types";
import { useDragSize } from "@/foundation/ui/kit/drag/useDragSize";
import { cx } from "@/foundation/ui/lib/cx";
import { storage } from "./storage";
import { CopyButton } from "@/foundation/ui/kit/CopyButton";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { RefreshButton } from "@/foundation/ui/kit/IconButton";
import { DockerComposeBlock } from "./DockerComposeBlock";
import { DockerLogs } from "./DockerLogs";
import type { DockerLogsRequest } from "./useLogFilters";
import { othersTip } from "./dockerView";
import { useDocker } from "./useDocker";

/** AI の守りの説明（効くのは Kickoff が起動したチャットの AI だけ。わざと避ける書き方は見抜けない） */
const GUARD_NOTE = "チャットの AI が、別の作業場所・ほかのプロジェクトのコンテナとボリュームを止める・消す・作り直すとき、まとめて止める・消すときは、流す前に承認カードで聞きます（Auto mode でも）。効くのは Kickoff が起動したチャットの AI だけです。";
const GUARD_TIP =
  "ターミナルで直接起動した AI など Kickoff の外の AI・人のコマンドには効きません。eval・変数に入れた名前・スクリプトのファイルに書いてから流すもの・DB の中で消すもの（DROP DATABASE など）・Docker の口に直接頼むものも見抜けません。うっかりを防ぐ守りです。";

/**
 * プロジェクトの「Docker」の画面: 本体とワークツリーの compose ごとに見出しとサービスの行を並べ、起動・停止・シェルを出す。
 * ［ログ］で一覧の下にログの画面（DockerLogs。境目のつまみで高さを変える）。
 * エンジンが入っていない・動いていないときは理由と、開くボタン（context の名前から決めたもの）を出す
 */
export function DockerTab({ projectId }: { projectId: number }) {
  const docker = useDocker(projectId);
  const { list, error } = docker;
  const [refreshing, setRefreshing] = useState(false);
  const [logs, setLogs] = useState<DockerLogsRequest | null>(null);
  const openLogs = (compose: string, chips: string[] | null) => setLogs({ compose, chips, nonce: Date.now() });
  const tabRef = useRef<HTMLDivElement>(null);
  const logPane = useRef<HTMLDivElement>(null);
  const height = useDragSize({ setting: storage.settings.logHeight, axis: "y", edge: "start", unit: "%", min: 20, max: 85, write: "--docker-log-h", pane: logPane, target: () => tabRef.current });
  // ログを開いた compose（なくなった・エンジンが止まったら出さない）
  const logCompose = logs && list?.engine === "ok" ? list.composes.find((c) => c.key === logs.compose) : undefined;
  const refresh = () => {
    setRefreshing(true);
    void docker.reload({ refresh: true }).finally(() => setRefreshing(false));
  };

  return (
    <div
      ref={tabRef}
      className={cx("docker-tab", logCompose && "has-logs", height.resizing && "resizing")}
      style={{ "--docker-log-h": `${height.size}%` } as CSSProperties}
    >
      <div className="docker-tab-list">
      <div className="docker-tab-head">
        <h2 className="docker-tab-title">Docker</h2>
        {list?.context && <span className="docker-tab-context muted small" data-tip="docker context show">{list.context}</span>}
        <span className="docker-tab-spacer" />
        <RefreshButton label="取り直す（compose の設定も読み直す）" busy={refreshing} onClick={refresh} />
      </div>
      <ErrorText message={error ?? ""} />
      {!list ? (
        !error && <div className="muted small docker-tab-loading">読み込み中…</div>
      ) : list.engine !== "ok" ? (
        <EngineDown list={list} onOpen={() => void docker.openEngine()} onRetry={() => void docker.reload({ watch: true })} />
      ) : list.composes.length === 0 ? (
        <EmptyState icon={Container} title="compose のファイルがありません">
          <p>本体と各ワークツリーの直下（compose.yaml・docker-compose.yml・compose.*.yaml など）と、2 段下までのフォルダの compose のファイルを探しました。</p>
          <p className="muted small">ファイルを足したら ［↻］ で取り直してください。</p>
        </EmptyState>
      ) : (
        <div className="docker-composes">
          {list.composes.map((c) => (
            <DockerComposeBlock key={c.key} projectId={projectId} compose={c} act={docker.act} silent={list.silent} onLogs={(chips) => openLogs(c.key, chips)} />
          ))}
        </div>
      )}
      {list && list.engine === "ok" && list.others.length > 0 && (
        <div className="docker-others muted small" data-tip={othersTip(list.others)} data-tip-title="ほかのプロジェクトのコンテナ">
          ほかのプロジェクトで動いているコンテナ {list.others.length} 個
        </div>
      )}
      {list && list.engine === "ok" && (
        <p className="docker-guard-note muted small" data-tip={GUARD_TIP} data-tip-title="AI の守り">
          <ShieldCheck size={12} aria-hidden />
          <span>AI の守り: {GUARD_NOTE}</span>
        </p>
      )}
      </div>
      {logs && logCompose && (
        <>
          <div className="pane-resizer docker-log-resizer" aria-label="ログの画面の高さを変える" {...height.handle} />
          <div ref={logPane} className="docker-log-pane">
            <DockerLogs key={logCompose.key} projectId={projectId} compose={logCompose} request={logs} onClose={() => setLogs(null)} />
          </div>
        </>
      )}
    </div>
  );
}

/** エンジンが入っていない・動いていないときの案内 */
function EngineDown({ list, onOpen, onRetry }: { list: DockerList; onOpen: () => void; onRetry: () => void }) {
  const retry = (
    <button type="button" className="btn" data-size="sm" onClick={onRetry}>
      もう一度確かめる
    </button>
  );
  if (list.engine === "missing")
    return (
      <EmptyState icon={Container} title="Docker が入っていません" actions={retry}>
        <p>docker コマンドが見つかりませんでした。OrbStack・Docker Desktop・Colima のどれかを入れると、ここに compose のサービスが並びます。</p>
        <p className="muted small">Homebrew なら brew install --cask orbstack など。</p>
      </EmptyState>
    );
  const starter = list.starter;
  return (
    <EmptyState
      icon={Container}
      title="Docker が動いていません"
      actions={
        <>
          {starter?.kind === "open" && (
            <button type="button" className="btn btn-primary" data-size="sm" onClick={onOpen}>
              {starter.label}
            </button>
          )}
          {retry}
        </>
      }
    >
      <p>docker version に答えがありませんでした{list.context ? `（context: ${list.context}）` : ""}。エンジンを起動すると、自動で一覧に戻ります。</p>
      {starter?.kind === "copy" && (
        <p className="docker-starter-command">
          <code>{starter.command}</code>
          <CopyButton label="コマンドをコピー" text={starter.command} />
          <span className="muted small">をターミナルで流してください。</span>
        </p>
      )}
      {!starter && <p className="muted small">いま選ばれている context のエンジンを起動してください。</p>}
    </EmptyState>
  );
}
