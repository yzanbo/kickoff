/**
 * チャットをまとまりに分ける仕組み（サイドバーのまとまり・ボードのレーンと列・パネルのタブのまとまり・状態ごとの一覧・⌘⇧A で共通の 1 つ）。
 *
 * まとまりのキーは 1 つの形にそろえる: プロジェクトを根にした道のり。
 *   プロジェクト "p3" / グループ "p3/g5" / グループなし "p3/ungrouped" / 作業場所 "p3/w:main"・"p3/w:<フォルダ>"・"p3/w:branch:<ブランチ>" /
 *   固定 "p3/pinned" / アーカイブ済み "p3/archived" / 状態 "status:running"（プロジェクトの中なら "p3/status:running"）/
 *   タスク "p3/t:63"・タスクなし "p3/t:none" / タスクの大グループ "phase:impl"・タスクなし "phase:none"（プロジェクトの中なら "p3/phase:impl"）。
 * 中の階層は親のキーに "/" でつなぐ（"p3/g5/status:read"・"p3/archived/w:main/status:read"）。
 * 開閉の記憶・React の key・タブのまとまりのキーに、そのまま使う（どこで分けても、同じまとまりは同じキー）。
 *
 * 決まり（どこで分けても同じ）:
 * - もうないグループ（消した・まだ読み込んでいない）のチャット・下書きは「No Chat Group」に入れる
 * - プロジェクトで分けるときに並び projects を渡したら、そこにあるプロジェクトのまとまりだけを作る（全プロジェクトのボード: しまったものは出さない）
 * - 下書きの行き先: グループ = 作成先のグループ / プロジェクト = そのプロジェクト / 作業場所 = 始める作業場所
 *   （選んだワークツリー。選んでいなければ本体）/ タスク = 送るとつなぐタスク（なければタスクなし）/
 *   タスクの状態 = 送るとつなぐタスクのいまの状態（タスクがない・まだ分からなければタスクなし）/ 状態 = 入れない（下書きは別に並べる）
 * - タスク・タスクの状態はチャットに添えたタスク（Chat.task。同じプロジェクトのタスクだけ）で分ける
 * - 並び: プロジェクトの順（渡した並び → ほかは出てきた順）、その中は 固定 → グループ（サイドバーと同じ並び）・作業場所（本体 → ワークツリー
 *   （名前順）→ フォルダなし）・状態（作業中 → 回答待ち → 未読 → 既読 → 失敗）・タスク（タスクの一覧と同じ compareTasks）・タスクの大グループ（流れの順）
 *   → グループなし・タスクなし、いちばん後ろにアーカイブ済み → その他。
 *   まとまりの中のチャットは最後に動いた順
 * - アーカイブ済みを各まとまりの中に入れる（archived: "perBucket"）ときは、いちばん外の階層のまとまりの archived に、そのまとまりのアーカイブ済み
 *   （キーは "p3/g5/archived"）を入れる。アーカイブ済みだけのまとまり（消えたワークツリーなど）も、そのために作る
 */
import { compareTasks, TASK_PHASES, type ChatTask, type TaskPhase } from "@shared/chat/chatTask";
import type { AgentState, BoardColumn, Chat } from "@shared/chat/types";
import { byUrgency, URGENCY_ORDER } from "@shared/chatList/urgency";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { ChatGroup } from "@shared/groups/types";
import type { Project } from "@shared/projects/types";
import { compareWorkplaces, type ChatWorkplace } from "@/foundation/ui/workplace/workplace";
import { chatHead, draftHead, seedHeads } from "./bucketHeads";
import { byActive } from "@/features/chat/ui";
import { EMPTY_STATE_COUNTS, stateCounts, type ApprovalIndex, type StateCounts } from "@shared/chat/stateCounts";

/** まとまりの分け方（1 階層。task = つないだタスク / taskState = つないだタスクの状態。まとまりは状態の大グループ）。足すときに直す所は `docs/chat-lists.md` */
export type BucketBy = "project" | "group" | "worktree" | "status" | "task" | "taskState";

/**
 * まとまりの種類。group = 自分で作ったグループ / ungrouped = グループなし / worktree = 作業場所（ブランチ）/ status = 状態（カンバンの列）/
 * project = プロジェクト / pinned = 固定（抜き出したもの）/ archived = アーカイブ済み（抜き出したもの）/ all = まとめないときの見出しのないまとまり /
 * other = どのまとまりにも入らないもの（パネルのブラウザのタブなど。bucketChats は作らない）/ waiting = 要対応（サイドバーが作る。bucketChats は作らない）/
 * task = タスク / untasked = タスクなし / taskPhase = タスクの状態の大グループ（サイドバーの見出し・ボードの列。タスクなしも）
 */
export type BucketKind = "project" | "group" | "ungrouped" | "worktree" | "status" | "pinned" | "archived" | "all" | "other" | "waiting" | "task" | "untasked" | "taskPhase";

/** まとまりのタスク（チャットに添えたタスク・タスクの一覧の行のどちらからも作れる項目） */
export type BucketTask = Pick<ChatTask, "number" | "name" | "state" | "state_changed_at" | "waits">;

/** 見出しのタスク（state が null は、まだ分からない: 下書きのタスクだけのまとまりで、タスクの一覧が届いていない・読めない） */
export type HeadTask = BucketTask | (Pick<BucketTask, "number" | "name"> & { state: null; waits?: undefined });

/** 下書き（送る前の新しいチャット）の作成先 */
export interface DraftTarget {
  projectId: number;
  group?: number;
  /** 始める作業場所のワークツリーのフォルダ（なければ本体） */
  worktree?: string;
  /** 送るとつなぐタスク（番号と、始めたときの名前） */
  task?: Pick<BucketTask, "number" | "name">;
}

/** まとまりの見出し（どのまとまりか。中身はまだ入れない） */
export interface BucketHead {
  /** まとまりのキー（ファイルの先頭の形） */
  key: string;
  kind: BucketKind;
  /** 見出しの名前（all は空） */
  label: string;
  /** マウスを乗せたときの説明 */
  title?: string;
  /** まとまりのプロジェクト（プロジェクトにまたがる状態のまとまりなどにはない） */
  projectId?: number;
  /** project のときのプロジェクト（並びに渡したものから引く） */
  project?: Project;
  /** group のときのグループ */
  group?: ChatGroup;
  /** worktree のときの作業場所 */
  place?: ChatWorkplace;
  /** worktree のときの作業場所の色（色相。ブランチの印と同じ workplaceHue。タブのまとまりの色に使う） */
  hue?: number;
  /** status のときの列 */
  column?: BoardColumn;
  /** 要対応の状態の見出し（サイドバーの要対応。列にない failed もある） */
  state?: AgentState;
  /** task のときのタスク */
  task?: HeadTask;
  /** taskPhase のときの大グループ（null はタスクなし） */
  taskPhase?: TaskPhase | null;
}

/** チャットを入れたまとまり */
export interface ChatBucket<D extends DraftTarget = DraftTarget> extends BucketHead {
  /** まとまりのチャット（最後に動いた順） */
  chats: Chat[];
  /** まとまりに入る下書き（いちばん外の階層だけ。渡した順） */
  drafts: D[];
  /** 状態ごとのチャット数（stateCounts。アーカイブ済みは数えない） */
  counts: StateCounts;
  /** 中の階層のまとまり（2 階層以上で分けたとき） */
  children?: ChatBucket<D>[];
  /** このまとまりのアーカイブ済み（archived: "perBucket" のとき、いちばん外の階層だけ。なければ undefined。中は分けない） */
  archived?: ChatBucket<D>;
}

/** 分けるのに使う、いまの状態（画面では useChatBuckets が店から渡す） */
export interface BucketContext {
  /** 回答待ちの依頼があるチャット（状態の列と数を決める） */
  pending: ApprovalIndex;
  /** そのプロジェクトのグループ（サイドバーと同じ並び）。グループで分けるとき */
  groupsOf?: (projectId: number) => readonly ChatGroup[];
  /** そのプロジェクトのワークツリーの一覧（読み込み中は undefined）。作業場所で分けるとき */
  worktreesOf?: (projectId: number) => GitWorktree[] | undefined;
  /** その一覧を取り直せず、前に届いたもののままか（省けば、いまのもの） */
  worktreesOutdated?: (projectId: number) => boolean;
  /** そのプロジェクトのタスクの一覧（読み込み中・読めなければ undefined）。タスクで分けるとき（チャットのない、完了・取消のほかのタスクも出す） */
  tasksOf?: (projectId: number) => readonly BucketTask[] | undefined;
  /** プロジェクトの並び（と名前）。まとまりをこの順に並べ、プロジェクトで分けるときはまとまりの名前に使う */
  projects?: readonly Project[];
}

export interface BucketOptions<D extends DraftTarget = DraftTarget> extends BucketContext {
  /** 分け方（外の階層から順に。空ならまとめない = 見出しのないまとまり all 1 つ） */
  by: BucketBy | readonly BucketBy[];
  /** 1 つのプロジェクトの中だけを分ける（サイドバー・プロジェクトのボード）: ほかのプロジェクトのものは入れず、キーをそのプロジェクトの下に置く */
  project?: number;
  /** 状態で分けるときの列（既定はカンバンのすべての列 URGENCY_ORDER。ここにない列のチャットは入れない） */
  columns?: readonly BoardColumn[];
  /** true = プロジェクトごとの「固定」に抜き出す / nested = 所属するグループ・作業場所・タスクの状態の先頭（状態で分けるときは、その手前の「固定」） */
  pinned?: boolean | "nested";
  /**
   * アーカイブ済みのチャット: keep = ほかと同じく分ける（既定）/ tail = 「アーカイブ済み」に抜き出す（いちばん後ろ。中はグループを除いた階層で分ける）/
   * perBucket = いちばん外の階層のまとまりごとに、その中の archived に入れる（サイドバーのグループ別・作業場所別・タスクの状態別。階層がなければ tail と同じ）/
   * drop = 入れない
   */
  archived?: "keep" | "tail" | "perBucket" | "drop";
  /** 下書き。作成先のまとまりに入れる（いちばん外の階層だけ） */
  drafts?: readonly D[];
  /** まとまりの中のチャットの並び（既定は最後に動いた順 byActive。ボードの並び順 chatComparator） */
  sort?: (a: Chat, b: Chat) => number;
  /**
   * チャットも下書きもないまとまりも出すか（グループ = そのプロジェクトのグループすべてとグループなし、状態・タスクの状態 = すべての列、プロジェクト = projects のすべて、
   * タスク = 完了・取消のほかのタスクとタスクなし。完了・取消のタスクはチャットがあるときだけ）
   */
  keepEmpty?: boolean | ((head: BucketHead) => boolean);
}

/** 後ろに置くまとまり（アーカイブ済み → その他）と、プロジェクトの中での並び */
const TAIL_RANK: Partial<Record<BucketKind, number>> = { archived: 1, other: 2 };
const KIND_RANK: Partial<Record<BucketKind, number>> = { pinned: 0, ungrouped: 2, untasked: 2 };

/** タスクの大グループの列の順（流れの順。タスクなしはいちばん後ろ） */
const taskPhaseRank = (phase: TaskPhase | null): number => (phase === null ? TASK_PHASES.length : TASK_PHASES.indexOf(phase));

/** タスクのまとまりどうしの並び（タスクの一覧と同じ順。状態のまだ分からないものは、その後ろに番号の小さい順） */
function compareHeadTasks(a: HeadTask, b: HeadTask): number {
  if (a.state !== null && b.state !== null) return compareTasks(a, b);
  return Number(a.state === null) - Number(b.state === null) || a.number - b.number;
}

/**
 * 同じ種類のまとまりどうしの並び（グループはサイドバーの並び、作業場所は本体が先、状態はカンバンの列の順、タスクはタスクの一覧と同じ順、
 * タスクの大グループは流れの順）
 */
function compareWithin(a: BucketHead, b: BucketHead): number {
  if (a.group && b.group) return a.group.position - b.group.position || a.group.id - b.group.id;
  if (a.place && b.place) return compareWorkplaces(a.place, b.place);
  if (a.column && b.column) return byUrgency(a.column, b.column);
  if (a.task && b.task) return compareHeadTasks(a.task, b.task);
  if (a.taskPhase !== undefined && b.taskPhase !== undefined) return taskPhaseRank(a.taskPhase) - taskPhaseRank(b.taskPhase);
  return 0;
}

/**
 * まとまりを並べる（ファイルの先頭の並び。並べ替えても同じ順のものは元の順のまま）。
 * projectOrder: プロジェクトの順（ここにないプロジェクトは、そのあとに list に出てきた順）
 */
export function sortBuckets<T extends BucketHead>(list: readonly T[], projectOrder: readonly number[] = []): T[] {
  const ranks = new Map<number, number>();
  for (const id of [...projectOrder, ...list.flatMap((b) => (b.projectId === undefined ? [] : [b.projectId]))]) if (!ranks.has(id)) ranks.set(id, ranks.size);
  const rankOf = (id: number | undefined) => (id === undefined ? -1 : (ranks.get(id) ?? ranks.size));
  return [...list].sort(
    (a, b) =>
      (TAIL_RANK[a.kind] ?? 0) - (TAIL_RANK[b.kind] ?? 0) ||
      rankOf(a.projectId) - rankOf(b.projectId) ||
      (KIND_RANK[a.kind] ?? 1) - (KIND_RANK[b.kind] ?? 1) ||
      compareWithin(a, b),
  );
}

const levelsOf = (by: BucketBy | readonly BucketBy[]): readonly BucketBy[] => (typeof by === "string" ? [by] : by);

/**
 * チャット（と下書き）をまとまりに分ける（純粋な関数。決まりはファイルの先頭）。
 * 例: サイドバーのグループ別 × 状態順 = bucketChats(chats, { by: ["group", "status"], project, pinned: "nested", archived: "perBucket", ... })、
 * ボードの列 = bucketChats(chats, { by: "status", keepEmpty: true })、⌘⇧A = bucketChats(chats, { by: "status", columns: ACTIVE_URGENCY, archived: "drop" })
 */
export function bucketChats<D extends DraftTarget = DraftTarget>(chats: readonly Chat[], options: BucketOptions<D>): ChatBucket<D>[] {
  const own = (projectId: number) => options.project === undefined || projectId === options.project;
  const levels = levelsOf(options.by);
  // 階層がなければ（まとめない）、まとまりごとのアーカイブ済みは「アーカイブ済み」に抜き出す
  const opts = options.archived === "perBucket" && levels.length === 0 ? { ...options, archived: "tail" as const } : options;
  return bucketLevel(
    chats.filter((c) => own(c.project_id)),
    (options.drafts ?? []).filter((d) => own(d.projectId)),
    levels,
    opts,
    { top: true, scope: options.project },
  );
}

function bucketLevel<D extends DraftTarget>(
  chats: readonly Chat[],
  drafts: readonly D[],
  levels: readonly BucketBy[],
  options: BucketOptions<D>,
  at: { top: boolean; scope: number | undefined; parent?: string },
): ChatBucket<D>[] {
  const [by, ...inner] = levels;
  const columns = options.columns ?? URGENCY_ORDER;
  const keepEmpty = options.keepEmpty ?? false;
  const keep = typeof keepEmpty === "function" ? keepEmpty : () => keepEmpty;
  const buckets = new Map<string, ChatBucket<D>>();
  const add = (head: BucketHead) => {
    let bucket = buckets.get(head.key);
    if (!bucket) buckets.set(head.key, (bucket = { ...head, chats: [], drafts: [], counts: EMPTY_STATE_COUNTS }));
    return bucket;
  };
  // まとまりごとのアーカイブ済み（いちばん外の階層だけ）: 固定も抜き出さずにこの階層で分け、同じキーのまとまりの archived に入れる
  // （アーカイブ済みだけのまとまりも作る。中身は空のまま、中の階層も作らない）
  const perBucket = options.archived === "perBucket";
  const archivedOf = new Map<ChatBucket<D>, Chat[]>();
  for (const head of seedHeads(by, options, columns, at.top, at.scope, at.parent)) if (keep(head)) add(head);
  for (const chat of chats) {
    if (perBucket && chat.archived_at) {
      const head = chatHead(chat, by, options, { columns, project: at.scope }, at.parent);
      if (!head) continue;
      const owner = add(head);
      archivedOf.set(owner, [...(archivedOf.get(owner) ?? []), chat]);
      continue;
    }
    const head = chatHead(chat, by, options, { ...options, columns, project: at.scope }, at.parent);
    if (head) add(head).chats.push(chat);
  }
  for (const draft of drafts) {
    const head = draftHead(draft, by, options, at.scope);
    if (head) add(head).drafts.push(draft);
  }
  const list = sortBuckets([...buckets.values()], options.projects?.map((p) => p.id));
  const sort = options.sort ?? byActive;
  for (const bucket of list) {
    const archived = archivedOf.get(bucket);
    if (archived) bucket.archived = { ...bucket, key: `${bucket.key}/archived`, kind: "archived", label: "アーカイブ済み", title: "アーカイブ済みのチャット", chats: archived.sort(sort), drafts: [], counts: EMPTY_STATE_COUNTS };
    if (archived && bucket.chats.length === 0 && bucket.drafts.length === 0 && !keep(bucket)) continue;
    bucket.chats.sort(options.pinned === "nested" ? (a, b) => Number(b.pinned && !b.archived_at) - Number(a.pinned && !a.archived_at) || sort(a, b) : sort);
    bucket.counts = stateCounts(bucket.chats, options.pending);
    // 固定はまとめずに並べ、アーカイブ済みの中はグループを除いた階層で分ける（グループに関係なく並べる）
    const next = bucket.kind === "pinned" ? [] : bucket.kind === "archived" ? levels.filter((l) => l !== "group") : inner;
    if (next.length > 0 && bucket.kind !== "all") {
      bucket.children = bucketLevel(bucket.chats, [], next, { ...options, pinned: options.pinned === "nested" ? "nested" : false, archived: "keep" }, { top: false, scope: bucket.projectId, parent: bucket.key });
    }
  }
  return list;
}

/** まとまりに並ぶチャットのすべて（中の階層のものは chats に入っている。いちばん下のアーカイブ済みも）。見出しの右クリックの「◯ 件を既読にする」の対象 */
export const bucketMembers = (bucket: ChatBucket): Chat[] => [...bucket.chats, ...(bucket.archived?.chats ?? [])];

/**
 * まとまりに分けたチャットを、画面に並ぶ順の 1 列にする（中の階層があればその順、なければまとまりのチャット。まとまりのアーカイブ済みはその後ろ）。
 * パネルのチャットのタブをサイドバーと同じ順に並べるのに使う
 */
export function flattenBucketChats(buckets: readonly ChatBucket[]): Chat[] {
  return buckets.flatMap((b) => [...(b.children ? flattenBucketChats(b.children) : b.chats), ...(b.archived ? flattenBucketChats([b.archived]) : [])]);
}

/**
 * そのまとまりで始める新しいチャットの作成先（グループ・No Chat Group・作業場所の見出しの右クリックの「新しいチャット」。サイドバー・タブのまとまりのチップ・ボードで共通）。
 * グループはそのグループ、No Chat Group はグループなし、作業場所は本体・そのワークツリー。フォルダが見つからない作業場所、
 * 状態・固定・アーカイブ済み・タスクなど場所の決まらないまとまり、プロジェクトの分からないまとまりは null（そこでは始めない）
 */
export function newChatPlaceOf(head: BucketHead, projectId: number | undefined = head.projectId): DraftTarget | null {
  if (projectId === undefined) return null;
  if (head.kind === "group") return head.group ? { projectId, group: head.group.id } : null;
  if (head.kind === "ungrouped") return { projectId };
  if (head.kind === "worktree") {
    if (head.place?.kind === "main") return { projectId };
    if (head.place?.kind === "worktree") return { projectId, worktree: head.place.key };
  }
  return null;
}
