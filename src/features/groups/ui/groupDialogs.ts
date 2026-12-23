import type { ChatGroup } from "@shared/groups/types";
import { confirm, prompt, reportFailure } from "@/foundation/ui/kit/ask";
import { NO_GROUP_LABEL } from "@shared/groups/labels";
import { groupsApi } from "./api/groups";

// グループの名前を聞く・作る・名前を変える・確かめてから消す（サイドバー・ボード・タブのまとまりのチップ・チャットのメニューで共通）と、失敗の出し方

/** 操作を流し、失敗を受けて知らせるところまで持つ（failed は失敗したときの題） */
export type RunGroupAction = (action: () => Promise<unknown>, failed: string) => void;

/** 初めの出し方: お知らせのダイアログ */
export const runWithAlert: RunGroupAction = (action, failed) => void action().catch(reportFailure(failed));

/** 新しいグループの名前を聞く（ボードの「チャットのグループを作成」・タブのまとまりのチップ・チャットの「グループを変更」で共通）。やめた・空なら null */
export async function askNewGroupName(confirmLabel = "作成"): Promise<string | null> {
  const name = await prompt({ title: "新しいグループ", label: "グループ名", placeholder: "例: コードレビュー", confirmLabel }).then((r) => r?.value ?? null);
  return name?.trim() || null;
}

/** グループを作る（失敗はお知らせのダイアログ。投げない） */
export async function createGroup(projectId: number, name: string): Promise<void> {
  await groupsApi.createGroup(projectId, name).catch(reportFailure("チャットのグループを作成できませんでした"));
}

/** グループの名前を変える。run は失敗の出し方（ボードの列は、その場に理由を出す） */
export function renameGroup(group: Pick<ChatGroup, "id">, name: string, run: RunGroupAction = runWithAlert): void {
  run(() => groupsApi.renameGroup(group.id, name), "チャットのグループの名前を変更できませんでした");
}

/** グループを、確かめてから消す（中のチャットは消えず、グループなしに戻る）。run は失敗の出し方（ボードの列は、その場に理由を出す） */
export async function deleteGroup(group: Pick<ChatGroup, "id" | "name">, run: RunGroupAction = runWithAlert): Promise<void> {
  const answer = await confirm({
    title: `チャットのグループ「${group.name}」を削除しますか？`,
    message: `中のチャットは消えず、「${NO_GROUP_LABEL}」に戻ります。`,
    confirmLabel: "削除",
    danger: true,
  });
  if (answer !== null) run(() => groupsApi.deleteGroup(group.id), "チャットのグループを削除できませんでした");
}
