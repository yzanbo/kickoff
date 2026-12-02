import { Plus } from "lucide-react";
import { DB_ENVIRONMENT_LABELS, type DbConnection } from "@shared/database/types";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { cx } from "@/foundation/ui/lib/cx";
import { Collapse } from "@/foundation/ui/kit/Collapse";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { FOLD_ROW, FoldHead } from "@/foundation/ui/kit/FoldHead";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { StatusDot } from "@/foundation/ui/kit/StatusDot";
import { ProjectMark } from "@/features/projects/ui";
import { useDbConnectedIds, useDbConnections } from "@/features/database/ui/state/connectionsStore";
import { isSelectedConnection } from "@/features/database/ui/state/allDbSelection";
import { EngineMark } from "@/features/database/ui/connection/EngineMark";
import { ALL_DB_FOLD_PLACE, connectionRowTip, type AllDbSection } from "./allDbModel";
import type { AllDbPageState } from "./useAllDbPage";

/** 共通の接続の欄が空のときの案内 */
const COMMON_EMPTY_HINT = "共通の接続はまだありません。見出しの ＋ から作ると、どのプロジェクトにも属さない接続になります（チャットの AI で使えるのは共通のチャットの AI だけ）。";

/** 欄 1 つ（見出し = 印と名前と開閉。共通の接続は ＋ で作る。中身は開いている間だけ描く = 閉じた欄は接続の一覧を読まない） */
export function AllDbSectionFrame({ t, section }: { t: AllDbPageState; section: AllDbSection }) {
  const fold = useFold(ALL_DB_FOLD_PLACE, section.foldKey, { defaultOpen: section.defaultOpen });
  return (
    <section className="all-db-section" aria-label={section.title}>
      <FoldHead
        look={FOLD_ROW}
        className="all-db-section-head"
        open={fold.open}
        onToggle={fold.toggle}
        label={
          <span className="all-db-project">
            <ProjectMark project={{ id: section.projectId, name: section.title }} /> <span className="all-db-project-name">{section.title}</span>
          </span>
        }
        actions={section.common && <IconButton icon={Plus} iconSize={13} label="共通の接続を足す" onClick={() => t.startAdd(section.projectId)} />}
      />
      <Collapse open={fold.open}>
        <SectionRows t={t} section={section} />
      </Collapse>
    </section>
  );
}

/** 欄の中身: 持ち主の接続（右サイドバーの DB と同じ店。並びも同じ） */
function SectionRows({ t, section }: { t: AllDbPageState; section: AllDbSection }) {
  const list = useDbConnections(section.projectId);
  const connected = useDbConnectedIds(section.projectId).data;
  const rows = list.data;
  if (!rows) return list.error ? <ErrorText className="all-db-note" message={list.error} /> : <p className="muted small all-db-note">読み込み中…</p>;
  if (rows.length === 0) return <p className="muted small all-db-note">{section.common ? COMMON_EMPTY_HINT : "接続はありません。"}</p>;
  return (
    <div className="all-db-rows">
      <ErrorText className="all-db-note" message={list.error} />
      {rows.map((c) => (
        <ConnectionRow key={c.id} connection={c} connected={connected?.includes(c.id) ?? false} selected={isSelectedConnection(t.selected, section.projectId, c.id)} onOpen={() => void t.open({ projectId: section.projectId, connectionId: c.id })} />
      ))}
    </div>
  );
}

/** 接続の 1 行（DB の種類の印・名前・つないでいる点・環境の色と名前。押すと右の DB クライアントで開く） */
function ConnectionRow({ connection: c, connected, selected, onOpen }: { connection: DbConnection; connected: boolean; selected: boolean; onOpen: () => void }) {
  return (
    <button type="button" className={cx("all-db-row", `db-env-${c.environment}`, selected && "selected")} aria-current={selected || undefined} data-tip={connectionRowTip(c)} onClick={onOpen}>
      <EngineMark engine={c.engine} read="name" />
      <span className="all-db-row-name">{c.name}</span>
      {connected && (
        <span className="all-db-row-connected" aria-label="つないでいます">
          <StatusDot tone="ok" />
        </span>
      )}
      <span className="all-db-env small">
        <span className="db-env-dot" aria-hidden />
        {DB_ENVIRONMENT_LABELS[c.environment]}
      </span>
    </button>
  );
}
