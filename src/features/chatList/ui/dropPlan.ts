import { CHILD_CHAT_LINK_NOTE, CHILD_CHAT_UNLINK_NOTE, FILE_CHAT_NOTE } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import { ancestors } from "@shared/foundation/tree";
import { topmostChats } from "@/features/chat/ui";

// ドラッグで運んだチャット（1 件か、選んでいた複数）を落とし先がどう扱うかの判断（純粋。サイドバー・ボードの落とし先と下の欄の「移動」で共通）

/** 判断に使うチャットの項目 */
export type DropChat = Pick<Chat, "id" | "project_id" | "parent_chat_id" | "archived_at" | "group_id" | "status">;

/** 2 つ以上のプロジェクトのチャットを運んでいるとき（ドラッグではどこにも落とせない。下の欄のまとめての操作はできる） */
export const MIXED_PROJECTS_REASON = "違うプロジェクトのチャットが混ざっています";

/** 親を選ばずに子チャットだけを、ほかのプロジェクトへ運んだとき（親を置いたまま移さない。親を選べば一緒に移る） */
export const CHILD_TO_PROJECT_REASON = "子チャットだけをほかのプロジェクトへは移せません（親を選べば一緒に移ります）";

/** 子チャットを受けない落とし先（ボードのグループの列・レーン）へ運んだとき */
const CHILD_NOT_HERE_REASON = "子チャットはここへは移せません";

/** ほかのプロジェクトのチャットを受けない落とし先（ボードのグループのレーン）へ運んだとき */
const FOREIGN_NOT_HERE_REASON = "ほかのプロジェクトのチャットはここへは移せません";

/** ほかのプロジェクトの下書きを、グループへ運んだとき */
export const DRAFT_NOT_HERE_REASON = "ほかのプロジェクトの下書きはここへは移せません";

/**
 * 落とし先の判断: pass = 受けず外側の落とし先へ渡す / ignore = 受けない（外側へも渡さない）/ blocked = 落とせない（赤い枠とカーソルの横の理由）/
 * ok = 落とせる（plan が扱うもの。note は除いたものの知らせで、ドラッグ中からカーソルの横に出す。除いたものがなければ null）
 */
export type DropVerdict<P> = { kind: "pass" } | { kind: "ignore" } | { kind: "blocked"; reason: string } | { kind: "ok"; plan: P; note: string | null };

/** 判断に要る外の値（画面では読み込んだ一覧から引く） */
export interface DropLookup<T> {
  /** 親の ID（親のないチャット・分からなければ null。選んでいない途中の先祖もたどる） */
  parentOf: (id: number) => number | null;
  /** 作業中のため、ほかのプロジェクトへ移せない・アーカイブできない理由（子孫も見る。できるなら null） */
  busyReason: (chat: T, action: "移動" | "アーカイブ") => string | null;
  /** 作業中のため、親から外せない理由（外せるなら null） */
  detachReason: (chat: T) => string | null;
  /** チャットを移せない先のプロジェクトの理由（@shared/projects/kinds の moveTargetRefusal。移せる・一覧にまだないなら null で、コアが断る） */
  projectRefusal: (projectId: number) => string | null;
}

/** 除いたもの（label は件数の前に付ける言葉、reason はそれだけを運んだときに出す理由） */
interface Skip {
  label: string;
  reason: string;
}

/** 除いたものの言い方（not = 落とせて残りを扱うときの知らせ / cannot = 全部を除いて落とせないとき） */
const MOVE_WORDS = { not: "移しません", cannot: "移せません" };
const ARCHIVE_WORDS = { not: "アーカイブしません", cannot: "アーカイブできません" };

/** 除いたものを言葉ごとに数える（「作業中の 2 件・子チャットの 1 件」。最初に出た順） */
function skipCounts(skips: readonly Skip[]): string {
  const counts = new Map<string, number>();
  for (const s of skips) counts.set(s.label, (counts.get(s.label) ?? 0) + 1);
  return [...counts].map(([label, n]) => `${label} ${n} 件`).join("・");
}

/** 扱うものがなければ、除いたものがあるときは落とせない（1 件ならその理由）。あれば落とせて、除いたものを知らせる */
function verdictOf<P>(plan: P, nothing: boolean, skips: readonly Skip[], words: typeof MOVE_WORDS, whenNothing: DropVerdict<P> = { kind: "ok", plan, note: null }): DropVerdict<P> {
  if (nothing && skips.length > 0) return { kind: "blocked", reason: skips.length === 1 ? skips[0].reason : `${skipCounts(skips)}は${words.cannot}` };
  if (nothing) return whenNothing;
  return { kind: "ok", plan, note: skips.length > 0 ? `${skipCounts(skips)}は${words.not}` : null };
}

/** 運んだものが 2 つ以上のプロジェクトにまたがるか */
const mixedProjects = (chats: readonly DropChat[]) => new Set(chats.map((c) => c.project_id)).size > 1;

/**
 * そのプロジェクトのチャットだけを扱う落とし先（アーカイブ・戻す・タスク）の初めの判断: 何も運んでいなければ ignore・混ざっていれば落とせない・
 * ほかのプロジェクトのチャットなら pass（外側のプロジェクトのまとまりへ）。そのプロジェクトのチャットなら null（落とし先ごとに決める）
 */
function sameProjectOnly(dragged: readonly DropChat[], projectId: number): DropVerdict<never> | null {
  if (dragged.length === 0) return { kind: "ignore" };
  if (mixedProjects(dragged)) return { kind: "blocked", reason: MIXED_PROJECTS_REASON };
  return dragged[0].project_id !== projectId ? { kind: "pass" } : null;
}

/** 作業中のものを除く（除いたら skips に足して true） */
function skippedBusy(reason: string | null, label: string, skips: Skip[]): boolean {
  if (reason === null) return false;
  skips.push({ label, reason });
  return true;
}

/**
 * 作業中で扱えないもの（reasonOf が理由を返すもの）を除いた残り（ほかの判断と同じ言い方で知らせる。サイドバーの行へまとめて重ねて子にするときも）。
 * 全部を除けば落とせない（1 件ならその理由）
 */
export function skipBusy<T>(list: readonly T[], reasonOf: (chat: T) => string | null): DropVerdict<T[]> {
  const chats: T[] = [];
  const skips: Skip[] = [];
  for (const c of list) if (!skippedBusy(reasonOf(c), "作業中の", skips)) chats.push(c);
  return verdictOf(chats, chats.length === 0, skips, MOVE_WORDS);
}

/**
 * ほかのプロジェクトへ落としたとき（プロジェクトのまとまり・丸・共通の枠・そのプロジェクトのグループ）: 移すもの。
 * 先祖と一緒に運んだ子チャットは先祖についていくので除き、子チャットだけ・作業中（子孫も）のものは除いて知らせる。
 * 同じプロジェクトのチャットは ignore（中の落とし先に任せる）。移せない先（アーカイブしたプロジェクト）へは落とせない（その理由）
 */
export function planProjectMove<T extends DropChat>(dragged: readonly T[], projectId: number, lookup: DropLookup<T>): DropVerdict<T[]> {
  if (dragged.length === 0) return { kind: "ignore" };
  if (mixedProjects(dragged)) return { kind: "blocked", reason: MIXED_PROJECTS_REASON };
  if (dragged[0].project_id === projectId) return { kind: "ignore" };
  const refusal = lookup.projectRefusal(projectId);
  if (refusal !== null) return { kind: "blocked", reason: refusal };
  const chats: T[] = [];
  const skips: Skip[] = [];
  for (const c of topmostChats(dragged, lookup.parentOf)) {
    if (c.parent_chat_id !== null) skips.push({ label: "子チャットの", reason: CHILD_TO_PROJECT_REASON });
    else if (!skippedBusy(lookup.busyReason(c, "移動"), "作業中の", skips)) chats.push(c);
  }
  return verdictOf(chats, chats.length === 0, skips, MOVE_WORDS);
}

/** 「アーカイブ済み」へ落としたときに扱うもの（archive = アーカイブする（グループが違えば、一緒に移す） / regroup = もうアーカイブ済みで、グループだけ移す） */
export interface ArchivePlan<T> {
  archive: T[];
  regroup: T[];
}

/**
 * 「アーカイブ済み」へ落としたとき: アーカイブしていないものはアーカイブする（作業中（子孫も）のものは除いて知らせる。先祖と一緒に運んだ子チャットは、
 * 先祖と一緒にしまうので除く）。もうアーカイブ済みのものは、groupId（まとまりの中の「アーカイブ済み」のグループ。null = グループなし / undefined = 変えない）が
 * 違う親のないチャットだけ、グループを移す。ほかのプロジェクトのチャットは pass（外側のプロジェクトのまとまりへ）
 */
export function planArchiveDrop<T extends DropChat>(dragged: readonly T[], { projectId, groupId }: { projectId: number; groupId?: number | null }, lookup: DropLookup<T>): DropVerdict<ArchivePlan<T>> {
  const first = sameProjectOnly(dragged, projectId);
  if (first) return first;
  const plan: ArchivePlan<T> = { archive: [], regroup: [] };
  const skips: Skip[] = [];
  // 先祖を除くのは、アーカイブしていないものの中で見る（アーカイブ済みの親の下の、まだアーカイブしていない子は、自分でしまう）
  for (const c of topmostChats(dragged.filter((c) => !c.archived_at), lookup.parentOf)) if (!skippedBusy(lookup.busyReason(c, "アーカイブ"), "作業中の", skips)) plan.archive.push(c);
  if (groupId !== undefined) plan.regroup.push(...dragged.filter((c) => c.archived_at && c.parent_chat_id === null && c.group_id !== groupId));
  return verdictOf(plan, plan.archive.length + plan.regroup.length === 0, skips, ARCHIVE_WORDS, { kind: "ignore" });
}

/**
 * アーカイブ済みを戻す所（グループの見出しを出していないときの一覧）へ落としたとき: 戻すもの（アーカイブ済みのものすべて。子チャットだけを先にしまっていた
 * ものは親を戻しても戻らないので、先祖と一緒に選んだものも送る。作業中でも戻せる）。ほかのプロジェクトのチャットは pass
 */
export function planRestoreDrop<T extends DropChat>(dragged: readonly T[], projectId: number): DropVerdict<T[]> {
  const first = sameProjectOnly(dragged, projectId);
  if (first) return first;
  const chats = dragged.filter((c) => c.archived_at);
  return chats.length === 0 ? { kind: "ignore" } : { kind: "ok", plan: chats, note: null };
}

/**
 * グループ（とグループなし）へ落としたときに扱うもの（move = グループを移す / restore = アーカイブから戻して入れる / detach = 親から外して入れる /
 * foreign = ほかのプロジェクトから移して入れる）。アーカイブ済みの子チャットは、外して戻すので restore と detach の両方にある
 * （ほかのプロジェクトのアーカイブ済みは、移して戻すので restore と foreign の両方）。restore だけにある子チャットは、先祖についていくもの（戻すだけで、グループには入れない）
 */
export interface GroupDropPlan<T> {
  move: T[];
  restore: T[];
  detach: T[];
  foreign: T[];
}

/** グループへの落とし先が受けるもの（ないものは、全部がそれなら外側へ渡し、混ざっていれば除いて知らせる） */
export interface GroupDropHandles {
  archived: boolean;
  foreign: boolean;
  child: boolean;
}

/** planGroupDrop が受けずに外側へ渡すもの（pass）の、落とせない理由（ほかのウィンドウから運んだときのように、渡しても受ける落とし先がないとき） */
export const notHereReason = (dragged: readonly DropChat[], projectId: number): string => (dragged.some((c) => c.project_id !== projectId) ? FOREIGN_NOT_HERE_REASON : CHILD_NOT_HERE_REASON);

/** 扱うものの数（外して戻すものは 1 件） */
export const groupPlanSize = (plan: GroupDropPlan<unknown>): number => new Set([...plan.move, ...plan.restore, ...plan.detach, ...plan.foreign]).size;

/** ids のチャットか、それについていくもの（先祖が ids にあるもの）か */
const isWithin = (id: number, ids: ReadonlySet<number>, parentOf: DropLookup<unknown>["parentOf"]): boolean => [id, ...ancestors(id, (i) => parentOf(i) ?? undefined)].some((i) => ids.has(i));

/** 計画から left のチャットと、それについていくものを除く（外側の落とし先が受けない・断ったもの。グループだけが変わった形を残さない） */
export function leaveOut<T extends { id: number }>(plan: GroupDropPlan<T>, left: ReadonlySet<number>, parentOf: DropLookup<T>["parentOf"]): GroupDropPlan<T> {
  const rest = (chats: readonly T[]) => chats.filter((c) => !isWithin(c.id, left, parentOf));
  return { move: rest(plan.move), restore: rest(plan.restore), detach: rest(plan.detach), foreign: rest(plan.foreign) };
}

/**
 * グループ（とグループなし。groupId は null）へ落としたとき（サイドバーのグループ・ボードのグループの列とレーン・下の欄の「移動」）。
 * グループへ移す・アーカイブから戻すのは作業中でもできるので、すべて扱う。先祖と一緒に運んだ子チャットは先祖についていくので除き、
 * 子チャットだけのものは親から外して入れる（作業中のものは外せないので除いて知らせる）。アーカイブ済みは戻して入れる（handles.archived がなければ、
 * アーカイブ済みのままグループだけ移す）。戻すのは、先祖についていくものも（子チャットだけを先にしまっていたら、先祖を戻しても戻らない。planRestoreDrop と同じ）。
 * ほかのプロジェクトのチャットはそのプロジェクトへ移して入れる（planProjectMove と同じく除き、アーカイブ済みは同じように戻す）。もうそのグループにあるものは何もしない。
 * 知らないチャットしかない（ほかのウィンドウから運んだ）ときは、落とせるが何もしない
 */
export function planGroupDrop<T extends DropChat>(
  dragged: readonly T[],
  { projectId, groupId, handles }: { projectId: number; groupId: number | null; handles: GroupDropHandles },
  lookup: DropLookup<T>,
): DropVerdict<GroupDropPlan<T>> {
  const plan: GroupDropPlan<T> = { move: [], restore: [], detach: [], foreign: [] };
  if (dragged.length === 0) return { kind: "ok", plan, note: null };
  if (mixedProjects(dragged)) return { kind: "blocked", reason: MIXED_PROJECTS_REASON };
  if (dragged[0].project_id !== projectId) {
    if (!handles.foreign) return { kind: "pass" };
    const moved = planProjectMove(dragged, projectId, lookup);
    if (moved.kind !== "ok") return moved;
    const going = new Set(moved.plan.map((c) => c.id));
    return { ...moved, plan: { ...plan, foreign: moved.plan, restore: handles.archived ? dragged.filter((c) => c.archived_at && isWithin(c.id, going, lookup.parentOf)) : [] } };
  }
  const top = topmostChats(dragged, lookup.parentOf);
  if (!handles.child && top.every((c) => c.parent_chat_id !== null)) return { kind: "pass" };
  const skips: Skip[] = [];
  // 除いたもの（それについていくものも、アーカイブ済みのまま残す）
  const left = new Set<number>();
  for (const c of top) {
    if (c.parent_chat_id === null) {
      if (c.group_id !== groupId && !(c.archived_at && handles.archived)) plan.move.push(c);
    } else if (!handles.child) {
      skips.push({ label: "子チャットの", reason: CHILD_NOT_HERE_REASON });
      left.add(c.id);
    } else if (skippedBusy(lookup.detachReason(c), "作業中の子チャットの", skips)) left.add(c.id);
    else plan.detach.push(c);
  }
  if (handles.archived) plan.restore = dragged.filter((c) => c.archived_at && !isWithin(c.id, left, lookup.parentOf));
  return verdictOf(plan, groupPlanSize(plan) === 0, skips, MOVE_WORDS);
}

/** タスクのまとまりへ落としたときに扱うもの（link = つなぐ・つなぎ替える（relink はそのうちほかのタスクにつながっているものの数）/ unlink = 外す。どちらも親のないチャットだけ） */
export interface TaskDropPlan<T> {
  link: T[];
  relink: number;
  unlink: T[];
}

/** 判断に使う項目（つないだタスクも見る） */
export type TaskDropChat = DropChat & Pick<Chat, "task">;

/** アーカイブ済みのチャットはつながない（右クリックの「タスクにつなぐ…」も出さない） */
const ARCHIVED_LINK_REASON = "アーカイブ済みのチャットはタスクにつなげません";
const LINK_WORDS = { not: "つなぎません", cannot: "つなげません" };
const UNLINK_WORDS = { not: "外しません", cannot: "外せません" };

/**
 * タスクのまとまり（サイドバーのタスク別の見出し・ボードのタスクのレーン・タブのまとまり）へ落としたとき（task が null = タスクなしなら外す）。
 * もうそのまとまりにあるものは何もしない。子チャットは親と同じタスクになるので、先祖と一緒に運んだものは除き（先祖をつなぐ・外せば同じになる）、
 * 子チャットだけのものはつなぐ・外すを断って知らせる（親から外してから）。つなぐ: アーカイブ済みは除いて知らせ、ほかのタスクにつながっているもの
 * （ファイルのチャットも）はつなぎ替える（relink に数え、確かめは扱う側）。外す: タスクのフォルダの中のファイルのチャットは外せないので除いて知らせる。
 * チャットそのものは変えないので、作業中でもできる。ほかのプロジェクトのチャットは pass（外側のプロジェクトのまとまりへ）。
 * アーカイブ済みのものを、もう入っているまとまりへ落としただけ（つなぐ・外すもの・除いたものがない）なら pass（外側のアーカイブから戻す落とし先へ）
 */
export function planTaskDrop<T extends TaskDropChat>(
  dragged: readonly T[],
  { projectId, task }: { projectId: number; task: { number: number } | null },
  lookup: Pick<DropLookup<T>, "parentOf">,
): DropVerdict<TaskDropPlan<T>> {
  const first = sameProjectOnly(dragged, projectId);
  if (first) return first;
  const plan: TaskDropPlan<T> = { link: [], relink: 0, unlink: [] };
  const skips: Skip[] = [];
  for (const c of topmostChats(dragged, lookup.parentOf)) {
    if (task === null ? c.task === null : c.task?.number === task.number) continue;
    if (c.parent_chat_id !== null) skips.push({ label: "子チャットの", reason: task === null ? CHILD_CHAT_UNLINK_NOTE : CHILD_CHAT_LINK_NOTE });
    else if (task === null) {
      if (c.task?.link === "file") skips.push({ label: "ファイルのチャットの", reason: FILE_CHAT_NOTE });
      else plan.unlink.push(c);
    } else if (c.archived_at) skips.push({ label: "アーカイブ済みの", reason: ARCHIVED_LINK_REASON });
    else {
      plan.link.push(c);
      if (c.task) plan.relink += 1;
    }
  }
  const nothing = plan.link.length + plan.unlink.length === 0;
  if (nothing && skips.length === 0 && dragged.some((c) => c.archived_at)) return { kind: "pass" };
  return verdictOf(plan, nothing, skips, task === null ? UNLINK_WORDS : LINK_WORDS);
}

/**
 * 下書きをグループへ落とせるか: 同じプロジェクトのものだけ（ほかのプロジェクトのグループに入れたまま送ると、作るときに断られるため）。
 * draftProjectId は下書きのプロジェクト（分からなければ undefined。ほかのウィンドウから運んでいる間は読めないので受けておき、落としたときに読んで確かめる）
 */
export const acceptsDraftDrop = (draftProjectId: number | undefined, projectId: number): boolean => draftProjectId === undefined || draftProjectId === projectId;
