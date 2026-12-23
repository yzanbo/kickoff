// プロジェクトのグループの操作（サイドバーの見出しの右クリック・プロジェクトの右クリック・設定と「新しいプロジェクト」の欄で共通。変わった一覧は知らせで店に届く）
import { PROJECT_GROUP_NAME_MAX, slotLabel, type ProjectGroup } from "@shared/projects/groups";
import { confirm, prompt, reportFailure } from "@/foundation/ui/kit/ask";
import { projectGroupsApi } from "@/features/projects/ui/api/projectGroups";
import { currentProjectsIndex } from "@/features/projects/ui/stores/projects";
import { deleteQuestionOf } from "./deleteChoices";

/** 名前を聞く（空・やめたら null） */
const askName = async (title: string, confirmLabel: string, initial?: string): Promise<string | null> =>
  (await prompt({ title, label: "グループ名", placeholder: "例: 仕事・個人・クライアント A", initial, maxLength: PROJECT_GROUP_NAME_MAX, confirmLabel }))?.value.trim() || null;

/** 名前を聞いて新しいグループを作る（projectId を渡すと、作ったグループにそのプロジェクトを入れる）。作ったグループを返す（やめた・作れなかったら null） */
export async function createProjectGroup(projectId?: number): Promise<ProjectGroup | null> {
  const name = await askName("新しいプロジェクトのグループ", "作成");
  if (name === null) return null;
  try {
    return await projectGroupsApi("POST /api/project-groups", { body: { name, project_id: projectId } });
  } catch (e) {
    await reportFailure("グループを作れませんでした")(e);
    return null;
  }
}

/** 名前を聞いてグループの名前を変える（やめた・同じなら何もしない） */
export async function renameProjectGroup(group: ProjectGroup): Promise<void> {
  const name = await askName(`グループ「${group.name}」の名前を変更`, "変更", group.name);
  if (name === null || name === group.name) return;
  await projectGroupsApi("PATCH /api/project-groups/:groupId", { params: { groupId: group.id }, body: { name } }).catch(reportFailure("名前を変えられませんでした"));
}

/** 確かめを出している（聞くことを読んでいる間も）グループ */
const asking = new Set<number>();

/**
 * 確かめてからグループを消す（中のプロジェクトは No Project Group に戻る）。上の機能が聞くこと（定型文の扱い）を読めなければ、
 * 何が起きるかを見せられないので消さない。同じグループの確かめを出している間に、もう一度頼まれても重ねて聞かない
 */
export async function deleteProjectGroup(group: ProjectGroup): Promise<void> {
  if (asking.has(group.id)) return;
  asking.add(group.id);
  const count = currentProjectsIndex().projects.filter((p) => p.group_id === group.id).length;
  try {
    const question = await deleteQuestionOf(group, count === 0);
    const kept = count === 0 ? "このグループにプロジェクトは入っていません。" : `中のプロジェクト（${count} 件）は消えず、${slotLabel(null)} に戻ります。`;
    const answer = await confirm({
      title: `プロジェクトのグループ「${group.name}」を削除しますか？`,
      message: question ? `${kept}\n${question.message}` : kept,
      select: question?.select,
      confirmLabel: "削除",
      danger: true,
    });
    if (!answer) return;
    const choices = question ? { [question.key]: question.valueOf(answer.selected) } : {};
    await projectGroupsApi("DELETE /api/project-groups/:groupId", { params: { groupId: group.id }, body: { choices } });
  } catch (e) {
    await reportFailure("グループを削除できませんでした")(e);
  } finally {
    asking.delete(group.id);
  }
}
