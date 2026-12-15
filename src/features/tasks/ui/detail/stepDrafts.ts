// タスク詳細の実行・レビューのステップ追加欄の書きかけと送信中状態を管理する。
// 通常の Enter 追加と、チャット切り替え時の保存確認が同じ送信中状態を共有し、二重追加と失敗時の入力消失を防ぐ
import { useSyncExternalStore } from "react";
import type { StepKind } from "@shared/tasks/steps";
import { createSignal } from "@/foundation/ui/store";

const STEP_KINDS: readonly StepKind[] = ["run", "review"];

interface DraftEntry {
  draft: string;
  inFlight: { text: string; promise: Promise<boolean> } | null;
}

/** 送信中ではない未送信の書きかけ（trim して空でない文字）があるか */
const isUnsavedEntry = (entry: DraftEntry): boolean => {
  const trimmed = entry.draft.trim();
  return trimmed !== "" && entry.inFlight?.text !== trimmed;
};

export interface StepDraftsController {
  getDraft(kind: StepKind): string;
  setDraft(kind: StepKind, value: string): void;
  isSaving(kind: StepKind): boolean;
  hasUnsavedDrafts(): boolean;
  hasInFlight(): boolean;
  /** 入力欄から 1 件追加する（送信中の二重追加を防ぎ、失敗したら入力欄へ文を戻す） */
  submit(kind: StepKind, send: (text: string) => Promise<boolean>): Promise<boolean>;
  /** 実行・レビューの書きかけを順に保存する（送信中ならそれを待ち、成功した欄はクリア・失敗した欄は残す。shouldContinue が false なら次の送信へ進まず中断する） */
  saveAll(send: (kind: StepKind, text: string) => Promise<boolean>, options?: { shouldContinue?: () => boolean }): Promise<boolean>;
  /** 進行中の送信をすべて待つ（すべて成功なら true） */
  waitInFlight(): Promise<boolean>;
  /** 未送信の書きかけをすべて破棄する */
  discardAll(): void;
  /** 送信中でない書きかけだけを消す（折りたたみで入力欄を閉じたとき） */
  clearIdleDraft(kind: StepKind): void;
  subscribe(listener: () => void): () => void;
}

export function createStepDrafts(): StepDraftsController {
  const entries: Record<StepKind, DraftEntry> = {
    run: { draft: "", inFlight: null },
    review: { draft: "", inFlight: null },
  };
  const changed = createSignal();
  const notify = () => changed.emit();

  return {
    getDraft: (kind) => entries[kind].draft,

    setDraft(kind, value) {
      if (entries[kind].draft === value) return;
      entries[kind].draft = value;
      notify();
    },

    isSaving: (kind) => entries[kind].inFlight !== null,

    hasUnsavedDrafts: () => STEP_KINDS.some((kind) => isUnsavedEntry(entries[kind])),

    hasInFlight: () => STEP_KINDS.some((kind) => entries[kind].inFlight !== null),

    submit(kind, send) {
      const entry = entries[kind];
      // すでに送信中なら二重に送らず、いまの送信の結果を返す
      if (entry.inFlight) return entry.inFlight.promise;
      const text = entry.draft.trim();
      if (!text) return Promise.resolve(true);
      entry.draft = "";
      const promise = send(text).then(
        (ok) => {
          if (entry.inFlight?.promise === promise) entry.inFlight = null;
          if (!ok && entry.draft === "") entry.draft = text;
          notify();
          return ok;
        },
        () => {
          if (entry.inFlight?.promise === promise) entry.inFlight = null;
          if (entry.draft === "") entry.draft = text;
          notify();
          return false;
        },
      );
      entry.inFlight = { text, promise };
      notify();
      return promise;
    },

    async saveAll(send, options) {
      const shouldContinue = options?.shouldContinue ?? (() => true);
      for (const kind of STEP_KINDS) {
        if (!shouldContinue()) return false;
        const entry = entries[kind];
        if (entry.inFlight) {
          const ok = await entry.inFlight.promise;
          if (!ok || !shouldContinue()) return false;
        }
        const text = entry.draft.trim();
        if (!text) continue;
        if (!shouldContinue()) return false;
        // 確認からの保存中は入力を残し、成功した欄だけクリアする（失敗した入力は残す）
        const promise = send(kind, text).then(
          (ok) => {
            if (entry.inFlight?.promise === promise) entry.inFlight = null;
            if (ok && entry.draft.trim() === text) entry.draft = "";
            notify();
            return ok;
          },
          () => {
            if (entry.inFlight?.promise === promise) entry.inFlight = null;
            notify();
            return false;
          },
        );
        entry.inFlight = { text, promise };
        notify();
        const ok = await promise;
        if (!ok) return false;
      }
      return true;
    },

    async waitInFlight() {
      const promises = STEP_KINDS.flatMap((kind) => (entries[kind].inFlight ? [entries[kind].inFlight!.promise] : []));
      if (promises.length === 0) return true;
      const results = await Promise.all(promises);
      return results.every(Boolean);
    },

    discardAll() {
      let updated = false;
      for (const kind of STEP_KINDS) {
        const entry = entries[kind];
        if (isUnsavedEntry(entry) || (entry.draft !== "" && !entry.inFlight)) {
          entry.draft = "";
          updated = true;
        }
      }
      if (updated) notify();
    },

    clearIdleDraft(kind) {
      const entry = entries[kind];
      if (entry.inFlight || entry.draft === "") return;
      entry.draft = "";
      notify();
    },

    subscribe: (listener) => changed.subscribe(listener),
  };
}

/** 指定リストの書きかけ文字を読む（変わったら描き直す） */
export function useStepDraftValue(drafts: StepDraftsController, kind: StepKind): string {
  return useSyncExternalStore(drafts.subscribe, () => drafts.getDraft(kind));
}

/** 指定リストが保存中かを読む */
export function useStepDraftSaving(drafts: StepDraftsController, kind: StepKind): boolean {
  return useSyncExternalStore(drafts.subscribe, () => drafts.isSaving(kind));
}
