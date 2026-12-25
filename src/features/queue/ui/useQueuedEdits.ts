import { useEffect, useEffectEvent, useLayoutEffect, useState, type RefObject } from "react";
import type { Attachment, QueuedMessage } from "@shared/chat/types";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { observeSize } from "@/foundation/ui/hooks/useSizeObserver";
import { isQueueAction } from "@shared/chat/queueActions";
import { chatQueueApi, useKeepAliveWhile } from "@/features/chat/ui";
import { useEditHold } from "@/features/composer/ui";
import type { QueueController } from "./queueController";
import { storage } from "./storage";
import { keepKeys } from "@shared/foundation/record";
import type { QueuedDraft, QueuedEdits } from "./storedQueuedEdits";
import { writeQueuedEdits } from "./queuedEditDrafts";

/**
 * 送信待ちの書き直す欄の状態と操作。いくつでも同時に開ける（指示ごとに書いている途中の文を持ち、保存・やめるはその 1 件だけを閉じる）。
 * 送った・消したなどで列から消えた指示の欄は閉じる。書き直しはチャットごとに残し（画面を替える・開き直すでも、欄を開いたまま直した文で戻る）、
 * 保存した・やめた・たたんだ・列から消えたら消す。
 * 開いている欄の指示はコアに知らせ（持ち時間より短い間隔で知らせ直す）、次に送る指示を書き直している間は自動で送らせない
 * （書き直しが終わる = 保存・やめる・一覧をたたむ・画面を閉じると外れて送る。queueEditHolds.ts）。
 * editHeight: 書き直している行の高さの合計（文を中でスクロールさせず全部見せるため、一覧の高さの上限をこれより低くしない。画面の 6 割まで）
 */
export function useQueuedEdits(chatId: number, queue: QueuedMessage[], listRef: RefObject<HTMLElement | null>, c: QueueController, { active }: { active: boolean }) {
  const [edits] = useSetting(storage.settings.queuedEdits(chatId));
  const setEdits = (change: (prev: QueuedEdits) => QueuedEdits) => writeQueuedEdits(chatId, change);
  // いちばん最後に開いた欄（見えるところまで動かし、文の終わりにピントを置く。戻ったときに開いていた欄は、離れる前にピントがあったときだけ戻す）
  const [last, setLast] = useState<string>();
  const ids = Object.keys(edits);

  // 列から消えた指示の欄を閉じる（送った・消した。開いていない間に消えた分も、開いたときの一覧で片付ける）
  // （見直すのは列が変わったときだけ。開いている欄はそのときの一覧を読む）
  const closeGone = useEffectEvent(() => setEdits((prev) => keepKeys(prev, new Set(queue.map((m) => m.id)))));
  useEffect(() => {
    closeGone();
  }, [queue]);

  // 書き直している指示をコアに知らせ続ける（書き直している間は、タブを裏に回しても会話の欄を止めない。止めると、知らせ直しが切れて書き直しの途中で送られる）
  // 一覧をたたんでいる間は知らせない（たたんだのがほかのチャットで、書き直しが残っていても、見えないところで次の指示を止め続けないため）
  const editingIds = active ? ids : NO_IDS;
  useEditHold(chatId, editingIds, tellEditing);
  useKeepAliveWhile("queueEdit", editingIds.length > 0);

  const [editHeight, setEditHeight] = useState(0);
  // 開いている欄と、その文が変わったら測り直す
  const editKey = JSON.stringify(ids.map((id) => [id, edits[id].text]));
  const editingRows = () => [...(listRef.current?.querySelectorAll<HTMLElement>(".queued-row.editing") ?? [])];
  const measure = useEffectEvent(() => {
    const rows = editingRows();
    const total = rows.reduce((sum, row) => sum + row.offsetHeight + 2, 0);
    setEditHeight(rows.length ? Math.min(total + 8, window.innerHeight * 0.6) : 0);
  });
  // 幅が変わって折り返しが変わった・添付が増えたときも測り直す（見えるところへ動かすのは、開いた・打ったときだけ）
  const openKey = JSON.stringify(editingIds);
  const watchRows = useEffectEvent(() => editingRows().map((row) => observeSize(row, () => measure())));
  useEffect(() => {
    if (openKey === "[]") return;
    const offs = watchRows();
    return () => offs.forEach((off) => off());
  }, [openKey]);
  useLayoutEffect(() => {
    measure();
    listRef.current?.querySelector<HTMLElement>(`.queued-row.editing[data-id="${last}"]`)?.scrollIntoView({ block: "nearest" });
  }, [editKey, last, listRef]);

  const close = (id: string) =>
    setEdits((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  return {
    edits,
    editHeight,
    /** いちばん最後に開いた欄（この画面で開いたもの。文の終わりにピントを置く） */
    last,
    /** 書き直す欄を開く（もう開いているものは、書いている途中の文のまま。挟む行（圧縮・消去）は書き直せないので除く） */
    start: (messages: QueuedMessage[]) => {
      const editable = messages.filter((m) => !isQueueAction(m));
      if (editable.length === 0) return;
      setEdits((prev) => ({ ...prev, ...Object.fromEntries(editable.filter((m) => !prev[m.id]).map((m) => [m.id, { text: m.text, attachments: m.attachments, added: [] }])) }));
      setLast(editable.at(-1)?.id);
    },
    update: (id: string, patch: Partial<QueuedDraft>) => setEdits((prev) => (prev[id] ? { ...prev, [id]: { ...prev[id], ...patch } } : prev)),
    cancel: close,
    /** すべての欄を閉じ、書いている途中の文も捨てる（一覧をたたんだとき。見えないところで書き直し中のまま送るのを止め続けないため） */
    discardAll: () => setEdits((prev) => (Object.keys(prev).length === 0 ? prev : {})),
    /**
     * 保存する（send なら続けていま送る。行の「すぐ送る」と同じで、作業中なら止めずに伝える）。保存した欄だけを閉じる。
     * 保存できて送れなかったときも欄は閉じ、失敗だけ知らせる（文はもう保存されている）
     */
    save: (id: string, attachments: Attachment[], send: boolean) =>
      void c.run({ op: "edit", id, text: edits[id]?.text ?? "", attachments }).then((ok) => {
        if (!ok) return;
        close(id);
        if (send) void c.send({ mode: "now", ids: [id] });
      }),
  };
}

const NO_IDS: string[] = [];

/** 書き直している送信待ちの指示を知らせる */
const tellEditing = (chatId: number, ids: string[]) => chatQueueApi("PUT /api/chats/:chatId/queue/editing", { params: { chatId }, body: { ids } });
