// プロジェクトのグループの操作（サイドバーの見出しの右クリック・プロジェクトの右クリック・設定と「新しいプロジェクト」の欄で共通。変わった一覧は知らせで店に届く）
import { PROJECT_GROUP_NAME_MAX, type ProjectGroup } from "@shared/projects/groups";
import { prompt, reportFailure } from "@/foundation/ui/kit/ask";
import { projectGroupsApi } from "@/features/projects/ui/api/projectGroups";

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
