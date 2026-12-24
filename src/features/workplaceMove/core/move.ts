// チャットの作業場所を移す。利用者・AI が移すときも、Kickoff が自動で変えるとき
// （ワークツリーを片付けた・別のプロジェクトへ移した・プロジェクトのフォルダを変えた）も同じここを通す:
// 会話を新しいセッションに写し（写せない AI は新しい会話にして会話の記録を引き継ぎの文に用意し）、古い会話記録をゴミ箱へ入れ、
// 作業場所とブランチを書き替え、区切り workplace_moved を置く
import { errorMessage } from "@shared/foundation/errors";
import type { Actor } from "@shared/foundation/actors";
import type { ChatEventDataOf, WorkplaceCarry, WorkplaceMoveReason, WorkplaceRef } from "@shared/chat/chatEvent";
import type { Attachment, Chat } from "@shared/chat/types";
import type { ProviderId } from "@shared/settings/types";
import { providerCan } from "@shared/ai/providers";
import { NO_COMPACT_MEASURE, NO_CONTEXT_LIMITS } from "@shared/chat/contextLimits";
import { workplaceMoveNote } from "@shared/workplaceMove/workplaceMoves";
import { moveTargetRefusal } from "@shared/projects/kinds";
import { prepareTranscriptHandoff, replaceSession, resumePointBefore, workdirOf, type ChatRunner, type SessionTrash, type ChatStoreDeps, type SessionCopyStores } from "@/features/chat/core/index";
import { currentBranch } from "@/foundation/core/workplace/reads";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import { notifySafely } from "@/foundation/core/db/common";
import { tx } from "@/foundation/core/db/tx";
import { KICKOFF_NOTICE_HEAD } from "@/foundation/core/aiTools/lateAnswer";
import type { AgentProvider } from "@/features/ai/core/index";
import { transcriptFilesOf, type UploadStore } from "@/features/attachments/core/index";

export interface WorkplaceMoveDeps {
  store: Pick<ChatStoreDeps, "chats" | "events" | "settings" | "projects" | "groups" | SessionCopyStores>;
  providers: Record<ProviderId, AgentProvider>;
  /** 写したあとの古い会話記録をゴミ箱へ入れる関数（ほかのチャット・ほかの Kickoff が使っていれば入れない） */
  sessionTrash?: SessionTrash;
  /** 新しい会話に渡す会話の記録の長文を置く添付の保存先（作業場所を移しても会話を続けられない AI のとき） */
  uploads: Pick<UploadStore, "save" | "resolve">;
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
  /** 別のプロジェクトへ移すときの、移す先のプロジェクト（省けばいまのプロジェクト） */
  projectId?: number;
  /** 別のプロジェクトへ移すのと一緒に入れる、移す先のプロジェクトのグループ（省く・null ならグループなし。そのプロジェクトのものかは、呼ぶ側が移す前に確かめる） */
  groupId?: number | null;
  reason: WorkplaceMoveReason;
  /** 移す前の作業フォルダ（プロジェクトのフォルダを変えたあとなど、いまの店の値から決まる場所が違うとき） */
  fromDir?: string;
  /** コミットしていない変更を持っていった */
  carried?: boolean;
  /** 持っていった変更がぶつかった・ステージが外れた（そのまま入ったなら null） */
  carry?: WorkplaceCarry | null;
  /** 変更を持っていったとき、元の作業場所に残った、中の別のリポジトリ（サブモジュールなど） */
  submodulesLeft?: string[];
  /** 変更を持っていったとき、元の作業場所から外せず、両方にある新しいファイル */
  copiesLeft?: string[];
  /** ワークツリーを片付けたとき、コミットしていない変更を控えに入れた */
  backedUp?: boolean;
  /** ワークツリーを片付けたとき、消す直前に確かめたそのワークツリーのブランチ（ブランチから外れていれば null で、チャットが最後に作業したブランチを使う） */
  finishedBranch?: string | null;
  /** 元の作業場所で動いている内蔵ターミナル（AI が移したとき、区切りと知らせに書く） */
  running?: string[];
  /** 移した先で作業中のほかのチャットの数（AI が移したとき） */
  busy?: number;
  /** 先にこのチャットのワークツリーを片付けてから移した */
  afterFinish?: boolean;
  /** 元に選んだブランチ（名前）が消えていたので、予約したときのコミットから作った */
  baseGone?: string;
  /** 移したのが人か AI か（AI の予約で移したら ai。省けば人。ほかのプロジェクトへ移したとき、上の機能が誰が移したかを残す） */
  by?: Actor;
  /**
   * 元のプロジェクトへ戻す（移せる先かを見ない）。ノートを動かすのに失敗して、先に移したチャットを戻すときだけ渡す
   * （元のプロジェクトがアーカイブしてあっても、ノートとチャットを別のプロジェクトに分けたままにしないため）
   */
  returning?: true;
}

/**
 * 移す前後の手順（利用者・AI が新しいワークツリーへ移すとき）: before = ワークツリーを作る・変更を持っていく（決まった作業場所などを返す）、
 * confirm = 用意のあと、会話を写し始める直前の最後の確かめ（投げれば移さない）、after = 移せたあとの片付け（持っていった変更の退避を消す・控えとして残す）、
 * undo = 移せなかったときに元へ戻す（before の途中で失敗したときも呼ぶ。どこまで進んだかは手順の側が覚える）。戻しきれなければ、利用者に伝える文を返す
 */
export interface WorkplaceMoveSteps {
  before?: () => Promise<Partial<WorkplaceMoveInput>>;
  confirm?: () => void;
  after?: () => Promise<void>;
  undo?: () => Promise<string | null>;
}

/** 利用者・AI が移すとき（写せなければ移さない）か、Kickoff が自動で変えるとき（作業場所はもうないので、写せなくても移す） */
const isManual = (reason: WorkplaceMoveReason) => reason === "user" || reason === "ai";

/** 作業フォルダのいまのブランチ（読めなければ控えのブランチ・null） */
async function branchAt(dir: string, fallback: string | null): Promise<string | null> {
  return (await currentBranch(dir)) || fallback;
}

/**
 * 作業場所を移す。移す先がいまと同じなら何もしない（区切りも置かない）。作業中かは呼ぶ側（createMover の move）が確かめる。
 * 利用者・AI が移すときは、会話を新しいセッションに写せなければ移さずに 400。写せないプロバイダー・まだ会話がないチャットは写さずに移す。
 * 移しても会話を続けられない AI（workplace_resume がない）は写さずに新しい会話にし、会話の記録を区切りに添える（restartHandoff）
 */
export async function moveChatWorkplace(deps: WorkplaceMoveDeps, chatId: number, input: WorkplaceMoveInput): Promise<Chat> {
  const { store } = deps;
  const chat = store.chats.get(chatId);
  if (!chat) throw new NotFound("チャットが見つかりません");
  const project = store.projects.get(chat.project_id);
  if (!project) throw new NotFound("プロジェクトが見つかりません");
  const target = input.projectId === undefined ? project : store.projects.get(input.projectId);
  if (!target) throw new NotFound("移す先のプロジェクトが見つかりません");
  const fromDir = input.fromDir ?? workdirOf(chat, project);
  const toDir = input.worktreePath ?? target.repo_path;
  if (target.id === chat.project_id && input.worktreePath === chat.worktree_path && fromDir === toDir) return chat;

  const from: WorkplaceRef = { project_id: chat.project_id, worktree_path: chat.worktree_path, branch: await branchAt(fromDir, chat.branch), dir: fromDir };
  const toBranch = await branchAt(toDir, null);
  const to: WorkplaceRef = { project_id: target.id, worktree_path: input.worktreePath, branch: toBranch, dir: toDir };

  const handoff = await carryConversation(deps, chat, fromDir, input.reason);

  // 移したあとの起点: 区切りの直前の、最後まで終わった作業の終わり（写したなら新しいセッションの同じ発言 ID）
  const point = resumePointBefore(store.events.list(chatId));
  const crossed = target.id !== chat.project_id;
  // 入れるグループが、会話を写す間に消えていたら、グループなし（入れたあとに消えたのと同じ）
  const groupId = input.groupId != null && store.groups.get(input.groupId) ? input.groupId : null;
  // 片付けたときは片付けたワークツリーのブランチを印に残す（チップは本体のまま、説明に添える。次に送るまで）。ほかの移し方では印を外す
  const finished = !crossed && input.reason === "worktree_finished" ? (input.finishedBranch ?? from.branch) : null;
  // チャットの行と区切りは 1 つのトランザクションで書く（途中で失敗すると、消したワークツリーをチャットが指したままになる）
  const eventId = tx(store.db, () => {
    store.chats.write(chatId, {
      // 会話は続いても、別のプロジェクトの設定で自動圧縮の枠が変わりうる（次の作業で読み直す）
      ...(handoff ? { session_id: null, context_tokens: null, ...NO_CONTEXT_LIMITS } : crossed ? NO_COMPACT_MEASURE : {}),
      // 別のプロジェクトへ: グループ・手動の並び・ブランチは元のプロジェクトのものなので外す（移した先では、まだ並べていないチャットと同じ所に出る）。
      // 移す先のグループは、プロジェクトと一緒に書く（別に書くと、断られたときにグループなしで残る）
      ...(crossed ? { project_id: target.id, group_id: groupId, position: null } : {}),
      worktree_path: input.worktreePath,
      branch: crossed ? (input.worktreePath === null ? null : toBranch) : isManual(input.reason) ? toBranch : undefined, // 片付け・フォルダの付け替えは、最後に作業したブランチを残す
      finished_worktree_branch: finished,
    });
    return store.events.write(chatId, {
      type: "workplace_moved",
      from,
      to,
      reason: input.reason,
      ...(input.carried ? { carried: true as const } : {}),
      ...(input.carry ? { carry: input.carry } : {}),
      ...(input.baseGone === undefined ? {} : { base_gone: input.baseGone }),
      ...(input.submodulesLeft?.length ? { submodules_left: input.submodulesLeft } : {}),
      ...(input.copiesLeft?.length ? { copies_left: input.copiesLeft } : {}),
      ...(input.backedUp ? { backed_up: true as const } : {}),
      ...(input.running?.length ? { running: input.running } : {}),
      ...(input.busy ? { busy: input.busy } : {}),
      ...(input.afterFinish ? { after_finish: true as const } : {}),
      ...(point?.session_id && point.message_id ? { session_id: point.session_id, message_id: point.message_id } : {}),
      ...(handoff ? { handoff_context: handoff.context, ...(handoff.created.length ? { handoff_attachments: handoff.created } : {}) } : {}),
    });
  });
  // ここから先は、何が失敗しても移したことを取り消さない（取り消すと、チャットが指しているワークツリーを消してしまう）
  const moved = store.chats.get(chatId)!;
  const after = (fn: () => void) => notifySafely("workplace-move", fn);
  after(() => store.chats.publish(moved));
  // 上の機能が持つ元のプロジェクトのもの（タスクとのつながり）も、プロジェクトが変わったところで外させる
  if (crossed) after(() => deps.projectMoved?.({ chat: moved, fromProjectId: chat.project_id, by: input.by ?? "user" }));
  after(() => store.events.publish(chatId, store.events.get(eventId)!));
  after(() => deps.moved?.(chatId, from));
  return store.chats.get(chatId) ?? moved;
}

/**
 * 会話を移した先へ持っていく。移しても会話を続けられない AI（続きの会話が元の作業フォルダのまま動く）は、新しい会話にして渡す会話の記録を返す。
 * ほかは会話を新しいセッションに写し（直近の区切りだけを写し、古い会話記録はゴミ箱へ入れる）、写せなければ利用者・AI が移すときは移さずに 400
 * （会話が AI の側にもうないときは、新しい会話にして記録を引き継ぐ）
 */
async function carryConversation(deps: WorkplaceMoveDeps, chat: Chat, fromDir: string, reason: WorkplaceMoveReason): Promise<{ context: string; created: Attachment[] } | null> {
  const old = chat.session_id;
  if (!old) return null;
  if (!providerCan(chat.provider, "workplace_resume")) return restartHandoff(deps, chat.id, isManual(reason));
  const copyForMove = deps.providers[chat.provider].sessions?.copyForMove;
  if (!copyForMove) return null;
  let copied: { sessionId: string; previousFile: string } | null = null;
  let failure: string | null = null;
  try {
    copied = await copyForMove(old, fromDir);
    if (!copied) failure = "会話記録が見つかりません";
  } catch (e) {
    failure = errorMessage(e);
  }
  if (copied) await replaceSession({ store: deps.store, trash: deps.sessionTrash }, chat, copied, "作業場所を移す前").catch(() => {});
  // 会話が AI の側にもうないことは移さない理由にせず、記録で引き継ぐ（自動で変えるときは写さずに移し、次に送ったときに chat の missingSession が引き継ぐ）
  else if (isManual(reason) && (await deps.providers[chat.provider].sessionExists?.(old, [fromDir])) === false) return restartHandoff(deps, chat.id, true);
  else if (isManual(reason)) throw new Invalid(`会話を新しいセッションに写せなかったので、作業場所を移しませんでした（${failure}）`);
  return null;
}

/**
 * 新しい会話に渡す会話の記録（AI を替えて続けると同じ chat の prepareTranscriptHandoff。長ければ全文を添付の置き場に置く）。用意できなければ、利用者・AI が移すときは移さずに 400、
 * 自動で変えるとき（元の作業場所はもうない）は記録の読み方だけを案内する（元の会話は元の作業フォルダでしか続かないので、続けない）
 */
async function restartHandoff(deps: WorkplaceMoveDeps, chatId: number, manual: boolean): Promise<{ context: string; created: Attachment[] }> {
  const lead = "作業場所を移したので、新しい会話で続けます。";
  try {
    const prepared = await prepareTranscriptHandoff({ files: transcriptFilesOf(deps.uploads), events: deps.store.events }, chatId, deps.store.events.list(chatId));
    return { context: `${lead}${prepared.context}`, created: prepared.created };
  } catch (e) {
    if (manual) throw new Invalid(`新しい会話に渡す会話の記録を用意できなかったので、作業場所を移しませんでした（${errorMessage(e)}）`);
    return { context: `${lead}以前の会話の記録を用意できませんでした（${errorMessage(e)}）。必要なら kickoff_chat の read_chat でチャット ${chatId} の記録を確認してください。`, created: [] };
  }
}

/** 移したあと最初の実行の指示に添える、移動の知らせ（まだ知らせていない区切りがなければ null） */
export function workplaceMoveContext(pending: ChatEventDataOf<"workplace_moved"> | null): string | null {
  return pending ? `${KICKOFF_NOTICE_HEAD}\n${workplaceMoveNote(pending)}` : null;
}

/**
 * チャットの作業場所を移す関数（作業場所が変わる道はすべてここを通す）。利用者・AI が移すときは作業中なら 409。
 * ほかのプロジェクトへ移すとき、移せない先（@shared/projects/kinds の isMoveTargetProject でないもの）は、どの理由で移すときも 409（元へ戻す returning を除く）。
 * 移している間（会話を写す間）も作業中として数え（chat の withIdleChat。送る準備 move_workplace）、その間の「いま」は預かって、
 * 利用者が移したなら済んでから送る（子孫ごとほかのプロジェクトへ移すときは、全員をまとめて数えている呼ぶ側の withIdleChats が送る）。
 * 止まったあとの再開を待っていたら、待つのをやめる（再開の指示を移した先で送らない。止めた送信待ちは止めたまま）
 */
export function createMover(deps: WorkplaceMoveDeps & { runner: Pick<ChatRunner, "withIdleChat" | "enterWorkplace"> }) {
  const { runner } = deps;
  return async (chatId: number, input: WorkplaceMoveInput, steps?: WorkplaceMoveSteps): Promise<Chat> => {
    // 移せない先（アーカイブしたプロジェクト）は、作業中に数える前に断る（withIdleChat は中身より前に止まったあとの再開の待ちを消し、
    // そのあと会話を写し始めるので、何も変えないうちに。呼ぶ所ごとに確かめると、呼ぶ所が増えたときに確かめ忘れが起こるため、ここ 1 か所で）
    refuseClosedProject(deps.store, chatId, input);
    // 片付け中のワークツリーへは移せない。これも withIdleChat より前に見る（同じ理由）。会話を写す間に、移す先を片付けられないようにも効く
    let leftover: string | null = null;
    const moving = runner.enterWorkplace(input.worktreePath, () =>
      // AI の予約は作業の終わりに移す（作業中として数えたまま呼ぶ）ので、確かめるのは利用者が移すときだけ
      runner.withIdleChat(
        chatId,
        "move_workplace",
        "作業場所の変更",
        async ({ undo }) => {
          // 移す前の用意（新しいワークツリーを作る・変更を持っていく）も作業中として数える間に行い、移せなければ元に戻す
          undo.add(async () => {
            leftover = (await steps?.undo?.()) ?? null;
            // AI の予約を取り消したときはエラーが画面に出ないので、会話にも残す
            if (leftover) deps.store.events.add(chatId, { type: "notice", message: leftover });
          });
          const prepared = { ...input, ...(await steps?.before?.()) };
          steps?.confirm?.();
          const chat = await moveChatWorkplace(deps, chatId, prepared);
          // 移し終えているので、片付けに失敗しても元へは戻さない
          await steps?.after?.().catch((e: unknown) => console.warn("[workplace-move] 移したあとの片付けに失敗しました", e));
          return chat;
        },
        { check: input.reason === "user", forgetRecovery: true, next: () => (input.reason === "user" ? "deliver" : undefined) },
      ),
    );
    return moving.catch((e: unknown) => {
      if (leftover === null || input.reason !== "user") throw e;
      throw new Invalid(`${errorMessage(e)}。${leftover}`);
    });
  };
}

/** ほかのプロジェクトへ移すとき、移す先が移せない先なら Conflict で断る（同じプロジェクトの中・元のプロジェクトへ戻すときは見ない。ない先は moveChatWorkplace が断る） */
function refuseClosedProject(store: WorkplaceMoveDeps["store"], chatId: number, input: WorkplaceMoveInput) {
  if (input.projectId === undefined || input.returning) return;
  if (store.chats.get(chatId)?.project_id === input.projectId) return;
  const target = store.projects.get(input.projectId);
  const refusal = target ? moveTargetRefusal(target) : null;
  if (refusal !== null) throw new Conflict(refusal);
}
