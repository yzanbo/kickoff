import "./DeleteProject.css";
import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import { projectsApi } from "@/features/projects/ui/api/projects";
import { prepareLeave } from "@/foundation/ui/document/prepareLeave";
import { confirm } from "@/foundation/ui/kit/ask";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { navigate } from "@/foundation/ui/navigation/router";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { showTrashedToast } from "@/features/trash/ui";
import { useEditedProject } from "./editedProject";
import { projectChatsDeleteNote } from "@/features/projects/ui/projectChats";
import { projectLeaveScope, trashChoiceOf } from "@/features/projects/ui/trashChoices";
import { ALL_PROJECTS_ROUTE } from "@/features/projects/ui/allViews/allViews";
import { SettingsMark } from "@/features/settings/ui";
import { DELETE_PROJECT_ITEM_NAME } from "@shared/projects/settingsNames";

/** 書きかけを確かめてから消す（やめたら null）。返すのはゴミ箱の行の ID */
async function deleteAfterLeave(projectId: number, choices: Record<string, string>) {
  const leave = await prepareLeave(projectLeaveScope(projectId), "プロジェクトを削除します。");
  if (!leave) return null;
  try {
    const { trash_id } = await projectsApi.deleteProject(projectId, choices);
    // 消せたと決まってから捨てる（作業中のチャットがあるなどで断られたら、「保存しない」と答えたものも残す）
    await leave.close();
    return trash_id;
  } finally {
    await leave.release();
  }
}

export function DeleteProject() {
  const project = useEditedProject();
  const { error, guard } = useAction();
  const remove = async () => {
    // 上の機能が一緒に聞く選択（AI に見せないノートがあるときだけ。なければいまと同じ確かめ）
    const choice = await trashChoiceOf(project);
    const ok = await confirm({
      title: `プロジェクト「${project.name}」を削除しますか？`,
      message: `チャット・グループなどの Kickoff 上の記録ごと Kickoff のゴミ箱に ${TRASH_KEEP_DAYS} 日入り、その間は戻せます（${TRASH_KEEP_DAYS} 日たつと会話の記録・添付ごと消えます）。${projectChatsDeleteNote(project.id)}フォルダとリポジトリ（${project.repo_path}）は削除されません。作業中のチャットがあると削除できません。${choice ? `\n\n${choice.message}` : ""}`,
      confirmLabel: "削除",
      danger: true,
      ...(choice ? { select: choice.select } : {}),
    });
    if (!ok) return;
    await guard(async () => {
      const trashId = await deleteAfterLeave(project.id, choice ? { [choice.key]: ok.selected } : {});
      if (trashId === null) return;
      navigate(ALL_PROJECTS_ROUTE);
      showTrashedToast(trashId, project.name);
    });
  };
  return (
    <section className="section danger-zone">
      <h2>プロジェクトの削除</h2>
      <p className="muted small">{`Kickoff 上の記録（チャット・グループなど）をゴミ箱に入れます（${TRASH_KEEP_DAYS} 日は戻せます）。フォルダとリポジトリは削除されないので、あとから取り込み直せます。`}</p>
      <SettingsMark id={DELETE_PROJECT_ITEM_NAME.id}>
        <button className="btn btn-danger" onClick={() => void remove()}>
          {DELETE_PROJECT_ITEM_NAME.label}
        </button>
      </SettingsMark>
      <ErrorText message={error} />
    </section>
  );
}
