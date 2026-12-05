import "./DbList.css";
import type { ReactNode } from "react";
import { Copy, FolderInput, PanelLeftClose, Plus, Search } from "lucide-react";
import type { DbConnection } from "@shared/database/types";
import { useCommandKeys } from "@/foundation/ui/commands";
import { cx } from "@/foundation/ui/lib/cx";
import type { useDragSize } from "@/foundation/ui/kit/drag/useDragSize";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { DbTree } from "@/features/database/ui/tree/DbTree";
import { ConnectionsSummary } from "@/features/database/ui/connection/ConnectionsSummary";
import { CONNECTION_ADD_LABELS } from "@/features/database/ui/dbFormat";
import { useIsCommonProject } from "@/features/projects/ui";
import { databaseKeys } from "@/features/database/ui/keys";

type DbListWidth = ReturnType<typeof useDragSize<HTMLElement>>;

/**
 * 左の一覧: 見出し（接続を足す・取り込む・写す・テーブルと列を探す・隠す）→ 接続の木 → 下の帯（つないでいる数・AI に見せる接続の数）。
 * 狭い所（narrow）では重ねて出し、幅のつまみは出さない。共通の接続は取り込まない（本体が AI の作業フォルダで、探すものがない）
 */
export function DbList({
  projectId,
  connections,
  loaded,
  error,
  narrow,
  width,
  onAdd,
  onImport,
  onCopy,
  onFind,
  onHide,
  onConnectionMenu,
}: {
  projectId: number;
  connections: DbConnection[];
  loaded: boolean;
  error: string | undefined;
  narrow: boolean;
  width: DbListWidth;
  onAdd: () => void;
  onImport: () => void;
  onCopy: () => void;
  onFind: () => void;
  onHide: () => void;
  onConnectionMenu: (e: React.MouseEvent, connection: DbConnection) => void;
}) {
  const common = useIsCommonProject(projectId);
  return (
    <DbListFrame
      narrow={narrow}
      width={width}
      title="接続"
      findable={connections.length > 0}
      onFind={onFind}
      onHide={onHide}
      tools={
        <>
          <IconButton icon={Plus} label={CONNECTION_ADD_LABELS.add} onClick={onAdd} />
          {!common && <IconButton icon={FolderInput} label={CONNECTION_ADD_LABELS.import} onClick={onImport} />}
          <IconButton icon={Copy} label={CONNECTION_ADD_LABELS.copy} onClick={onCopy} />
        </>
      }
    >
      <ErrorText message={error} />
      {loaded && connections.length === 0 ? (
        <div className="db-list-empty small muted">
          <p>まだ接続がありません。</p>
          <button type="button" className="btn" data-size="sm" onClick={onAdd}>
            接続を追加
          </button>
          {!common && (
            <button type="button" className="btn" data-size="sm" onClick={onImport}>
              プロジェクトから取り込む
            </button>
          )}
        </div>
      ) : (
        <DbTree connections={connections} onConnectionMenu={onConnectionMenu} />
      )}
      {connections.length > 0 && <ConnectionsSummary className="db-list-foot" projectId={projectId} connections={connections} />}
    </DbListFrame>
  );
}

/**
 * 全 DB の右の左の一覧: 全 DB の左で選んだ接続の中身（ピン留め・DB・テーブル）だけ。見出しは接続の名前と、テーブル・列を探す・隠す。
 * 接続の行・足す・写す・取り込む・接続の右クリック・数のまとめは、全 DB の左の欄にある（同じ接続を 2 か所に並べない）
 */
export function DbInsideList({ connection, loaded, error, narrow, width, onFind, onHide }: { connection: DbConnection | undefined; loaded: boolean; error: string | undefined; narrow: boolean; width: DbListWidth; onFind: () => void; onHide: () => void }) {
  return (
    <DbListFrame narrow={narrow} width={width} title={connection?.name ?? "接続"} findable={connection !== undefined} onFind={onFind} onHide={onHide}>
      <ErrorText message={error} />
      {connection ? (
        <DbTree inside={connection} />
      ) : (
        loaded && (
          <div className="db-list-empty small muted">
            <p>この接続はもうありません。全 DB の左の欄から選び直してください。</p>
          </div>
        )
      )}
    </DbListFrame>
  );
}

/** 左の一覧の枠: 見出し（名前・テーブルと列を探す・添えるボタン・隠す）→ 中身。狭い所では重ねて出し、幅のつまみは出さない */
function DbListFrame({
  narrow,
  width: { paneRef: widthPaneRef, ...width },
  title,
  findable,
  tools,
  onFind,
  onHide,
  children,
}: {
  narrow: boolean;
  width: DbListWidth;
  title: string;
  findable: boolean;
  tools?: ReactNode;
  onFind: () => void;
  onHide: () => void;
  children: ReactNode;
}) {
  // 「テーブル・列を探す」の名前に添えるキー（なければ添えない）
  const findKey = useCommandKeys(databaseKeys.find);
  return (
    <aside ref={widthPaneRef} className={cx("db-list", narrow && "overlay")} style={narrow ? undefined : { width: width.size }}>
      <div className="db-list-head bar">
        <span className="db-list-title">{title}</span>
        <IconButton icon={Search} label={findKey ? `テーブル・列を探す（${findKey}）` : "テーブル・列を探す"} onClick={onFind} disabled={!findable} />
        {tools}
        <IconButton icon={PanelLeftClose} label="一覧を隠す" onClick={onHide} />
      </div>
      {children}
      {!narrow && <div className="pane-resizer db-list-resizer" {...width.handle} />}
    </aside>
  );
}
