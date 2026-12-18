// タスク詳細のステップを足す欄（リストごと・レビューの観点）の書きかけと送信中状態を管理する。
// 通常の Enter 追加と、チャット切り替え時の保存確認が同じ送信中状態を共有し、二重追加と失敗時の入力消失を防ぐ
import { useSyncExternalStore } from "react";
import type { NewStepBody } from "@shared/tasks/types";
import { createSignal } from "@/foundation/ui/store";

/** 足す欄（list:ID = そのリスト・current = いまのリスト（まだリストがないとき。足すと「実装 1」ができる）・review = いまの回のレビューの観点） */
export type StepDraftTarget = `list:${number}` | "current" | "review";

/** リストの足す欄 */
export const listDraftTarget = (listId: number): StepDraftTarget => `list:${listId}`;

/** 足す欄の文を足す本文（POST …/steps。リストの欄はそのリストの完了条件の行の上に入る） */
export function stepDraftBody(target: StepDraftTarget, text: string): NewStepBody {
  if (target === "review") return { text, kind: "review" };
  return target === "current" ? { text } : { text, list_id: Number(target.slice("list:".length)) };
}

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
  getDraft(target: StepDraftTarget): string;
  setDraft(target: StepDraftTarget, value: string): void;
  isSaving(target: StepDraftTarget): boolean;
  hasUnsavedDrafts(): boolean;
  hasInFlight(): boolean;
  /** 入力欄から 1 件追加する（送信中の二重追加を防ぎ、失敗したら入力欄へ文を戻す） */
  submit(target: StepDraftTarget, send: (text: string) => Promise<boolean>): Promise<boolean>;
  /** 欄の書きかけを、書き始めた順に保存する（送信中ならそれを待ち、成功した欄はクリア・失敗した欄は残す。shouldContinue が false なら次の送信へ進まず中断する） */
  saveAll(send: (target: StepDraftTarget, text: string) => Promise<boolean>, options?: { shouldContinue?: () => boolean }): Promise<boolean>;
  /** 進行中の送信をすべて待つ（すべて成功なら true） */
  waitInFlight(): Promise<boolean>;
  /** 未送信の書きかけをすべて破棄する */
  discardAll(): void;
  /** 送信中でない書きかけだけを消す（折りたたみで入力欄を閉じたとき） */
  clearIdleDraft(target: StepDraftTarget): void;
  subscribe(listener: () => void): () => void;
}

export function createStepDrafts(): StepDraftsController {
  // 欄は書き始めたときに作る（リストは増えるので決め打ちにしない）。並びは書き始めた順で、saveAll もその順に送る
  const entries = new Map<StepDraftTarget, DraftEntry>();
  const entryOf = (target: StepDraftTarget): DraftEntry => {
    let entry = entries.get(target);
    if (!entry) entries.set(target, (entry = { draft: "", inFlight: null }));
    return entry;
  };
  const all = (): DraftEntry[] => [...entries.values()];
  const changed = createSignal();
  const notify = () => changed.emit();

  return {
    getDraft: (target) => entries.get(target)?.draft ?? "",

    setDraft(target, value) {
      const entry = entryOf(target);
      if (entry.draft === value) return;
      entry.draft = value;
      notify();
    },

    isSaving: (target) => (entries.get(target)?.inFlight ?? null) !== null,

    hasUnsavedDrafts: () => all().some(isUnsavedEntry),

    hasInFlight: () => all().some((entry) => entry.inFlight !== null),

    submit(target, send) {
      const entry = entryOf(target);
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
      for (const [target, entry] of [...entries]) {
        if (!shouldContinue()) return false;
        if (entry.inFlight) {
          const ok = await entry.inFlight.promise;
          if (!ok || !shouldContinue()) return false;
        }
        const text = entry.draft.trim();
        if (!text) continue;
        if (!shouldContinue()) return false;
        // 確認からの保存中は入力を残し、成功した欄だけクリアする（失敗した入力は残す）
        const promise = send(target, text).then(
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
      const promises = all().flatMap((entry) => (entry.inFlight ? [entry.inFlight.promise] : []));
      if (promises.length === 0) return true;
      const results = await Promise.all(promises);
      return results.every(Boolean);
    },

    discardAll() {
      let updated = false;
      for (const entry of all()) {
        if (isUnsavedEntry(entry) || (entry.draft !== "" && !entry.inFlight)) {
          entry.draft = "";
          updated = true;
        }
      }
      if (updated) notify();
    },

    clearIdleDraft(target) {
      const entry = entries.get(target);
      if (!entry || entry.inFlight || entry.draft === "") return;
      entry.draft = "";
      notify();
    },

    subscribe: (listener) => changed.subscribe(listener),
  };
}

/** 指定の欄の書きかけ文字を読む（変わったら描き直す） */
export function useStepDraftValue(drafts: StepDraftsController, target: StepDraftTarget): string {
  return useSyncExternalStore(drafts.subscribe, () => drafts.getDraft(target));
}

/** 指定の欄が保存中かを読む */
export function useStepDraftSaving(drafts: StepDraftsController, target: StepDraftTarget): boolean {
  return useSyncExternalStore(drafts.subscribe, () => drafts.isSaving(target));
}
