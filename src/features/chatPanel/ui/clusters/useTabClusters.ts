import type { Chat } from "@shared/chat/types";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "@/features/chatPanel/ui/storage";
import { PANEL_TAB_GROUP_COLORS } from "@/foundation/ui/storage/storageKeys";
import { OTHER_CLUSTER, tabClusterOf, type ClusterResolver } from "./tabClusters";
import { kindOf, type PanelSurface, type PanelController } from "@/features/panel/ui";
import { useNewChatDrafts } from "@/features/composer/ui";
import { knownChat } from "@/features/chat/ui";
import { useProjects } from "@/features/projects/ui";
import { type ChatGrouping, type BucketHead, chatHead, draftHead, groupHeads, workplaceHead, useBucketContext, useBucketHueOf } from "@/features/chatList/ui";

/** タブの列のまとめ方（欄ごと: チャットタブ・右端のチャット欄・フッターで別々に覚える。欄の中のペインでは共通。初めはまとめない） */
export const useTabGrouping = (surface: PanelSurface) => useSetting(storage.settings.tabGrouping(surface));

/** 固定・アーカイブ済みのチップの説明（サイドバーの同じまとまりと同じものだと分かるように） */
const TITLES: Partial<Record<BucketHead["kind"], string>> = {
  pinned: "固定したチャット（サイドバーの「固定」と同じ）",
  archived: "アーカイブ済みのチャット（サイドバーの「アーカイブ済み」と同じ）",
};

/**
 * タブがどのまとまりに入るか（grouping が none なら使わない）。どのタブがどのまとまりに入るかは tabClusterOf で決め、
 * まとまりはサイドバー・ボードと同じ bucketChats の決め方（chatHead / draftHead / workplaceHead）・同じキー: グループ別はチャット・サブエージェントのグループ、
 * 新しいチャットは作成先のグループ（もうないグループのものはグループなし）。作業場所別はチャット・サブエージェントの作業場所（ブランチ。workplaceOf）、
 * 新しいチャットは始める作業場所（選んだワークツリー。なければ本体）、ターミナルは開いたフォルダ（本体・ワークツリー）。タスク別はチャットにつないだタスク（新しいチャットはタスクなし）。
 * ブラウザ（グループ別・タスク別ではターミナルも）は「その他」。
 * いくつかのプロジェクトのタブが並ぶとき（全プロジェクトのボード）は、名前の前にプロジェクト名を添える。
 * サイドバーと同じく、固定したチャットは「固定」（いちばん前）、アーカイブ済みは「アーカイブ済み」（後ろ）に抜き出す
 * （グループ・作業場所のチップの数がサイドバーの見出しの数と同じになる。どちらのまとめ方でも）。
 * clusterOfChat はチャットがどのまとまりに入るか（タブで開いていないチャットも。まとまりのチップから開く状態ごとの一覧に使う）。
 * seeds はグループ別のとき、タブがなくてもチップを出すまとまり: サイドバーと連動させ、プロジェクトごとに自分で作ったグループをサイドバーと同じ並びで
 * （作ったグループがすぐタブの列にも出る）。タスク別では出さない（細いタブの列に、チャットのないタスクのチップを並べない）。projectOrder はまとまりを並べるプロジェクトの順（タブに出てくる順）
 */
export function useTabClusters(
  panel: PanelController,
  grouping: ChatGrouping,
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
  // 自分で作ったグループ（サイドバーと同じ並び）・ワークツリーの一覧（作業場所別のとき）。タスク別はチャットに添えたタスクで分けるので、一覧は読まない
  const ctx = useBucketContext(grouping === "none" || grouping === "task" ? [] : by, projectIds);
  const many = projectIds.length > 1;

  /** チップに出す形: 本体は「本体 · main」（チップが小さいので 1 つの名前にする）、固定・アーカイブ済みはサイドバーと同じものだと添え、いくつかのプロジェクトならプロジェクト名を前に */
  const present = (head: BucketHead): BucketHead => {
    const place = head.place;
    const label = place?.kind === "main" ? `本体${place.name ? ` · ${place.name}` : ""}` : head.label;
    const title = TITLES[head.kind] ?? head.title;
    return { ...head, title, label: many && head.projectId !== undefined ? `${projectName(head.projectId)} · ${label}` : label };
  };
  const clusterOfChat = (chat: Chat): BucketHead => present(chatHead(chat, by, ctx, { pinned: true, archived: "tail" }) ?? OTHER_CLUSTER);
  const resolve: ClusterResolver = {
    chatById: knownChat,
    draftOf: (key) => drafts.find((d) => d.key === key),
    ofChat: clusterOfChat,
    ofTarget: (projectId, group, worktree) => present(draftHead({ projectId, group, worktree }, by, ctx) ?? OTHER_CLUSTER),
    // ターミナルの開いたフォルダが、そのプロジェクトの本体かワークツリーか（グループ別・タスク別では「その他」）
    ofFolder: (projectId, cwd) =>
      by !== "worktree" ? OTHER_CLUSTER : present(workplaceHead(projectId, { worktree_path: projectsById.get(projectId)?.repo_path === cwd ? null : cwd, branch: null }, ctx)),
  };
  const clusterOf = (key: string): BucketHead => {
    const t = panel.tabs.find((x) => x.key === key);
    return t ? tabClusterOf(t, resolve) : OTHER_CLUSTER;
  };
  const seeds = grouping === "group" ? projectIds.flatMap((id) => groupHeads(id, ctx).filter((h) => h.kind === "group").map(present)) : [];
  // まとまりの色（サイドバーと同じ色。bucketHues.ts）。「まとまりを色付きで表示」を外していれば、どれも色なし
  const [colors] = useSetting(PANEL_TAB_GROUP_COLORS);
  const hueOf = useBucketHueOf(grouping, projectIds, colors);
  return { clusterOf, clusterOfChat, seeds, projectOrder: projectIds, hueOf };
}
