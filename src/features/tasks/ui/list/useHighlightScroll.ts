import { useEffect, useRef, type RefObject } from "react";
import type { Chat } from "@shared/chat/types";
import { useLatest } from "@/foundation/ui/hooks/useLatest";
import { currentChatSelection, useChatSelection } from "@/features/chat/ui";
import { useDraggingTask } from "@/features/tasks/ui/taskDrag";
import { selectedTaskOf } from "./highlightModel";
import { increasedNumbers, mergeScrollJob, nothingToWaitFor, scrollTargetOf, scrollTopToReveal, type ScrollJob } from "./scrollModel";

/** きっかけのあと、行き先を決めるまで待つフレームの数と時間（ms）。別ウィンドウでは、同じ操作の選択が見えているチャットの変化より後に別の知らせで届く（数十 ms） */
const MIN_FRAMES = 2;
const MIN_WAIT_MS = 100;
/** 行が描かれる・行き先が決まるのを待つ上限（ms。一覧・チャット・別ウィンドウの URL が後から届くとき）。過ぎたら動かさない */
const ROW_WAIT_MS = 3000;
/** 1 フレームで待った時間に数える上限（ms。裏のウィンドウで描くのが止まっていた間を、待った時間に数えない） */
const FRAME_CAP_MS = 50;

/** 祖先のまとまり（Collapse）が開き終えたか（.open が付き、開く動きが動いていない。動きを減らす設定では動きがない） */
function collapsesSettled(row: Element, body: Element): boolean {
  for (let el = row.parentElement; el && el !== body; el = el.parentElement) {
    if (el.classList.contains("collapse") && (!el.classList.contains("open") || el.getAnimations().length > 0)) return false;
  }
  return true;
}

/** 行が隠れていれば、見えるところまで body の scrollTop だけを動かす（scrollIntoView は外側の overflow: hidden の箱まで動かすおそれがある） */
function reveal(body: HTMLElement, row: Element): void {
  const box = body.getBoundingClientRect();
  const top = box.top + body.clientTop;
  const next = scrollTopToReveal({ top, bottom: top + body.clientHeight, scrollTop: body.scrollTop }, row.getBoundingClientRect());
  if (next !== null) body.scrollTop = next;
}

interface HighlightScrollInput {
  /** スクロールする箱（.tasks-body。行は data-task-number で探す） */
  bodyRef: RefObject<HTMLElement | null>;
  /** 動かしてよいか（一覧が見えていて、画面だけの別ウィンドウでない） */
  active: boolean;
  /** 目立たせる番号（見えているチャットの並び。中央のチャットのタスクが先） */
  highlighted: readonly number[];
  /** 見えているチャット（選び直したチャットのタスクを引く） */
  chats: readonly Pick<Chat, "id" | "project_id" | "task">[];
  /** 見えているチャットの ID（chats にまだないものは読めていない。行き先が決まらなくても、読めるまで待つ） */
  visibleIds: readonly number[];
  projectId: number;
}

/**
 * 目立たせる行が隠れているとき、見えるところまでスクロールする（すでに見えていれば動かさない）。
 * きっかけは、目立たせる行が増えた・新しい選択が届いた・一覧が見えるようになった（scrollModel）。減っただけ・検索をやめただけでは動かさず、
 * ほかのときは利用者がスクロールしても引き戻さない。動かすのはきっかけのあと 1 回だけで、行が描かれ、祖先のまとまりが開き終えてから。
 * 行き先は動かす直前に決める（待つ間に届いた選択は、2 回動かさずに行き先だけを替える。一覧が描き直す前でも店から直に読む）。
 * タスクの行を運んでいる間は動かさない（並びがずれて、カーソルの下の落とす先が変わらないように）。きっかけは貯めて、運び終えたら動かす
 */
export function useHighlightScroll({ bodyRef, active, highlighted, chats, visibleIds, projectId }: HighlightScrollInput): void {
  const selection = useChatSelection();
  const dragging = useDraggingTask() !== null;
  const latest = useLatest({ active, dragging, highlighted, chats, visibleIds, projectId });
  const job = useRef<ScrollJob | null>(null);
  const frame = useRef(0);
  const waited = useRef(0);
  // 数えた選択の通し番号（undefined = まだ描いていない。初めて描いたときの選択は前のものなので数えない）
  const seenSeq = useRef<number | null | undefined>(undefined);

  const stop = () => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    job.current = null;
  };
  /** 動かす直前の行き先（まだ数えていない新しい選択が店にあれば、選択のきっかけとして足して数えたことにする） */
  const targetNow = (current: ScrollJob): number | null => {
    const sel = currentChatSelection();
    const { highlighted: order, chats: visibleChats, projectId: owner } = latest.current;
    const fresh = sel !== null && sel.seq !== seenSeq.current;
    if (fresh) seenSeq.current = sel.seq;
    return scrollTargetOf(fresh ? mergeScrollJob(current, { selected: true }) : current, order, sel ? selectedTaskOf(sel.chatId, visibleChats, owner) : null);
  };
  /** 行き先が決まらないまま待っても、決まることがないか（nothingToWaitFor） */
  const idleNow = (): boolean => {
    const { visibleIds: ids, chats: visibleChats } = latest.current;
    return nothingToWaitFor(ids, visibleChats.map((c) => c.id), currentChatSelection()?.chatId ?? null);
  };
  const run = () => {
    let frames = 0;
    let last = performance.now();
    const step = (now: number) => {
      frame.current = 0;
      const body = bodyRef.current;
      const current = job.current;
      if (!current || !latest.current.active || !body) return stop();
      // 運んでいる間は止めて待つ（きっかけは残す。運び終えたら下の effect が動かし直す）
      if (latest.current.dragging) return;
      waited.current += Math.min(now - last, FRAME_CAP_MS);
      last = now;
      frames += 1;
      const ready = frames >= MIN_FRAMES && waited.current >= MIN_WAIT_MS;
      const target = ready ? targetNow(current) : null;
      // 行き先が決まらず、待っても決まらないなら、すぐやめる（灰色の行のない一覧・タスクのないチャットの選択で、上限まで毎フレーム回さない）
      if (ready && target === null && idleNow()) return stop();
      const row = target === null ? null : body.querySelector(`[data-task-number="${target}"]`);
      if (row && collapsesSettled(row, body)) {
        reveal(body, row);
        return stop();
      }
      // 上限は行が描かれる・行き先が決まるのを待つ間だけ（祖先のまとまりの開く動きは、終わるまで待つ。押して畳んだ中の行は描かれないので、ここで諦める）
      if (!row && ready && waited.current > ROW_WAIT_MS) return stop();
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  };
  /** きっかけを足す（待つ時間は最後のきっかけから数え直す。運んでいる間は貯めるだけ） */
  const schedule = (add: Partial<ScrollJob>) => {
    job.current = mergeScrollJob(job.current, add);
    waited.current = 0;
    if (frame.current === 0 && !latest.current.dragging) run();
  };

  // 一覧が見えるようになった（描いた・閉じていたツールパネルを開いた・1 件の画面から戻った）。見えなくなったら待っているものを捨てる
  useEffect(() => {
    if (!active) return undefined;
    schedule({ shown: true });
    return stop;
  }, [active]);

  // 運び終えたら、運んでいる間に貯めたきっかけで動かす（待つ時間は数え直す）
  useEffect(() => {
    if (dragging || job.current === null || frame.current !== 0) return;
    waited.current = 0;
    run();
  }, [dragging]);

  // 目立たせる行が増えた（初めて描いたときは「見えるようになった」が受ける。見えていない間に増えた分も、見えるようになったときに動かす）
  const key = highlighted.join(",");
  const prevKey = useRef<string | null>(null);
  useEffect(() => {
    const before = prevKey.current;
    prevKey.current = key;
    if (before === null || !latest.current.active) return;
    const increased = increasedNumbers(before === "" ? [] : before.split(",").map(Number), latest.current.highlighted);
    if (increased.length > 0) schedule({ increased });
  }, [key]);

  // 新しい選択（同じチャットを押し直した・ボードから同じチャットに戻ったなど）。選択が消えた（右の欄の子チャットを閉じた・ボードへ移った）だけでは動かさない
  const seq = selection?.seq ?? null;
  useEffect(() => {
    const before = seenSeq.current;
    seenSeq.current = seq;
    if (before === undefined || seq === null || seq === before || !latest.current.active) return;
    schedule({ selected: true });
  }, [seq]);
}
