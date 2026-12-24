// 下書きが指しているもの（作成先のグループ・つなぐタスク）の片付け。下書きは再起動しても残すので、指しているものを消したあとも、
// もうない ID を持ち続け、送るとコアに「見つかりません」と断られる
import { onServerOpen } from "@/foundation/ui/api/events";
import { patchNewChatDraft, readNewChatDrafts } from "./newChatDrafts";
import type { NewChatDraft } from "./storedDrafts";

/** 下書きが指すものの種類 */
interface DraftLink {
  /** 下書きが指している ID（指していなければ undefined） */
  idOf(draft: NewChatDraft): number | undefined;
  /** 外すときに消す項目 */
  cleared: Partial<Omit<NewChatDraft, "key" | "projectId">>;
  /** そのプロジェクトに、いまあるものの ID（読めなければ投げる） */
  load(projectId: number): Promise<readonly number[]>;
  /** 消した知らせを受ける（外したものの ID で leave を呼ぶ。返り値でやめる） */
  onDeleted(leave: (projectId: number, id: number) => void): () => void;
}

/**
 * 指しているものが消えたら、下書きから外す（やめるときは返り値を呼ぶ。下書きは全ウィンドウで共有なので、メインのウィンドウだけで使う）。
 * 消した知らせで外し、起動する前・切れている間に消えたものは知らせが届かないので、つながったときに一覧で確かめる。
 * 一覧を読むのは、指している下書きのあるプロジェクトだけ。読めなければ、ないとは言えないので外さない（次につながったときにまた確かめる）
 */
export function watchDraftLinks({ idOf, cleared, load, onDeleted }: DraftLink): () => void {
  const leave = (projectId: number, id: number): void => {
    for (const d of readNewChatDrafts()) if (d.projectId === projectId && idOf(d) === id) patchNewChatDraft(d.key, cleared);
  };
  const leaveGone = async (): Promise<void> => {
    const used = new Map<number, Set<number>>();
    for (const d of readNewChatDrafts()) {
      const id = idOf(d);
      if (id !== undefined) used.set(d.projectId, (used.get(d.projectId) ?? new Set()).add(id));
    }
    await Promise.all(
      [...used].map(async ([projectId, ids]) => {
        const alive = await load(projectId).catch(() => null);
        // 見るのは、一覧を頼む前に控えたものだけ（読んでいる間に作ったものは、この一覧にない）
        if (alive) for (const id of ids) if (!alive.includes(id)) leave(projectId, id);
      }),
    );
  };
  const offDeleted = onDeleted(leave);
  const offOpen = onServerOpen(() => void leaveGone());
  return () => {
    offDeleted();
    offOpen();
  };
}
