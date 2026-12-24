import { CHAT_GROUP_NAME_MAX, type ChatGroup } from "@shared/groups/types";
import { confirm, okOrReport, prompt, reportFailure } from "@/foundation/ui/kit/ask";
import { NO_GROUP_LABEL } from "@shared/groups/labels";
import { groupsApi } from "./api/groups";

// グループの名前を聞く・作る・名前を変える・確かめてから消す（サイドバー・ボード・タブのまとまりのチップ・チャットのメニューで共通）と、失敗の出し方

/** 操作を流し、失敗したらお知らせのダイアログで知らせる（failed は失敗したときの題。投げない） */
export const runWithAlert = (action: () => Promise<unknown>, failed: string): void => void action().catch(reportFailure(failed));

/** 新しいグループの名前を聞く（ボードの「チャットのグループを作成」・タブのまとまりのチップ・チャットの「グループを変更」で共通）。やめた・空なら null */
export async function askNewGroupName(confirmLabel = "作成"): Promise<string | null> {
  const name = await prompt({ title: "新しいグループ", label: "グループ名", placeholder: "例: コードレビュー", maxLength: CHAT_GROUP_NAME_MAX, confirmLabel }).then((r) => r?.value ?? null);
  return name?.trim() || null;
}

/** グループを作り、作れたかを返す（失敗はお知らせのダイアログ。投げない） */
export const createGroup = (projectId: number, name: string): Promise<boolean> =>
  okOrReport("チャットのグループを作成できませんでした", async () => {
    await groupsApi.createGroup(projectId, name);
    return true;
  });

/** グループの名前を変える（失敗はお知らせのダイアログ） */
export function renameGroup(group: Pick<ChatGroup, "id">, name: string): void {
  runWithAlert(() => groupsApi.renameGroup(group.id, name), "チャットのグループの名前を変更できませんでした");
}

/** グループを、確かめてから消す（中のチャットは消えず、グループなしに戻る。失敗はお知らせのダイアログ） */
export async function deleteGroup(group: Pick<ChatGroup, "id" | "name">): Promise<void> {
  const answer = await confirm({
    title: `チャットのグループ「${group.name}」を削除しますか？`,
    message: `中のチャットは消えず、「${NO_GROUP_LABEL}」に戻ります。`,
    confirmLabel: "削除",
    danger: true,
  });
  if (answer !== null) runWithAlert(() => groupsApi.deleteGroup(group.id), "チャットのグループを削除できませんでした");
}
