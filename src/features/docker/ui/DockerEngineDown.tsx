import "./DockerEngineDown.css";
import { Container } from "lucide-react";
import type { DockerList } from "@shared/docker/types";
import { CopyButton } from "@/foundation/ui/kit/CopyButton";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";

/** エンジンが入っていない・動いていないときの案内（Docker の画面と全 Docker の Mac 全体。起こすボタンは context の名前から決めたもの） */
export function DockerEngineDown({ engine: state, onOpen, onRetry }: { engine: Pick<DockerList, "engine" | "context" | "starter">; onOpen: () => void; onRetry: () => void }) {
  const retry = (
    <button type="button" className="btn" data-size="sm" onClick={onRetry}>
      もう一度確かめる
    </button>
  );
  if (state.engine === "missing")
    return (
      <EmptyState icon={Container} title="Docker が入っていません" actions={retry}>
        <p>docker コマンドが見つかりませんでした。OrbStack・Docker Desktop・Colima のどれかを入れると、ここに compose のサービスが並びます。</p>
        <p className="muted small">Homebrew なら brew install --cask orbstack など。</p>
      </EmptyState>
    );
  const starter = state.starter;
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
      <p>docker version に答えがありませんでした{state.context ? `（context: ${state.context}）` : ""}。エンジンを起動すると、自動で一覧に戻ります。</p>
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
