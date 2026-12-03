import { useEffect, useEffectEvent, useRef } from "react";
import type { DockerProjectCount } from "@shared/docker/types";
import { cx } from "@/foundation/ui/lib/cx";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { AllViewOwner } from "@/features/projects/ui";
import { DockerComposeBlock } from "@/features/docker/ui/DockerComposeBlock";
import { DockerEngineDown } from "@/features/docker/ui/DockerEngineDown";
import { useDocker } from "@/features/docker/ui/useDocker";
import { AllDockerOutsideRow } from "./AllDockerOutsideRow";
import { macCountText, portOwnerText, projectCountText, type RestProject } from "./allDockerModel";
import type { AllDockerPageState } from "./useAllDockerPage";

/** Mac 全体の中身: エンジンの様子（止まっていれば起こすボタン）・動いている数・Mac に出しているポート（持ち主つき） */
export function MacSectionBody({ t }: { t: AllDockerPageState }) {
  const o = t.overview;
  // 読めなかった理由は欄の並びの上に出すので、ここは空にする（文のない段落で隙間を空けない）
  if (!o) return t.error ? null : <p className="muted small all-view-note">読み込み中…</p>;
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
  if (!o) return <p className="muted small all-view-note">読み込み中…</p>;
  if (o.engine !== "ok") return <p className="muted small all-view-note">Docker が動いていないので読めません。</p>;
  if (o.outside.length === 0) return <p className="muted small all-view-note">どのプロジェクトにも入らないコンテナはありません。</p>;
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
      <ErrorText className="all-view-note" message={error ?? ""} />
      {!list ? (
        !error && <p className="muted small all-view-note">読み込み中…</p>
      ) : list.engine !== "ok" ? (
        <p className="muted small all-view-note">Docker が動いていません（上の「Mac 全体」から起動できます）。</p>
      ) : list.composes.length === 0 ? (
        <p className="muted small all-view-note">compose のファイルがありません（本体と各ワークツリーの直下と、2 段下までのフォルダを探しました）。</p>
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

/**
 * いちばん下の欄の中身: アーカイブしたプロジェクトと共通（どちらもプロジェクトの欄がない）を、プロジェクトごとの小見出し（印・名前・数）と
 * プロジェクトの欄と同じ compose のまとまりで（操作も同じ）。入るのはコンテナのあるものだけなので、欄を開いたら全部を聞く
 */
export function RestSectionBody({ t, projects, counts }: { t: AllDockerPageState; projects: readonly RestProject[]; counts: ReadonlyMap<number, DockerProjectCount> }) {
  return projects.map((p) => {
    const count = projectCountText(counts.get(p.id));
    return (
      <section key={p.id} className="all-docker-rest" aria-label={p.name}>
        <div className="all-docker-rest-head small">
          <AllViewOwner project={p} />
          {count && <span className="muted">{count}</span>}
        </div>
        <ProjectSectionBody projectId={p.id} refreshNonce={t.refreshNonce} onLogs={(compose, chips) => t.openComposeLogs(p.id, compose, chips)} />
      </section>
    );
  });
}
