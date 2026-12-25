// 本体から読む値 1 つの持ち主（純粋。React を読まない）: 読む・つながり直したら読み直す・知らせで直す・古い答えを捨てる。画面は state/useHostQuery.ts で使う
import type { BusEvent } from "@shared/foundation/contract";

// 本体へのつながりのうち、読み込みが使うところ（HostSession が満たす）
export interface HostLink {
  readonly state: { readonly kind: string };
  onOpen(fn: () => void): () => void;
  onEvent(fn: (e: BusEvent) => void): () => void;
}

export interface HostQuerySource<T> {
  link: HostLink;
  load: () => Promise<T>;
  // open: つながっているときに読み、つながり直すたびに読み直す / now: つながりを待たずに 1 回だけ読む
  when: "open" | "now";
  // 知らせを値に当てる（関係のない知らせなら同じ値。同じ知らせを 2 回当てても同じ値になること）
  onEvent?: (value: T, e: BusEvent) => T;
}

export interface HostQueryView<T> {
  data: T;
  error: Error | null;
  loaded: boolean;
}

const toError = (e: unknown): Error => (e instanceof Error ? e : new Error(String(e)));

export function createHostQuery<T>(initial: T) {
  let view: HostQueryView<T> = { data: initial, error: null, loaded: false };
  let notify: (() => void) | null = null;
  // 読み込みの番号と、もう当てた答えの番号（それより古い答えは捨てる。つなぎ直しが続いても、届いた答えから順に出す）
  let turn = 0;
  let applied = 0;
  // 答えを待っている読み込みと、その間に当てた直し。答えは直しより前の様子かもしれないので、届いた答えにも同じ順で当て直す
  const waiting = new Map<number, ((value: T) => T)[]>();

  const show = (next: HostQueryView<T>) => {
    view = next;
    notify?.();
  };
  const setData = (edit: (value: T) => T) => {
    for (const edits of waiting.values()) edits.push(edit);
    const data = edit(view.data);
    if (data !== view.data) show({ ...view, data });
  };
  const read = (load: () => Promise<T>) => {
    const mine = ++turn;
    const during: ((value: T) => T)[] = [];
    waiting.set(mine, during);
    load().then(
      (data) => {
        waiting.delete(mine);
        if (mine <= applied) return;
        applied = mine;
        show({ data: during.reduce((value, edit) => edit(value), data), error: null, loaded: true });
      },
      (e: unknown) => {
        waiting.delete(mine);
        // 後から始めた読み込みがあれば、失敗はそちらに任せる。applied は進めない（先に始めた読み込みが後で成功したら、その答えを出す）
        if (mine === turn && mine > applied) show({ ...view, error: toError(e), loaded: true });
      },
    );
  };
  return {
    view: () => view,
    setData,
    // 読み始める（返り値でやめる。やめても値は残るので、始め直すと前の値を出したまま読み直す）
    start({ link, load, when, onEvent }: HostQuerySource<T>, listener: () => void): () => void {
      notify = listener;
      const offs = [onEvent && link.onEvent((e) => setData((value) => onEvent(value, e))), when === "open" && link.onOpen(() => read(load))];
      if (when === "now" || link.state.kind === "open") read(load);
      return () => {
        applied = turn;
        waiting.clear();
        notify = null;
        for (const off of offs) if (off) off();
      };
    },
  };
}
