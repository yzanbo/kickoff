import { useEffect, useEffectEvent, useRef, type ReactNode } from "react";
import { type LucideIcon } from "lucide-react";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { cx } from "@/foundation/ui/lib/cx";
import { Collapse } from "@/foundation/ui/kit/Collapse";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { FOLD_ROW, FoldHead } from "@/foundation/ui/kit/FoldHead";
import { DockerComposeBlock } from "@/features/docker/ui/DockerComposeBlock";
import { DockerEngineDown } from "@/features/docker/ui/DockerEngineDown";
import { useDocker } from "@/features/docker/ui/useDocker";
import { AllDockerOutsideRow } from "./AllDockerOutsideRow";
import { ALL_DOCKER_FOLD_PLACE, macCountText, portOwnerText, type AllDockerSection } from "./allDockerModel";
import type { AllDockerPageState } from "./useAllDockerPage";

/** 欄 1 つの枠（見出し = 名前と開閉。中身は開いている間だけ描く = 閉じたプロジェクトの欄は compose を聞かない）。Kickoff の外の欄は点線の枠と別の地 */
export function AllDockerSectionFrame({ section, icon, label, actions, children }: { section: AllDockerSection; icon?: LucideIcon; label: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const fold = useFold(ALL_DOCKER_FOLD_PLACE, section.foldKey, { defaultOpen: section.defaultOpen });
  return (
    <section className={cx("all-docker-section", section.kind === "outside" && "is-outside")} aria-label={section.title}>
      <FoldHead look={FOLD_ROW} className="all-docker-section-head" open={fold.open} onToggle={fold.toggle} icon={icon} label={label} actions={actions} />
      <Collapse open={fold.open}>{children}</Collapse>
    </section>
  );
}

/** Mac 全体の中身: エンジンの様子（止まっていれば起こすボタン）・動いている数・Mac に出しているポート（持ち主つき） */
export function MacSectionBody({ t }: { t: AllDockerPageState }) {
  const o = t.overview;
  // 読めなかった理由は欄の並びの上に出すので、ここは空にする（文のない段落で隙間を空けない）
  if (!o) return t.error ? null : <p className="muted small all-docker-note">読み込み中…</p>;
  if (o.engine !== "ok") return <DockerEngineDown engine={o} onOpen={() => void t.openEngine()} onRetry={() => void t.reload({ watch: true })} />;
  return (
    <div className="all-docker-mac small">
      <p className="all-docker-mac-line">
        <span>{macCountText(o)}</span>
        {o.context && (
          <span className="muted" data-tip="docker context show">
            {o.context}
          </span>
        )}
      </p>
      {o.ports.length === 0 ? (
        <p className="muted all-docker-mac-line">Mac に出しているポートはありません。</p>
      ) : (
        <ul className="all-docker-ports" aria-label="Mac に出しているポート">
          {o.ports.map((p) => (
            <li key={`${p.container_id}:${p.port}:${p.protocol}`} className="all-docker-port">
              <span className="all-docker-port-number">:{p.port}</span>
              <span className="all-docker-port-name">{p.container_name}</span>
              <span className={cx("muted", p.project_id === null && "all-docker-port-outside")}>{portOwnerText(p, t.names)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Kickoff の外の中身: どのプロジェクトの作業場所の compose にも入らないコンテナの行（エンジンが使えないときは Mac 全体に任せて短く） */
export function OutsideSectionBody({ t }: { t: AllDockerPageState }) {
  const o = t.overview;
  if (!o) return <p className="muted small all-docker-note">読み込み中…</p>;
  if (o.engine !== "ok") return <p className="muted small all-docker-note">Docker が動いていないので読めません。</p>;
  if (o.outside.length === 0) return <p className="muted small all-docker-note">どのプロジェクトにも入らないコンテナはありません。</p>;
  const open = t.logs?.kind === "outside" ? t.logs.container : null;
  return (
    <div className="all-docker-outside-rows">
      {o.outside.map((c) => (
        <AllDockerOutsideRow key={c.id} container={c} logsOpen={open === c.id} act={t.act} onLogs={() => t.openOutsideLogs(c.id)} />
      ))}
    </div>
  );
}

/**
 * プロジェクトの欄の中身: 右サイドバーの Docker と同じ compose のまとまり（操作も同じ）。ログは右に出す。
 * 画面の［↻］（refreshNonce が変わる）で取り直す（コアが覚えた compose の設定を捨てたあとに届く）
 */
export function ProjectSectionBody({ projectId, refreshNonce, onLogs }: { projectId: number; refreshNonce: number; onLogs: (compose: string, chips: string[] | null) => void }) {
  const docker = useDocker(projectId);
  const { list, error } = docker;
  const opened = useRef(refreshNonce);
  const reloadNow = useEffectEvent(() => void docker.reload());
  useEffect(() => {
    if (refreshNonce !== opened.current) reloadNow();
  }, [refreshNonce]);
  return (
    <>
      <ErrorText className="all-docker-note" message={error ?? ""} />
      {!list ? (
        !error && <p className="muted small all-docker-note">読み込み中…</p>
      ) : list.engine !== "ok" ? (
        <p className="muted small all-docker-note">Docker が動いていません（上の「Mac 全体」から起動できます）。</p>
      ) : list.composes.length === 0 ? (
        <p className="muted small all-docker-note">compose のファイルがありません（本体と各ワークツリーの直下と、2 段下までのフォルダを探しました）。</p>
      ) : (
        <div className="docker-composes all-docker-composes">
          {list.composes.map((c) => (
            <DockerComposeBlock key={c.key} projectId={projectId} compose={c} act={docker.act} silent={list.silent} onLogs={(chips) => onLogs(c.key, chips)} />
          ))}
        </div>
      )}
    </>
  );
}
