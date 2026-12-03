import { Copy, FolderInput, Plus } from "lucide-react";
import { DB_ENVIRONMENT_LABELS, type DbConnection } from "@shared/database/types";
import { cx } from "@/foundation/ui/lib/cx";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { AllViewOwner, AllViewSection } from "@/features/projects/ui";
import { useDbConnectedIds, useDbConnections } from "@/features/database/ui/state/connectionsStore";
import { isSelectedConnection } from "@/features/database/ui/state/allDbSelection";
import { ConnectionMarks } from "@/features/database/ui/connection/ConnectionMarks";
import { ConnectionsSummary } from "@/features/database/ui/connection/ConnectionsSummary";
import { EngineMark } from "@/features/database/ui/connection/EngineMark";
import { CONNECTION_ADD_LABELS } from "@/features/database/ui/dbFormat";
import { ALL_DB_FOLD_PLACE, connectionRowTip, type AllDbSection } from "./allDbModel";
import type { AllDbPageState } from "./useAllDbPage";

/** 共通の接続の欄が空のときの案内 */
const COMMON_EMPTY_HINT = "共通の接続はまだありません。見出しの ＋ から作るか、プロジェクトの接続を写すと、どのプロジェクトにも属さない接続になります（チャットの AI で使えるのは共通のチャットの AI だけ）。";

/**
 * 欄 1 つ（見出し = 印と名前と開閉と、接続を足す・取り込む・写す（右サイドバーの DB の一覧の見出しと同じ。共通は取り込まない）。
 * 閉じた欄は接続の一覧を読まない）
 */
export function AllDbSectionFrame({ t, section }: { t: AllDbPageState; section: AllDbSection }) {
  const projectId = section.projectId;
  return (
    <AllViewSection
      place={ALL_DB_FOLD_PLACE}
      section={section}
      label={<AllViewOwner project={{ id: projectId, name: section.title }} />}
      actions={
        <>
          <IconButton icon={Plus} iconSize={13} label={section.common ? "共通の接続を足す" : CONNECTION_ADD_LABELS.add} onClick={() => t.startDialog({ kind: "add", projectId })} />
          {!section.common && <IconButton icon={FolderInput} iconSize={13} label={CONNECTION_ADD_LABELS.import} onClick={() => t.startDialog({ kind: "import", projectId })} />}
          <IconButton icon={Copy} iconSize={13} label={CONNECTION_ADD_LABELS.copy} onClick={() => t.startDialog({ kind: "copy", projectId })} />
        </>
      }
    >
      <SectionRows t={t} section={section} />
    </AllViewSection>
  );
}

/** 欄の中身: 持ち主の接続（右サイドバーの DB と同じ店。並びも同じ）と、下に数のまとめ（右サイドバーの DB の一覧の下の帯と同じ） */
function SectionRows({ t, section }: { t: AllDbPageState; section: AllDbSection }) {
  const list = useDbConnections(section.projectId);
  const connected = useDbConnectedIds(section.projectId).data;
  const rows = list.data;
  if (!rows) return list.error ? <ErrorText className="all-view-note" message={list.error} /> : <p className="muted small all-view-note">読み込み中…</p>;
  if (rows.length === 0) return <p className="muted small all-view-note">{section.common ? COMMON_EMPTY_HINT : "接続はありません。"}</p>;
  return (
    <div className="all-db-rows">
      <ErrorText className="all-view-note" message={list.error} />
      {rows.map((c) => (
        <ConnectionRow
          key={c.id}
          connection={c}
          connected={connected?.includes(c.id) ?? false}
          selected={isSelectedConnection(t.selected, section.projectId, c.id)}
          onOpen={() => void t.open({ projectId: section.projectId, connectionId: c.id })}
          onMenu={(e) => t.menu.open(e, { projectId: section.projectId, connection: c })}
        />
      ))}
      <ConnectionsSummary className="all-db-summary" projectId={section.projectId} connections={rows} />
    </div>
  );
}

/**
 * 接続の 1 行（DB の種類の印・名前・印（読み取り専用・つないでいる・手順ノート・確かめる日）・環境の色と名前）。
 * 押すと右の DB クライアントで開き、右クリックで接続のメニュー（右サイドバーの DB の木の接続の行と同じ）
 */
function ConnectionRow({ connection: c, connected, selected, onOpen, onMenu }: { connection: DbConnection; connected: boolean; selected: boolean; onOpen: () => void; onMenu: (e: React.MouseEvent) => void }) {
  return (
    <button type="button" className={cx("all-db-row", `db-env-${c.environment}`, selected && "selected")} aria-current={selected || undefined} data-tip={connectionRowTip(c)} onClick={onOpen} onContextMenu={onMenu}>
      <EngineMark engine={c.engine} read="name" />
      <span className="all-db-row-name">{c.name}</span>
      <ConnectionMarks connection={c} connected={connected} />
      <span className="all-db-env small">
        <span className="db-env-dot" aria-hidden />
        {DB_ENVIRONMENT_LABELS[c.environment]}
      </span>
    </button>
  );
}
