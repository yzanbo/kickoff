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
import { projectHeaderStats } from "@/features/projects/ui/projectHeaderStats";
import type { ProjectData } from "./useProjectData";

/**
 * プロジェクト画面の見出し: 名前（プロジェクトの切り替え）・設定の歯車・ボード / チャットの切り替え（ProjectViewSwitch）・しまったものを戻す・
 * 状態ごとのチャット数など（拡張点 projectHeaderStats）。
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
          title={isCommonProject(project) ? "共通の設定（AI・概要・参照資料・定型文などを編集）" : "プロジェクトの設定（名前・既定の設定などを編集）"}
          className="project-edit-button"
          onClick={onEdit}
        />
        <ProjectViewSwitch projectId={project.id} tab={tab} />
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
        <div className="project-stats">
          {project.archived_at && <ToneChip label="アーカイブ済み" />}
          {/* 状態ごとのチャット数・すべてのプロジェクトの状態ごとのチャット（chatList が登録する） */}
          {projectHeaderStats.items().map(({ id, Component }) => (
            <Component key={id} project={project} />
          ))}
        </div>
      </div>
    </HoistableHeader>
  );
}
