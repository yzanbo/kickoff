// 起動したときの再開の確かめ（前回の終了で、作業の途中で止まった・自動で送るまま送信待ちが残ったチャット。答えるまでコアは続けず・送らない）。
// アプリを開いたときに 1 回読み、答えた・送信待ちが変わった・チャットを消したはサーバーの知らせで直す。確かめを待つチャットが増えたら読み直す
import { isBusyPhase, type RestartResume } from "@shared/chat/chatLive";
import type { ServerEvent } from "@/foundation/ui/api/events";
import { createCell, useCell, type ReduceTable } from "@/foundation/ui/store";
import { queueApi } from "@/features/queue/ui/api";
import { createStore } from "@/foundation/ui/store/createStore";
import type { Store } from "@/foundation/ui/store/storeTypes";
import { useStore } from "@/foundation/ui/store/useStore";

const NONE: RestartResume[] = Object.freeze([]) as unknown as RestartResume[];

/**
 * 知らせで一覧を直す（答えた・聞くことがなくなった・チャットを消したら外し、送信待ちを聞かなくなったら送信待ちを外し、
 * 送信待ちが変わったら中身を直す。関係なければ同じ一覧）
 */
export const reduceRestartResumes: ReduceTable<RestartResume[]> = {
  chat_deleted: (list, event) => (list.some((r) => r.chat_id === event.id) ? list.filter((r) => r.chat_id !== event.id) : list),
  chat_live: applyChatLive,
};

function applyChatLive(list: RestartResume[], event: ServerEvent<"chat_live">): RestartResume[] {
  const index = list.findIndex((r) => r.chat_id === event.chat_id);
  if (index < 0) return list;
  const { restart_resume: resume, queue, phase } = event.live;
  const queued = resume !== null && resume.queued && queue.messages.length > 0;
  const reserved = resume?.reserved === true;
  const listed = queued || reserved;
  if (!resume || (!listed && !resume.interrupted)) return list.filter((r) => r.chat_id !== event.chat_id);
  const prev = list[index];
  const { waiting, handoff_held, workplace_held } = queue;
  const next = { interrupted: resume.interrupted, queued, reserved, messages: listed ? queue.messages : [], stops: listed ? queue.stops : [], queue: { waiting, handoff_held, workplace_held }, working: isBusyPhase(phase) };
  const sameWait = prev.queue.waiting === waiting && prev.queue.handoff_held === handoff_held && prev.queue.workplace_held === workplace_held && prev.working === next.working;
  if (sameWait && prev.interrupted === next.interrupted && prev.queued === next.queued && prev.reserved === next.reserved && (listed ? prev.messages === queue.messages && prev.stops === queue.stops : prev.messages.length === 0)) return list;
  return list.map((r, i) => (i === index ? { ...r, ...next } : r));
}

/**
 * 確かめのダイアログを自動で開くか（ウィンドウごと）。shown は前に見せた一覧のチャット。まだ見せていないチャットが届いたら開く
 * （起動のときと、コアのプロセスを作り直したあとに新しく止まったチャットが届いたとき）。
 * 返す shown はいまの一覧のチャットだけにする（答えて一覧から外れたチャットが、あとでまた止まったときも開く）
 */
export function autoOpenRestartResumes(shown: ReadonlySet<number>, list: readonly RestartResume[]): { open: boolean; shown: ReadonlySet<number> } {
  return { open: list.some((r) => !shown.has(r.chat_id)), shown: new Set(list.map((r) => r.chat_id)) };
}

export const restartResumesStore: Store<RestartResume[]> = createStore<RestartResume[]>({
  load: () => queueApi("GET /api/restart-resumes"),
  reduce: reduceRestartResumes,
  // 終えるのをやめて開き直すと、起動したあとにも増える
  reloadOn: { chat_live: (e) => e.live.restart_resume !== null && !(restartResumesStore.get().data ?? NONE).some((r) => r.chat_id === e.chat_id) },
});

/** 起動したときの再開の確かめを待っているチャット（届くまでは空） */
export const useRestartResumes = (): RestartResume[] => useStore(restartResumesStore).data ?? NONE;

const dialogOpen = createCell(false);
/** 確かめのダイアログを開いているか（メインのウィンドウの RestartResumeHost が描く。自動で開く・ステータスバーのボタンが開く） */
export const restartResumeDialog = {
  open: () => dialogOpen.set(true),
  close: () => dialogOpen.set(false),
  useOpen: () => useCell(dialogOpen),
};
