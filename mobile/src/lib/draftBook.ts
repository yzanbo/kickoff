// 本体 1 つの書きかけの持ち主（純粋。React・React Native を読まない）: 保管庫から読む・直す・遅らせてまとめて書く。アプリでは state/drafts.ts が使う
import { createSignal } from "@shared/foundation/signal";
import { realTimers, type Timers } from "@shared/foundation/time";
import { deleteHostDrafts, EMPTY_HOST_DRAFTS, readHostDrafts, writeHostDrafts, type HostDrafts } from "./drafts";
import type { SecretStore } from "./hosts";

// 書いてから保管庫に書き出すまで待つ時間（打つたびに保管庫へ書かない）
export const DRAFT_WRITE_DELAY_MS = 800;
// 書き出しに失敗したら、次に試すまで待つ時間（途中で失敗した保管庫は「空」と読める状態なので、書けるまで試す）
export const DRAFT_RETRY_MS = 5_000;

type Change = (d: HostDrafts) => HostDrafts;

export function createDraftBook(store: SecretStore, hostId: string, timers: Pick<Timers, "timer"> = realTimers) {
  const changed = createSignal();
  let data = EMPTY_HOST_DRAFTS;
  let loading: Promise<void> | null = null;
  // 読み終わる前の直し。読み終えたら、保管してあった値に同じ順で当て直す（読み終わるまでは書き出さない = 保管してある書きかけを空で上書きしない）。読み終えたら null
  let early: Change[] | null = [];
  let parts = 0;
  let cancelWrite: (() => void) | null = null;
  // 保管庫への書き込みは 1 つずつ（書いている途中の書き出し・消すのと混ざらないように）
  let storing: Promise<void> = Promise.resolve();

  const show = (next: HostDrafts) => {
    if (next === data) return;
    data = next;
    changed.emit();
  };
  const inOrder = (work: () => Promise<void>): Promise<void> => (storing = storing.catch(() => {}).then(work));
  const scheduleWrite = (ms = DRAFT_WRITE_DELAY_MS) => {
    cancelWrite?.();
    cancelWrite = timers.timer(() => void flush(), ms);
  };
  // 保管庫から読む（読めたら 1 回だけ。読めなければ、次に使うときに読み直す）
  const load = (): Promise<void> =>
    (loading ??= readHostDrafts(store, hostId).then(
      (stored) => {
        // 読んでいる間に消した（本体を外した）
        if (!early) return;
        const next = early.reduce((d, change) => change(d), stored.drafts);
        early = null;
        parts = stored.parts;
        show(next);
        if (next !== stored.drafts) scheduleWrite();
      },
      () => void (loading = null),
    ));
  // 待っている書き出しをすぐ済ませ、書いている途中のものも待つ（裏に回ったとき。読み終わる前の直しは、読み終えてから書く）
  const flush = async (): Promise<void> => {
    if (early?.length) await load();
    if (!cancelWrite) return storing.catch(() => {});
    cancelWrite();
    cancelWrite = null;
    await inOrder(async () => {
      try {
        parts = await writeHostDrafts(store, hostId, data, parts);
      } catch {
        // 待っている書き出しに戻す（裏に回ったときの flush も、もう一度試す）
        if (!cancelWrite) scheduleWrite(DRAFT_RETRY_MS);
      }
    });
  };
  return {
    load,
    flush,
    get: () => data,
    subscribe: (listener: () => void) => changed.subscribe(listener),
    update(change: Change) {
      const next = change(data);
      if (early) early.push(change);
      else if (next !== data) scheduleWrite();
      show(next);
    },
    // 本体を外した: すべて消す
    clear(): Promise<void> {
      cancelWrite?.();
      cancelWrite = null;
      early = null;
      loading = Promise.resolve();
      show(EMPTY_HOST_DRAFTS);
      return inOrder(async () => {
        await deleteHostDrafts(store, hostId);
        parts = 0;
      });
    },
  };
}

export type DraftBook = ReturnType<typeof createDraftBook>;
