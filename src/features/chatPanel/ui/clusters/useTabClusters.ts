import type { Chat } from "@shared/chat/types";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "@/features/chatPanel/ui/storage";
import { PANEL_TAB_GROUP_COLORS } from "@/foundation/ui/storage/storageKeys";
import { chatCluster, groupSeeds, OTHER_CLUSTER, tabClusterOf, type ClusterResolver } from "./tabClusters";
import { kindOf, type PanelSurface, type PanelController } from "@/features/panel/ui";
import { useNewChatDrafts } from "@/features/composer/ui";
import { knownChat } from "@/features/chat/ui";
import { useProjects } from "@/features/projects/ui";
import { type ChatGrouping, type BucketHead, chatDropLookup, draftHead, workplaceHead, useBucketContext, useBucketHueOf } from "@/features/chatList/ui";
import { untaskedSeeds } from "./clusterTabDrop";

/** タブの列のまとめ方（欄ごと: チャットタブ・右端のチャット欄・フッターで別々に覚える。欄の中のペインでは共通。初めはまとめない） */
export const useTabGrouping = (surface: PanelSurface) => useSetting(storage.settings.tabGrouping(surface));

/** アーカイブ済みのチップの説明（サイドバーのアーカイブ済みと同じものだと分かるように） */
const ARCHIVED_TITLE = "アーカイブ済みのチャット（サイドバーの「アーカイブ済み」と同じ）";

/**
 * タブがどのまとまりに入るか（grouping が none なら使わない）。どのタブがどのまとまりに入るかは tabClusterOf で決め、
 * まとまりはサイドバー・ボードと同じ bucketChats の決め方（chatCluster / draftHead / workplaceHead）・同じキー: グループ別はチャット・サブエージェントのグループ、
 * 新しいチャットは作成先のグループ（もうないグループのものはグループなし）。作業場所別はチャット・サブエージェントの作業場所（ブランチ。workplaceOf）、
 * 新しいチャットは始める作業場所（選んだワークツリー。なければ本体）、ターミナルは開いたフォルダ（本体・ワークツリー）。タスク別はチャットにつないだタスク、新しいチャットは送るとつなぐタスク（なければタスクなし）。
 * ブラウザ（グループ別・タスク別ではターミナルも）は「その他」。
 * いくつかのプロジェクトのタブが並ぶとき（全プロジェクトのボード）は、名前の前にプロジェクト名を添える。
 * 固定したチャットは属するまとまりに入れ、アーカイブ済みは「アーカイブ済み」（後ろ）に抜き出す（chatCluster。
 * チップの数がサイドバーの見出しの数と同じになる。どのまとめ方でも）。
 * clusterOfChat はチャットがどのまとまりに入るか（タブで開いていないチャットも。まとまりのチップから開く状態ごとの一覧に使う）。
 * seeds はグループ別のとき、タブがなくてもチップを出すまとまり: サイドバーと連動させ、プロジェクトごとに自分で作ったグループをサイドバーと同じ並びで
 * （作ったグループがすぐタブの列にも出る）。ドラッグ中のタブ（dragging）がグループから外せるものなら、グループなしも（groupSeeds）。
 * タスク別では、ドラッグ中のタブをタスクから外せるときのタスクなしだけ（untaskedSeeds。細いタブの列に、チャットのないタスクのチップを並べない）。projectOrder はまとまりを並べるプロジェクトの順（タブに出てくる順）
 */
export function useTabClusters(
  panel: PanelController,
  grouping: ChatGrouping,
  dragging: string | null,
): {
  clusterOf: (key: string) => BucketHead;
  clusterOfChat: (chat: Chat) => BucketHead;
  seeds: BucketHead[];
  projectOrder: number[];
  hueOf: (head: BucketHead) => number | null;
} {
  const { projectsById, projectName } = useProjects();
  // 新しいチャットのタブの作成先（下書きの店。作成先のグループ・作業場所を変えたら並べ直す）
  const drafts = useNewChatDrafts();
  const projectIds = [...new Set(panel.tabs.flatMap((t) => kindOf(t).projectOf(t) ?? []))];
  const by = grouping === "none" ? "worktree" : grouping;
  // 自分で作ったグループ（サイドバーと同じ並び）・ワークツリーの一覧（作業場所別のとき）。タスク別のチャットは添えたタスクで分けるので、
  // タスクの一覧は、タスクにつなぐ新しいチャットのあるプロジェクトの分だけを読む（いまの名前と状態・消したタスクかどうかは、下書きは知らない）
  const listIds = grouping === "task" ? projectIds.filter((id) => drafts.some((d) => d.projectId === id && d.task !== undefined)) : projectIds;
  const ctx = useBucketContext(grouping === "none" ? [] : by, listIds);
  const many = projectIds.length > 1;

  /** チップに出す形: 本体は「本体 · main」（チップが小さいので 1 つの名前にする）、アーカイブ済みはサイドバーと同じものだと添え、いくつかのプロジェクトならプロジェクト名を前に */
  const present = (head: BucketHead): BucketHead => {
    const place = head.place;
    const label = place?.kind === "main" ? `本体${place.name ? ` · ${place.name}` : ""}` : head.label;
    const title = head.kind === "archived" ? ARCHIVED_TITLE : head.title;
    return { ...head, title, label: many && head.projectId !== undefined ? `${projectName(head.projectId)} · ${label}` : label };
  };
  const clusterOfChat = (chat: Chat): BucketHead => present(chatCluster(chat, by, ctx));
  const resolve: ClusterResolver = {
    chatById: knownChat,
    draftOf: (key) => drafts.find((d) => d.key === key),
    ofChat: clusterOfChat,
    ofTarget: (target) => present(draftHead(target, by, ctx) ?? OTHER_CLUSTER),
    // ターミナルの開いたフォルダが、そのプロジェクトの本体かワークツリーか（グループ別・タスク別では「その他」）
    ofFolder: (projectId, cwd) =>
      by !== "worktree" ? OTHER_CLUSTER : present(workplaceHead(projectId, { worktree_path: projectsById.get(projectId)?.repo_path === cwd ? null : cwd, branch: null }, ctx)),
  };
  const clusterOf = (key: string): BucketHead => {
    const t = panel.tabs.find((x) => x.key === key);
    return t ? tabClusterOf(t, resolve) : OTHER_CLUSTER;
  };
  const draggedTab = dragging === null ? undefined : panel.tabs.find((t) => t.key === dragging);
  const draggedChat = draggedTab?.kind === "chat" ? knownChat(draggedTab.id) : undefined;
  const seedHeads =
    grouping === "group" ? groupSeeds(projectIds, ctx, dragging === null ? null : clusterOf(dragging)) : grouping === "task" ? untaskedSeeds(draggedChat, ctx, chatDropLookup) : [];
  // まとまりの色（サイドバーと同じ色。bucketHues.ts）。「まとまりを色付きで表示」を外していれば、どれも色なし
  const [colors] = useSetting(PANEL_TAB_GROUP_COLORS);
  const hueOf = useBucketHueOf(grouping, projectIds, colors);
  return { clusterOf, clusterOfChat, seeds: seedHeads.map(present), projectOrder: projectIds, hueOf };
}
