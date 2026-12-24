import type { Chat } from "@shared/chat/types";
import type { PanelTab } from "@/features/panel/ui";
import type { NewChatDraft } from "@/features/composer/ui";
import { chatHead, chatListOptions, groupHeads, sortBuckets, type BucketContext, type BucketHead, type ChatGrouping } from "@/features/chatList/ui";
import { moveGroup, ungroupedPosition, type GroupMove, type SavedUngroupedSpot } from "@/features/groups/ui";
import type { DropSide } from "@/foundation/ui/lib/moveInList";

/** ブラウザなど、どのグループ・作業場所・タスクにも入らないタブのまとまり（いちばん後ろに置く） */
export const OTHER_CLUSTER: BucketHead = { key: "other", kind: "other", label: "その他", title: "どのまとまりにも入らないタブ（ブラウザなど）" };

/**
 * チャットが入るまとまり。固定したチャットをどこに入れるかは、サイドバーと同じ決まり（chatListOptions。並び順にはよらない）から取る。
 * アーカイブ済みは、サイドバーでは属するまとまりの中の「アーカイブ済み」に入るが、タブの列のまとまりは中を分けないので、後ろの「アーカイブ済み」に抜き出す
 */
export const chatCluster = (chat: Chat, by: Exclude<ChatGrouping, "none">, ctx: BucketContext): BucketHead =>
  chatHead(chat, by, ctx, { pinned: chatListOptions(by, "recent").pinned, archived: "tail" }) ?? OTHER_CLUSTER;

/** タブのまとまりを決めるのに使うもの（useTabClusters が、いまのまとめ方・サイドバーのチャット・ワークツリーの一覧から作る） */
export interface ClusterResolver {
  /** ID のチャット（知っているチャットから。なければ undefined） */
  chatById: (id: number) => Chat | undefined;
  /** チャットが入るまとまり（サイドバー・ボードと同じ決め方） */
  ofChat: (chat: Chat) => BucketHead;
  /** 送る前の新しいチャットの下書き（作成先を読む。なければ undefined） */
  draftOf: (key: string) => Pick<NewChatDraft, "projectId" | "group" | "worktree"> | undefined;
  /** 作成先（プロジェクト・グループ）のまとまり（チャットがまだ分からないタブ・新しいチャット） */
  ofTarget: (projectId: number, group?: number, worktree?: string) => BucketHead;
  /** フォルダ（本体・ワークツリー）のまとまり（ターミナル。グループ別では「その他」） */
  ofFolder: (projectId: number, cwd: string) => BucketHead;
}

/**
 * タブがどのまとまりに入るか（グループ別・作業場所別・タスク別にまとめるとき）: チャットはそのチャットのまとまり（まだ届いていなければ作成先（グループなし・本体・タスクなし））、
 * 新しいチャットは作成先、ターミナルは開いたフォルダ。ほか（ブラウザ・右の欄のタブ）は「その他」
 */
export function tabClusterOf(tab: PanelTab, resolve: ClusterResolver): BucketHead {
  if (tab.kind === "chat") {
    const chat = resolve.chatById(tab.id);
    return chat ? resolve.ofChat(chat) : resolve.ofTarget(tab.projectId);
  }
  if (tab.kind === "new") {
    const draft = resolve.draftOf(tab.key);
    return draft ? resolve.ofTarget(draft.projectId, draft.group, draft.worktree) : OTHER_CLUSTER;
  }
  if (tab.kind === "terminal") return resolve.ofFolder(tab.projectId, tab.cwd);
  return OTHER_CLUSTER;
}

/**
 * まとまりのチップの名前を省略するときの 1 文字（「まとまりの名前を省略」。グループはグループ名・本体は「本」・ワークツリーはブランチ名・タスクはタスクの名前（番号でなく）の頭。
 * いくつかのプロジェクトが並ぶときにチップの名前の前に添えるプロジェクト名は使わない）。サロゲートペア（絵文字など）は切らない
 */
export function clusterInitial(head: BucketHead): string {
  const name = head.task?.name ?? head.group?.name ?? (head.place?.kind === "main" ? "本体" : head.place?.name) ?? head.label.split(" · ").pop() ?? head.label;
  return Array.from(name.trim())[0] ?? "";
}

/** タブのまとまり（見出しは bucketChats と同じ形・同じキー。サイドバーの見出し・ボードのレーンと同じまとまり） */
export interface TabCluster extends BucketHead {
  /** まとまりの中のタブのキー（ペインの並びのまま） */
  tabs: string[];
}

/**
 * タブがなくてもチップを出すまとまり（グループ別のとき）: 自分で作ったグループ（サイドバーと同じ並び）と、チャット・新しいチャットのタブをドラッグしている間だけ、
 * そのプロジェクトのグループなし（グループなしのタブが 1 つもないと、グループから外す落とし先がないため）。
 * dragged はドラッグ中のタブが入っているまとまり（ドラッグしていなければ null。ブラウザなどの「その他」は、外すプロジェクトを持たない）
 */
export const groupSeeds = (projectIds: readonly number[], ctx: BucketContext, dragged: BucketHead | null): BucketHead[] =>
  projectIds.flatMap((id) => groupHeads(id, ctx).filter((h) => h.kind === "group" || id === dragged?.projectId));

/**
 * ペインのタブ（並び順のキー）を、まとまりごとに分ける。並びは bucketChats と同じ（sortBuckets: プロジェクトの順 projectOrder → その中は
 * グループ（サイドバーの並び）・作業場所（本体が先）・タスク → グループなし・タスクなし、後ろにアーカイブ済み → 「その他」）。
 * seeds はタブがなくてもチップだけ出すまとまり（グループ別のとき。groupSeeds）。まとまりの中はペインの並びのまま
 * （並べ替えても、まとまりの中の順が変わるだけ）
 */
export function clusterTabs(keys: readonly string[], clusterOf: (key: string) => BucketHead, seeds: readonly BucketHead[] = [], projectOrder: readonly number[] = []): TabCluster[] {
  const clusters = new Map<string, TabCluster>();
  for (const head of seeds) clusters.set(head.key, { ...head, tabs: [] });
  for (const key of keys) {
    const head = clusterOf(key);
    const found = clusters.get(head.key);
    if (found) found.tabs.push(key);
    else clusters.set(head.key, { ...head, tabs: [key] });
  }
  return sortBuckets([...clusters.values()], projectOrder);
}

/**
 * タブの列に出すまとまり（グループ別のとき）: 隠したグループ（hiddenGroups。自分で作ったグループだけ）と、hideEmpty なら
 * チャットもタブもないグループ（countOf が 0）を外す。隠したグループでも、ペインで表示中のタブ（active）があれば、
 * そのタブがどれか分かるようチップごと残し、畳んだ形で見せる（forced。そのタブだけが見える）。グループなし・アーカイブ済み・作業場所・その他は外さない
 */
export function shownClusters(
  clusters: readonly TabCluster[],
  { hiddenGroups, hideEmpty, countOf, active }: { hiddenGroups: ReadonlySet<number>; hideEmpty: boolean; countOf: (cluster: TabCluster) => number; active: string | null },
): { clusters: TabCluster[]; forced: Set<string> } {
  const forced = new Set<string>();
  const shown = clusters.filter((c) => {
    if (c.kind !== "group" || !c.group) return true;
    if (hiddenGroups.has(c.group.id)) {
      if (active === null || !c.tabs.includes(active)) return false;
      forced.add(c.key);
      return true;
    }
    return !(hideEmpty && c.tabs.length === 0 && countOf(c) === 0);
  });
  return { clusters: shown, forced };
}

/**
 * 畳んだまとまりで見せるタブ。畳んでいれば、そのペインで表示中のタブ（中身が見えているもの）だけを残し、ほかは隠す
 * （表示中のタブまで隠すと、いま見ている中身がどのタブか分からなくなるため。隠したタブを一覧から開けば、そのタブが表示中になって出る）
 */
export function visibleClusterTabs(cluster: TabCluster, collapsed: boolean, active: string | null): string[] {
  return collapsed ? cluster.tabs.filter((key) => key === active) : cluster.tabs;
}

/**
 * 見た目の並びでの落とす位置（何番目のタブの前か）を、ペインの並びの位置に直す（まとめて並べ替えて見せているとき、
 * ドラッグで落とす位置は見た目の並びで決まるため）。いちばん後ろはペインの最後
 */
export function paneIndexOf(displayIndex: number, display: readonly string[], paneTabs: readonly string[]): number {
  const key = display[displayIndex];
  return key === undefined ? paneTabs.length : paneTabs.indexOf(key);
}

/** タブのチャットの ID（チャットのタブでなければ null） */
type ChatIdOf = (key: string) => number | null;

/**
 * チャットのタブだけを、いまチャットのタブがある位置どうしで、順位（rankOf）の小さい順に入れ替える（ほかのタブ = 新しいチャット・ブラウザなどは位置を変えない）。
 * 同じ順位どうしは今の順のまま（sort は安定）。変わらなければ同じ配列を返す
 */
function sortChatTabs(keys: string[], chatIdOf: ChatIdOf, rankOf: (chatId: number) => number): string[] {
  const chatKeys = keys.filter((k) => chatIdOf(k) !== null);
  const rank = (k: string) => rankOf(chatIdOf(k) as number);
  const sorted = [...chatKeys].sort((a, b) => rank(a) - rank(b));
  if (sorted.every((k, i) => k === chatKeys[i])) return keys;
  let next = 0;
  return keys.map((k) => (chatIdOf(k) === null ? k : sorted[next++]));
}

/**
 * 一覧のペインのチャットのタブを、サイドバーの並び（orderOf。チャットの ID → 何番目か）に並べ替える（サイドバーとタブの並びをそろえる）。
 * サイドバーの並びにないチャット（自分で開いたアーカイブ済みなど）は、並びにあるものの後ろに今の順のまま
 */
export const orderLikeSidebar = (keys: string[], chatIdOf: ChatIdOf, orderOf: ReadonlyMap<number, number>): string[] =>
  sortChatTabs(keys, chatIdOf, (id) => orderOf.get(id) ?? Number.MAX_SAFE_INTEGER);

/**
 * まとまりの中で、固定したチャットのタブをほかのチャットのタブより前に出す（サイドバーのまとまりの中と同じ。固定どうし・ほかどうしの順はそのまま）。
 * orderLikeSidebar はサイドバーのまとめ方のまとまりの中で固定が先なので、タブの列のまとめ方が違うと、タブの列のまとまりの中では固定が先に来ない
 */
export const pinnedTabsFirst = (clusters: readonly TabCluster[], chatIdOf: ChatIdOf, isPinned: (chatId: number) => boolean): TabCluster[] =>
  clusters.map((c) => ({ ...c, tabs: sortChatTabs(c.tabs, chatIdOf, (id) => (isPinned(id) ? 0 : 1)) }));

/**
 * 自分で作ったグループのチップ from を、to の前・後ろへ落としたときの、グループの並びと「No Chat Group」の位置（サイドバーの見出しを落としたときと同じ。変わらなければ null）。
 * groupIds はそのプロジェクトの全部のグループ: 見えているチップだけの並びを保存すると、出していないグループ（隠したもの・チャットのないもの・分けたほかのペインのもの）が後ろへ回り、
 * 「No Chat Group」をまたいだことも伝わらない（チップの列は「No Chat Group」をいつもいちばん下に出すので、サイドバーでの位置 saved から決める）
 */
export const moveClusterGroup = (groupIds: readonly number[], saved: SavedUngroupedSpot, from: number, to: number, side: DropSide): GroupMove | null =>
  moveGroup(groupIds, ungroupedPosition(saved, groupIds, true), from, to, side);
