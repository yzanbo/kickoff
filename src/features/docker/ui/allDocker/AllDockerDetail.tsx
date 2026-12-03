import { ScrollText } from "lucide-react";
import type { DockerOutsideContainer } from "@shared/docker/types";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { AllViewNote } from "@/features/projects/ui";
import { allDockerApi } from "@/features/docker/ui/api/docker";
import { DockerLogs, DockerLogView } from "@/features/docker/ui/DockerLogs";
import { handOffChats, type DockerLogTarget } from "@/features/docker/ui/dockerLogView";
import { useDocker } from "@/features/docker/ui/useDocker";
import { outsideLogWhere } from "./allDockerModel";
import type { AllDockerLogs } from "./useAllDockerPage";

/** 右の中身: 開いたログ（プロジェクトの compose か Kickoff の外のコンテナ）。選んでいなければ案内。commonId は外のコンテナのログを渡す共通のプロジェクト（まだ読んでいなければ null） */
export function AllDockerDetail({ logs, outside, commonId, onClose }: { logs: AllDockerLogs | null; outside: readonly DockerOutsideContainer[] | null; commonId: number | null; onClose: () => void }) {
  if (logs?.kind === "compose") return <ComposeLogs key={`${logs.projectId}:${logs.compose}`} logs={logs} onClose={onClose} />;
  if (logs?.kind === "outside") {
    // 覚えたログを開き直したときは、様子を読むまで待つ（もうないものは開かない = isLiveSelection）
    if (!outside) return <AllViewNote>読み込み中…</AllViewNote>;
    const c = outside.find((x) => x.id === logs.container);
    if (c) return <OutsideLogs key={c.id} container={c} logs={logs} commonId={commonId} onClose={onClose} />;
    return <Gone onClose={onClose} text="このコンテナはもうないか、Kickoff のプロジェクトのものになりました。" />;
  }
  return (
    <EmptyState icon={ScrollText} title="ログを選んでください">
      <p>Kickoff の外のコンテナの行、プロジェクトの compose・サービスの［ログ］を押すと、ここに出します。</p>
    </EmptyState>
  );
}

/** プロジェクトの compose のログ（ツールパネルの Docker のログの画面と同じ。compose の一覧はこの欄でも取る = 左の欄を畳んでも流れ続ける） */
function ComposeLogs({ logs, onClose }: { logs: Extract<AllDockerLogs, { kind: "compose" }>; onClose: () => void }) {
  const { list } = useDocker(logs.projectId);
  if (!list) return <AllViewNote>読み込み中…</AllViewNote>;
  const compose = list.engine === "ok" ? list.composes.find((c) => c.key === logs.compose) : undefined;
  if (!compose) return <Gone onClose={onClose} text="この compose はもうないか、Docker が動いていません。" />;
  return <DockerLogs projectId={logs.projectId} compose={compose} request={{ compose: compose.key, chips: logs.chips, nonce: logs.nonce }} onClose={onClose} />;
}

/**
 * Kickoff の外のコンテナ 1 つのログ（行の頭のバッジはコンテナの名前）。選んだ行は共通のチャットに渡す（どのプロジェクトにも属さないので。
 * 渡し先は新しい共通のチャットか、いまある共通のチャット。入れるだけで送るのは自分で）
 */
function OutsideLogs({ container: c, logs, commonId, onClose }: { container: DockerOutsideContainer; logs: Extract<AllDockerLogs, { kind: "outside" }>; commonId: number | null; onClose: () => void }) {
  const target: DockerLogTarget = {
    url: allDockerApi.logsUrl(c.id),
    before: (container, until) => allDockerApi.logsBefore(container, until),
    services: [{ name: c.name, containers: [c], oneoffs: [] }],
    handOff: commonId === null ? null : { projectId: commonId, where: outsideLogWhere(c), chats: handOffChats(true) },
  };
  return <DockerLogView target={target} request={{ compose: c.id, chips: null, nonce: logs.nonce }} onClose={onClose} />;
}

/** ログを開いた相手がなくなった */
function Gone({ text, onClose }: { text: string; onClose: () => void }) {
  return (
    <EmptyState
      icon={ScrollText}
      title="ログを出せません"
      actions={
        <button type="button" className="btn" data-size="sm" onClick={onClose}>
          閉じる
        </button>
      }
    >
      <p>{text}</p>
    </EmptyState>
  );
}
