import "./toast.css";
import { createCell, useCell } from "@/foundation/ui/store";
import { CloseButton } from "./IconButton";
import { useOverlayOpen } from "./overlayCount";
import { realTimers, type Timers } from "@shared/foundation/time";

/** 画面の下に少しの間だけ出す知らせ（「〇〇に追加しました［開く］」など。画面は移さない） */
interface Toast {
  id: number;
  message: string;
  /** 知らせの右のボタン（押すと知らせを閉じてから実行。その右にいつも閉じるボタンを出す） */
  action?: { label: string; run: () => void };
  /** 進行中（回る印を出す。時間では消さない） */
  busy?: boolean;
  /** 閉じるボタンで閉じたときに呼ぶ（時間では消さない知らせを、利用者がやめたとき） */
  onClose?: () => void;
  /** 閉じるまで出す（ほかの知らせが増えても押し出さない。showStickyToast） */
  sticky?: boolean;
}

/** 出しておく時間 */
const TOAST_MS = 6000;

const toasts = createCell<Toast[]>([]);
let nextId = 1;

const dismiss = (id: number) => toasts.set((list) => list.filter((t) => t.id !== id));

/** 同時に出す知らせの数 */
const MAX_TOASTS = 3;

/** 知らせを足した並び（MAX_TOASTS を超えたら古いものから消す。閉じるまで出す知らせは消さない: 2 つ目を待っているのに知らせだけ消えると、押したキーが黙って捨てられる） */
export function withToast<T extends { sticky?: boolean }>(list: readonly T[], toast: T): T[] {
  const next = [...list, toast];
  for (let i = 0; next.length > MAX_TOASTS && i < next.length - 1; ) {
    if (next.at(i)?.sticky) i++;
    else next.splice(i, 1);
  }
  return next;
}

/** 知らせを出す（同時に 3 つまで。古いものから消す: withToast） */
export function showToast(message: string, action?: Toast["action"]) {
  const id = nextId++;
  toasts.set((list) => withToast(list, { id, message, action }));
  setTimeout(() => dismiss(id), TOAST_MS);
}

/**
 * 進行中の知らせ（終わったら done で結果の文とボタンに、失敗したら fail で失敗の文に替える。替えたあとは少しの間だけ出す）。
 * update は回る印のまま文だけを替える（手順が進んだ・割合が進んだ）。close は待たずに閉じる（失敗をダイアログで出すとき）。閉じたあとの呼び出しは何もしない
 */
export interface ProgressToast {
  done(message: string, action?: Toast["action"]): void;
  fail(message: string): void;
  update(message: string): void;
  close(): void;
}

/** 進行中の知らせを出す（回る印つき。閉じるまで、または done / fail まで出したまま。timers は消す時の予約） */
export function showProgressToast(message: string, timers: Pick<Timers, "timer"> = realTimers): ProgressToast {
  const id = nextId++;
  toasts.set((list) => withToast(list, { id, message, busy: true }));
  const replace = (next: Omit<Toast, "id">) => toasts.set((list) => (list.some((t) => t.id === id) ? list.map((t) => (t.id === id ? { id, ...next } : t)) : list));
  const finish = (next: Omit<Toast, "id">) => {
    replace(next);
    timers.timer(() => dismiss(id), TOAST_MS);
  };
  return {
    done: (text, action) => finish({ message: text, action }),
    fail: (text) => finish({ message: text }),
    update: (text) => replace({ message: text, busy: true }),
    close: () => dismiss(id),
  };
}

/**
 * 閉じるまで出したままの知らせ（2 つ続けるキーの 2 つ目を待っている間など）。返り値の関数で閉じる（閉じたあとは何もしない）。
 * onClose は利用者が閉じるボタンで閉じたときだけ呼ぶ
 */
export function showStickyToast(message: string, onClose?: () => void): () => void {
  const id = nextId++;
  toasts.set((list) => withToast(list, { id, message, onClose, sticky: true }));
  return () => dismiss(id);
}

/** 知らせの置き場所（App と別ウィンドウに 1 つずつ） */
export function ToastHost() {
  const list = useCell(toasts);
  useOverlayOpen(list.length > 0);
  if (list.length === 0) return null;
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className="toast floating">
          {t.busy && <span className="spinner small" aria-hidden />}
          <span className="toast-text">{t.message}</span>
          {t.action && (
            <button
              type="button"
              className="btn toast-action"
              data-size="sm"
              onClick={() => {
                dismiss(t.id);
                t.action?.run();
              }}
            >
              {t.action.label}
            </button>
          )}
          {/* 時間を待たずにすぐ消す */}
          <CloseButton
            label="知らせを閉じる"
            className="toast-close"
            onClick={() => {
              dismiss(t.id);
              t.onClose?.();
            }}
          />
        </div>
      ))}
    </div>
  );
}
