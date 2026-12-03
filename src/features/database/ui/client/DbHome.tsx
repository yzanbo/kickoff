import "./DbHome.css";
import { Lock, Plus, Sparkles, StickyNote } from "lucide-react";
import { isAiVisible } from "@shared/database/aiVisibility";
import { DB_AI_ACCESS_LABELS, DB_ENVIRONMENT_LABELS, type DbConnection, type DbImportCandidate } from "@shared/database/types";
import { dbApi } from "@/features/database/ui/api";
import { useQuery } from "@/foundation/ui/query";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { cx } from "@/foundation/ui/lib/cx";
import { relativeTime } from "@/foundation/ui/lib/time";
import { applyConnection, useDbConnectedIds } from "@/features/database/ui/state/connectionsStore";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { StatusDot } from "@/foundation/ui/kit/StatusDot";
import { COMMON_CONNECTIONS_TITLE, connectionScope } from "@/features/database/ui/dbFormat";
import { EngineMark } from "@/features/database/ui/connection/EngineMark";
import { useIsCommonProject } from "@/features/projects/ui";

/**
 * 接続のホーム（タブを開いていないとき）: このプロジェクトの接続を環境の色のカードで並べ（押すと左の木でその接続を開く・右クリックは接続のメニュー）、
 * 下にプロジェクトの中で見つけた、まだ登録していない DB の候補（「＋ 足す」で名前と環境は案のまま取り込む。共通の接続は探さない）
 */
export function DbHome({
  projectId,
  connections,
  onOpen,
  onMenu,
  onAdd,
}: {
  projectId: number;
  connections: DbConnection[];
  onOpen: (connection: DbConnection) => void;
  onMenu: (e: React.MouseEvent, connection: DbConnection) => void;
  onAdd: () => void;
}) {
  const connected = useDbConnectedIds(projectId).data;
  const common = useIsCommonProject(projectId);
  // 登録が変わったら探し直す（足した候補を消す）
  const found = useQuery(common ? null : ["DbHome.found", projectId, connections.length], () => dbApi("GET /api/projects/:projectId/db-connections/import", { params: { projectId } }), { keepPrevious: true });
  const candidates = (found.data ?? []).filter((c) => c.existing_id === null);
  return (
    <div className="db-home">
      <div className="db-home-head">
        <h2 className="db-home-title">{common ? COMMON_CONNECTIONS_TITLE : "このプロジェクトの DB"}</h2>
        <span className="small muted">{connections.length} つの接続</span>
        <button type="button" className="btn" data-size="sm" onClick={onAdd}>
          <Plus size={13} aria-hidden /> 接続を足す
        </button>
      </div>
      <div className="db-home-body">
        <div className="db-home-cards">
          {connections.map((c) => (
            <button key={c.id} type="button" className={cx("db-home-card", `db-env-${c.environment}`)} onClick={() => onOpen(c)} onContextMenu={(e) => onMenu(e, c)} title={`${c.name}（左の木で開く。右クリックで接続のメニュー）`}>
              <span className="db-home-card-top">
                <EngineMark engine={c.engine} />
                <span className="db-home-card-name">{c.name}</span>
                {connected?.includes(c.id) && (
                  <span data-tip="つないでいます" aria-label="つないでいます">
                    <StatusDot tone="ok" />
                  </span>
                )}
                {c.note_path && <StickyNote size={12} className="db-home-card-note" aria-label="手順ノートあり" />}
              </span>
              <span className="db-home-card-place small muted">{connectionScope(c)}</span>
              <span className="db-home-card-foot small">
                <span className="db-home-env">
                  <span className="db-env-dot" aria-hidden />
                  {DB_ENVIRONMENT_LABELS[c.environment]}
                </span>
                {c.read_only && (
                  <span className="db-home-tag">
                    <Lock size={11} aria-hidden /> 読み取り専用
                  </span>
                )}
                {isAiVisible(c) && (
                  <span className="db-home-tag">
                    <Sparkles size={11} aria-hidden /> AI に{DB_AI_ACCESS_LABELS[c.ai_access]}
                  </span>
                )}
                {c.last_connected_at && <span className="db-home-when muted">{relativeTime(c.last_connected_at)}</span>}
              </span>
            </button>
          ))}
          <button type="button" className="db-home-card db-home-card-add" onClick={onAdd}>
            <Plus size={16} aria-hidden /> 接続を足す
          </button>
        </div>
        {candidates.length > 0 && (
          <section className="db-home-found">
            <h3 className="db-home-found-title small">プロジェクトの中に、まだ登録していない DB が見つかりました</h3>
            <ul className="db-home-found-list">
              {candidates.map((c) => (
                <Candidate key={c.key} projectId={projectId} candidate={c} />
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

/** 未登録の DB の候補の 1 行（「＋ 足す」で、名前と環境は案のまま取り込む） */
function Candidate({ projectId, candidate: c }: { projectId: number; candidate: DbImportCandidate }) {
  const action = useAction<"add">();
  // 足せたら一覧から消えるので、押せないまま待つ
  const add = () => action.run("add", async () => (await dbApi("POST /api/projects/:projectId/db-connections/import", { params: { projectId }, body: { items: [{ key: c.key, name: c.name, environment: c.environment }] } })).forEach(applyConnection), { keepBusy: true });
  return (
    <li className={cx("db-home-found-item", `db-env-${c.environment}`)}>
      <EngineMark engine={c.engine} />
      <span className="db-home-found-text">
        <span>{c.origin}</span>
        <span className="small muted">
          （{connectionScope(c)} · {DB_ENVIRONMENT_LABELS[c.environment]}）
        </span>
        <ErrorText message={action.error} />
      </span>
      <button type="button" className="btn" data-size="sm" disabled={action.busy !== null} onClick={() => void add()} title={`「${c.name}」として${DB_ENVIRONMENT_LABELS[c.environment]}の接続に足す`}>
        <Plus size={13} aria-hidden /> 足す
      </button>
    </li>
  );
}
