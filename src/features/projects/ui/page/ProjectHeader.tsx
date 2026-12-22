import "./ProjectHeader.css";
import { ArchiveRestore, Settings } from "lucide-react";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { ToneChip } from "@/foundation/ui/kit/ToneChip";
import { confirmRestoreProject } from "@/features/projects/ui/projectOrder";
import type { ProjectViewId } from "@/foundation/ui/navigation/router";
import { HoistableHeader } from "@/foundation/ui/shell/WindowHeaderContent";
import { isCommonProject } from "@shared/projects/kinds";
import { ProjectSwitcher } from "./ProjectSwitcher";
import { ProjectViewSwitch } from "./ProjectViewSwitch";
import { projectHeaderItems, type ProjectHeaderSlot } from "@/features/projects/ui/projectHeaderItems";
import type { Project } from "@shared/projects/types";
import type { ProjectData } from "./useProjectData";

/** その置き場所に、ほかの機能が登録したもの（囲いの要素は置かない。何も描かない項目で行の間が二重に空かないように） */
function HeaderItems({ slot, project }: { slot: ProjectHeaderSlot; project: Project }) {
  return projectHeaderItems.items().map(({ id, slot: at, Component }) => (at === slot ? <Component key={id} project={project} /> : null));
}

/**
 * プロジェクト画面の見出し: 名前（プロジェクトの切り替え）・設定の歯車・ボード / チャットの切り替え（ProjectViewSwitch）・しまったものを戻す・
 * ほかの機能のボタンと、範囲ごとの状態の数の組（拡張点 projectHeaderItems）。
 * 名前の行はいつも出す（ボード / チャットの切り替えがこの行にあるため、隠す・上端に寄せたときだけ出す出し方は持たない）。
 */
export function ProjectHeader({
  data,
  tab,
  onEdit,
}: {
  data: ProjectData;
  tab: ProjectViewId;
  onEdit: () => void;
}) {
  const { project } = data;
  return (
    <HoistableHeader className="page-header project-header">
      <div className="project-title-row">
        <h1>
          <ProjectSwitcher project={project} tab={tab} />
        </h1>
        {/* プロジェクトの設定（名前・既定の設定などの編集）。左下のアプリの設定と同じ歯車 */}
        <IconButton
          icon={Settings}
          label={isCommonProject(project) ? "共通の設定" : "プロジェクトの設定"}
          title={isCommonProject(project) ? "共通の設定（AI・参照資料・定型文などを編集）" : "プロジェクトの設定（名前・既定の設定などを編集）"}
          className="project-edit-button"
          onClick={onEdit}
        />
        <ProjectViewSwitch projectId={project.id} tab={tab} />
        <HeaderItems slot="afterViews" project={project} />
        {/* しまった（アーカイブした）プロジェクト: サイドバーに出ないので、ここから戻せるようにする */}
        {project.archived_at && (
          <button
            className="btn"
            data-size="sm"
            title="アーカイブから戻す（サイドバー・全プロジェクトの画面に出す）"
            onClick={() => void confirmRestoreProject(project)}
          >
            <ArchiveRestore size={13} /> 戻す
          </button>
        )}
        {/* 数の欄の外に置く（数の欄の幅で組の見せ方を切り替えるので、その幅に入れない） */}
        {project.archived_at && <ToneChip label="アーカイブ済み" />}
        <div className="project-stats">
          {/* 範囲ごとの状態の数の組（chatList が登録する） */}
          <HeaderItems slot="stats" project={project} />
        </div>
      </div>
    </HoistableHeader>
  );
}
