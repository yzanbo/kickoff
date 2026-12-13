import type { Project } from "@shared/projects/types";
import { isCommonProject } from "@shared/projects/kinds";
import { projectSettingsSections, SettingsShown, useSettingsFocus } from "@/features/settings/ui";
import { TabbedDialog } from "@/foundation/ui/kit/TabbedDialog";
import { EditedProjectContext } from "./editedProject";

/**
 * プロジェクト名の横の「編集」・サイドバーの右クリック・⌘K の「設定」の行から開く、プロジェクトの設定（画面は移らない。initial で最初に開く節）。
 * 節は持ち主の機能が設定の節（scope: "project"）に登録したもの: 基本情報・参照資料・AI・信頼・GitHub・定型文・圧縮前・圧縮後指示・タスクの頼み方・削除。
 * 共通は「共通の設定」で、共通に出す節（common）だけ（GitHub・削除は出さない。基本情報は概要だけ）。
 * focus は初めに開く節の中で見せる項目（SettingsMark の id。ほかの節へ移ったら渡さない）
 */
export function ProjectEditDialog({ project, initial, focus, onClose }: { project: Project; initial?: string; focus?: string; onClose: () => void }) {
  const common = isCommonProject(project);
  const sections = projectSettingsSections(common);
  const focusOf = useSettingsFocus(focus, initial);
  return (
    <EditedProjectContext.Provider value={project}>
      <TabbedDialog
        title={common ? "共通の設定" : "プロジェクトを編集"}
        label="設定の項目"
        sections={sections.map((s) => ({ key: s.id, label: s.label, icon: s.icon, danger: s.danger }))}
        initial={initial}
        onClose={onClose}
      >
        {(id) => {
          const Section = sections.find((s) => s.id === id)?.Component;
          const shown = focusOf(id);
          return (
            <>
              <SettingsShown scope="project" section={id} item={shown.item} projectId={project.id} />
              {Section && <Section projectId={project.id} focus={shown.focus} />}
            </>
          );
        }}
      </TabbedDialog>
    </EditedProjectContext.Provider>
  );
}
