// チャットの作業場所を移す手順。1 件でも、子チャットごとほかのプロジェクトへ移すときも同じ:
// 1. 用意（prepareMove）: ブランチを読み、会話を新しいセッションに写す。待つのはここだけで、チャットはまだ変えない
// 2. 書く（writeMove）: 会話の乗り換え・作業場所とブランチ・区切り workplace_moved を、全員分まとめて 1 つのトランザクションで書く
// 3. 移したあと: 上の機能に知らせ、古い会話記録をゴミ箱へ入れる。ここからは、何が失敗しても移したことを取り消さない
// 全員の用意が済んでから書くので、途中で Kickoff が止まっても・1 件でも書けなくても、1 件も移らない（子チャットだけがほかのプロジェクトに残らない）
import type { Actor } from "@shared/foundation/actors";
import type { CarrySkipped, WorkplaceCarry, WorkplaceMoveReason, WorkplaceRef } from "@shared/chat/chatEvent";
import type { Chat } from "@shared/chat/types";
import { NO_COMPACT_MEASURE, NO_CONTEXT_LIMITS } from "@shared/chat/contextLimits";
import { replaceSession, resumePointBefore, workdirOf, type ChatStoreDeps, type SessionCopyStores, type SessionTrash } from "@/features/chat/core/index";
import type { Bus } from "@/foundation/core/bus";
import { notifySafely } from "@/foundation/core/db/common";
import { writeAndNotify } from "@/foundation/core/db/writeAndNotify";
import { NotFound } from "@/foundation/core/errors";
import { currentBranch } from "@/foundation/core/workplace/reads";
import { isManual, prepareConversation, type ConversationDeps, type PreparedConversation } from "./conversation";

export interface WorkplaceMoveDeps extends Pick<ConversationDeps, "providers" | "uploads"> {
  bus: Bus;
  store: Pick<ChatStoreDeps, "chats" | "events" | "settings" | "projects" | "groups" | SessionCopyStores>;
  /** 写したあとの古い会話記録をゴミ箱へ入れる関数（ほかのチャット・ほかの Kickoff が使っていれば入れない） */
  sessionTrash?: SessionTrash;
  /** ほかのプロジェクトへ移し終えたとき（上の機能が登録したもの。元のプロジェクトのものとのつながりを外す） */
  projectMoved?: (moved: ProjectMoved) => void;
  /** 作業場所を移し終えたとき（どの理由でも。from = 移る前の作業場所。上の機能が登録したもの） */
  moved?: (chatId: number, from: WorkplaceRef) => void;
}

/** ほかのプロジェクトへ移したチャット（移したあと）と、元のプロジェクト・移したのが人か AI か */
export interface ProjectMoved {
  chat: Chat;
  fromProjectId: number;
  by: Actor;
}

export interface WorkplaceMoveInput {
  /** 移す先のワークツリーのフォルダ（本体なら null） */
  worktreePath: string | null;
  reason: WorkplaceMoveReason;
  /** 移す前の作業フォルダ（プロジェクトのフォルダを変えたあとなど、いまの店の値から決まる場所が違うとき） */
  fromDir?: string;
  /** コミットしていない変更を持っていった */
  carried?: boolean;
  /** 持っていったファイル（会話の区切りに一覧で出す） */
  carriedFiles?: string[];
  /** 持っていった変更がぶつかった・ステージが外れた（そのまま入ったなら null） */
  carry?: WorkplaceCarry | null;
  /** 変更を持っていく予約だったのに、持っていかなかった理由 */
  carrySkipped?: CarrySkipped;
  /** 変更を持っていったとき、元の作業場所に残った、中の別のリポジトリ（サブモジュールなど） */
  submodulesLeft?: string[];
  /** 変更を持っていったとき、元の作業場所から外せず、両方にある新しいファイル */
  copiesLeft?: string[];
  /** ワークツリーを片付けたとき、コミットしていない変更を控えに入れた */
  backedUp?: boolean;
  /** ワークツリーを片付けたとき、消す直前に確かめたそのワークツリーのブランチ（ブランチから外れていれば null で、チャットが最後に作業したブランチを使う） */
  finishedBranch?: string | null;
  /** 元の作業場所で動いている内蔵ターミナル（予約で移したとき、区切りと知らせに書く） */
  running?: string[];
  /** 移した先で作業中のほかのチャットの数（予約で移したとき） */
  busy?: number;
  /** 先にこのチャットのワークツリーを片付けてから移した */
  afterFinish?: boolean;
  /** 元に選んだブランチ（名前）が消えていたので、予約したときのコミットから作った */
  baseGone?: string;
}

/** ほかのプロジェクトへ移すときの、移す先 */
export interface MoveInto {
  projectId: number;
  /** 親のないチャットを入れる、移す先のプロジェクトのグループ（null ならグループなし。子チャットはグループに入らない） */
  groupId: number | null;
  /** 移したのが人か AI か */
  by: Actor;
}

/** 1 件の移し方（into はほかのプロジェクトへ移すときだけ） */
export interface ChatMove {
  chatId: number;
  input: WorkplaceMoveInput;
  into?: MoveInto;
}

/** 用意の済んだ 1 件（まだ何も書いていない） */
interface PreparedMove {
  chat: Chat;
  input: WorkplaceMoveInput;
  into: MoveInto | null;
  from: WorkplaceRef;
  to: WorkplaceRef;
  conversation: PreparedConversation;
  /** 移したあとの起点: 区切りの直前の、最後まで終わった作業の終わり（セッションの ID は、写す前のもの） */
  point: ReturnType<typeof resumePointBefore>;
}

/** 書く間にすること（どれも同期だけ。confirm・along が投げれば 1 件も移さない） */
interface MoveWrites {
  /** 書く直前の、最後の確かめ */
  confirm?: () => void;
  /** 移すのと一緒に書くもの（移したあとの店の上で呼ぶ） */
  along?: () => void;
  /** 確定した直後・知らせる前に呼ぶもの（along で書いた値を持つメモリをそろえる） */
  committed?: () => void;
}

/**
 * チャットの作業場所を移し、移したあとのチャットを moves の順に返す。移す先がいまと同じものは、何もしない（区切りも置かない）。作業中かは呼ぶ側（move.ts の createMover）が確かめる。
 * 利用者・AI が移すときは、会話を新しいセッションに写せなければ移さずに 400（conversation.ts）
 */
export async function moveChats(deps: WorkplaceMoveDeps, moves: readonly ChatMove[], { confirm, along, committed }: MoveWrites = {}): Promise<Chat[]> {
  const { store, bus } = deps;
  const prepared: PreparedMove[] = [];
  for (const move of moves) {
    const ready = await prepareMove(deps, move);
    if (ready) prepared.push(ready);
  }
  const written = writeAndNotify({ db: store.db, bus }, () => {
    confirm?.();
    const done = prepared.map((move) => ({ move, ...writeMove(deps, move) }));
    along?.();
    return done;
  }, committed);
  for (const { move, eventId, replaced } of written) announceMove(deps, move, eventId, replaced?.announce);
  const moved = moves.map(({ chatId }) => store.chats.get(chatId)!);
  // 入れられなくても、使われなくなった会話として毎時の片付けが拾う
  for (const { replaced } of written) await replaced?.discardOld().catch(() => {});
  return moved;
}

/**
 * 新しいチャットの初めの作業場所を決める（まだ何も送っていないので、写す会話も、残す区切りもない。場所とブランチだけを書く）
 */
export async function placeChat({ store, bus, moved }: WorkplaceMoveDeps, chatId: number, worktreePath: string | null, { confirm, along, committed }: MoveWrites): Promise<void> {
  const chat = store.chats.get(chatId);
  const project = chat && store.projects.get(chat.project_id);
  if (!chat || !project) throw new NotFound("チャットが見つかりません");
  const from: WorkplaceRef = { project_id: project.id, worktree_path: chat.worktree_path, branch: chat.branch, dir: workdirOf(chat, project) };
  const branch = await branchAt(worktreePath ?? project.repo_path, null);
  confirm?.();
  writeAndNotify({ db: store.db, bus }, () => {
    store.chats.write(chatId, { worktree_path: worktreePath, branch });
    along?.();
  }, committed);
  notifySafely("workplace-move", () => store.chats.publish(store.chats.get(chatId)!));
  notifySafely("workplace-move", () => moved?.(chatId, from));
}

/** 作業フォルダのいまのブランチ（読めなければ控えのブランチ・null） */
async function branchAt(dir: string, fallback: string | null): Promise<string | null> {
  return (await currentBranch(dir)) || fallback;
}

/** 移す用意をする（移す先がいまと同じなら null） */
async function prepareMove(deps: WorkplaceMoveDeps, { chatId, input, into }: ChatMove): Promise<PreparedMove | null> {
  const { store } = deps;
  const chat = store.chats.get(chatId);
  if (!chat) throw new NotFound("チャットが見つかりません");
  const project = store.projects.get(chat.project_id);
  if (!project) throw new NotFound("プロジェクトが見つかりません");
  const target = into ? store.projects.get(into.projectId) : project;
  if (!target) throw new NotFound("移す先のプロジェクトが見つかりません");
  const fromDir = input.fromDir ?? workdirOf(chat, project);
  const toDir = input.worktreePath ?? target.repo_path;
  if (target.id === project.id && input.worktreePath === chat.worktree_path && fromDir === toDir) return null;

  const from: WorkplaceRef = { project_id: project.id, worktree_path: chat.worktree_path, branch: await branchAt(fromDir, chat.branch), dir: fromDir };
  const to: WorkplaceRef = { project_id: target.id, worktree_path: input.worktreePath, branch: await branchAt(toDir, null), dir: toDir };
  const conversation = await prepareConversation(deps, chat, fromDir, input.reason);
  // 記録を全部読むので、全員分をまとめて書く所では読まない（書く間はコアが止まる）
  return { chat, input, into: into ?? null, from, to, conversation, point: resumePointBefore(store.events.list(chatId)) };
}

/** 1 件を書く（呼ぶ側のトランザクションの中で呼ぶ）。確定したあとで使う、区切りの ID と、会話の乗り換えを知らせて古い記録を片付ける関数（写していなければ null）を返す */
function writeMove(deps: WorkplaceMoveDeps, { chat, input, into, from, to, conversation: { copied, handoff }, point }: PreparedMove): { eventId: number; replaced: ReturnType<typeof replaceSession> | null } {
  const { store } = deps;
  const crossed = to.project_id !== from.project_id;
  const replaced = copied ? replaceSession({ store, trash: deps.sessionTrash }, chat, copied, "作業場所を移す前") : null;
  // 入れるグループが、会話を写す間に消えていたら、グループなし（入れたあとに消えたのと同じ）
  const groupId = into && into.groupId !== null && chat.parent_chat_id === null && store.groups.get(into.groupId) ? into.groupId : null;
  store.chats.write(chat.id, {
    // 会話は続いても、別のプロジェクトの設定で自動圧縮の枠が変わりうる（次の作業で読み直す）
    ...(handoff ? { session_id: null, context_tokens: null, ...NO_CONTEXT_LIMITS } : crossed ? NO_COMPACT_MEASURE : {}),
    // 別のプロジェクトへ: グループ・手動の並び・ブランチは元のプロジェクトのものなので外す（移した先では、まだ並べていないチャットと同じ所に出る）
    ...(crossed ? { project_id: to.project_id, group_id: groupId, position: null } : {}),
    worktree_path: input.worktreePath,
    branch: crossed ? null : isManual(input.reason) ? to.branch : undefined, // 片付け・フォルダの付け替えは、最後に作業したブランチを残す
    // 片付けたときは片付けたワークツリーのブランチを印に残す（チップは本体のまま、説明に添える。次に送るまで）。ほかの移し方では印を外す
    finished_worktree_branch: input.reason === "worktree_finished" ? (input.finishedBranch ?? from.branch) : null,
  });
  // 起点の発言の ID は、写した新しいセッションでも同じ
  const pointSession = copied && point?.session_id === chat.session_id ? copied.sessionId : point?.session_id;
  const eventId = store.events.write(chat.id, {
    type: "workplace_moved",
    from,
    to,
    reason: input.reason,
    ...(input.carried ? { carried: true as const } : {}),
    ...(input.carriedFiles?.length ? { carried_files: input.carriedFiles } : {}),
    ...(input.carry ? { carry: input.carry } : {}),
    ...(input.carrySkipped ? { carry_skipped: input.carrySkipped } : {}),
    ...(input.baseGone === undefined ? {} : { base_gone: input.baseGone }),
    ...(input.submodulesLeft?.length ? { submodules_left: input.submodulesLeft } : {}),
    ...(input.copiesLeft?.length ? { copies_left: input.copiesLeft } : {}),
    ...(input.backedUp ? { backed_up: true as const } : {}),
    ...(input.running?.length ? { running: input.running } : {}),
    ...(input.busy ? { busy: input.busy } : {}),
    ...(input.afterFinish ? { after_finish: true as const } : {}),
    ...(point && pointSession ? { session_id: pointSession, message_id: point.message_id } : {}),
    ...(handoff ? { handoff_context: handoff.context, ...(handoff.created.length ? { handoff_attachments: handoff.created } : {}) } : {}),
  });
  return { eventId, replaced };
}

/** 移したことを画面と上の機能に知らせる（書き終えたあとに呼ぶ。知らせられなくても、移したことは取り消さない） */
function announceMove({ store, projectMoved, moved }: WorkplaceMoveDeps, { chat, into, from, to }: PreparedMove, eventId: number, announceSession?: () => void): void {
  const after = (fn: () => void) => notifySafely("workplace-move", fn);
  after(() => store.chats.publish(store.chats.get(chat.id)!));
  // 元のプロジェクトのもの（タスクとのつながり）は、それを持つ機能が外す
  if (into && to.project_id !== from.project_id) after(() => projectMoved?.({ chat: store.chats.get(chat.id)!, fromProjectId: from.project_id, by: into.by }));
  after(() => store.events.publish(chat.id, store.events.get(eventId)!));
  after(() => announceSession?.());
  after(() => moved?.(chat.id, from));
}
