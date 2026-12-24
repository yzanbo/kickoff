// 下書きの作成先のグループの片付け。下書きは再起動しても残すので、グループを消したあとも、もうないグループの ID を持ち続け、
// 送るとコアに「グループが見つかりません」と断られる
import { onServerEvent, onServerOpen } from "@/foundation/ui/api/events";
import { patchNewChatDraft, readNewChatDrafts } from "@/features/composer/ui";
import { groupsApi } from "@/features/groups/ui";

/** そのグループを作成先にした下書きを、グループなしに戻す */
function leaveGroup(groupId: number): void {
  for (const d of readNewChatDrafts()) if (d.group === groupId) patchNewChatDraft(d.key, { group: undefined, groupName: undefined });
}

/**
 * 下書きの作成先のうち、もうないグループを一覧で確かめて外す。一覧を読むのは、グループのある下書きのあるプロジェクトだけ。
 * 読めなければ、ないとは言えないので外さない（次につながったときにまた確かめる）
 */
async function leaveGoneGroups(): Promise<void> {
  const used = new Map<number, Set<number>>();
  for (const { projectId, group } of readNewChatDrafts()) if (group !== undefined) used.set(projectId, (used.get(projectId) ?? new Set()).add(group));
  await Promise.all(
    [...used].map(async ([projectId, groupIds]) => {
      const groups = await groupsApi.groups(projectId).catch(() => null);
      if (!groups) return;
      const alive = new Set(groups.map((g) => g.id));
      // 見るのは、一覧を頼む前に控えたグループだけ（読んでいる間に作ったグループは、この一覧にない）
      for (const id of groupIds) if (!alive.has(id)) leaveGroup(id);
    }),
  );
}

/**
 * グループが消えたら、下書きの作成先から外す（やめるときは返り値を呼ぶ。下書きは全ウィンドウで共有なので、メインのウィンドウだけで使う）。
 * 消した知らせで外し、起動する前・切れている間に消えたグループは知らせが届かないので、つながったときに一覧で確かめる
 */
export function watchDraftGroups(): () => void {
  const offDeleted = onServerEvent("group_deleted", (e) => leaveGroup(e.id));
  const offOpen = onServerOpen(() => void leaveGoneGroups());
  return () => {
    offDeleted();
    offOpen();
  };
}
