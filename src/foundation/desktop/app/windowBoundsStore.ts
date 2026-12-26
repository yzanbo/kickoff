// ウィンドウの位置と大きさの覚え方（Electron に依らないのでテストできる。ファイルの読み書きと時計は windowBounds.ts が渡す）。
// 覚える単位は、メインのウィンドウ・欄ごとの別ウィンドウ（キー = route）・ほかの別ウィンドウ（全部で 1 つ）。
// メモリの中の値をそのまま使い、中身を userData の JSON にも書いて次の起動で読む（再起動しても同じ所・同じ大きさで開くため）
import { z } from "zod";
import type { Clock, TimerHandle } from "@/foundation/core/clock";
import type { Rect } from "./windowPlacement";
import { isRecord } from "@shared/foundation/record";

/** メインのウィンドウの様子（bounds は通常の位置と大きさ。最大化・フルスクリーンから戻したときの大きさ） */
export interface MainWindowBounds {
  bounds: Rect;
  maximized: boolean;
  fullScreen: boolean;
}

/** いまのウィンドウの様子（BrowserWindow から読む） */
export interface WindowSnapshot {
  bounds: Rect;
  /** Electron が覚えている通常の位置と大きさ（最大化などから戻したときの大きさ。前に覚えた値がないときだけ使う） */
  normalBounds: Rect;
  maximized: boolean;
  fullScreen: boolean;
  minimized: boolean;
}

export interface WindowBoundsStore {
  main(): MainWindowBounds | null;
  setMain(value: MainWindowBounds): void;
  /** 欄ごとの別ウィンドウ（キー = route） */
  pane(key: string): Rect | null;
  setPane(key: string, bounds: Rect): void;
  /** ほかの別ウィンドウ（最後に閉じた・動かしたもの） */
  popout(): Rect | null;
  setPopout(bounds: Rect): void;
  /** まとめて書くのを待たずに、いま書く（ウィンドウを閉じたとき。変わっていなければ書かない） */
  flush(): void;
  /** true の間は、変化を覚えない（始めるときに書き切る） */
  pause(on: boolean): void;
  /** 終了の片付けに入った: 書き切り、以後の変化は覚えない（隠す・閉じるで変わった様子ではなく、その前の様子を次の起動で使う） */
  finish(): void;
}

export interface WindowBoundsStoreDeps {
  /** 前に書いた中身（ない・読めなければ null） */
  read(): string | null;
  /** 中身を書く（投げてもよい。落とさずに、次に変わったときにまた書く） */
  write(text: string): void;
  clock: Pick<Clock, "setTimeout" | "clearTimeout">;
}

/** 最後に変わってから書くまで（ms。ウィンドウをドラッグしている間は move が続けて来るので、止まってからまとめて 1 回書く） */
export const WRITE_DELAY_MS = 1000;
/** 覚える欄の数の上限（画面だけの別ウィンドウはプロジェクトと画面ごとに覚えるので、増え続けないよう古いものから捨てる） */
export const MAX_PANES = 100;
/** ファイルの形の版（形を変えたら上げ、古い形は読まずに初めの大きさで開く） */
const VERSION = 1;

const rectSchema = z.object({ x: z.number().int(), y: z.number().int(), width: z.number().int().positive(), height: z.number().int().positive() });
const mainSchema = z.object({ bounds: rectSchema, maximized: z.boolean(), fullScreen: z.boolean() });
const paneSchema = z.object({ key: z.string().min(1), bounds: rectSchema });

interface State {
  main: MainWindowBounds | null;
  popout: Rect | null;
  /** 欄ごとの位置と大きさ（古く変わった順。上限を超えたら先頭から捨てる） */
  panes: Map<string, Rect>;
}

const emptyState = (): State => ({ main: null, popout: null, panes: new Map() });

/** ファイルの中身を読む（壊れている・形が違うところは捨てる。全部だめなら初めの大きさで開く = 何も覚えていない） */
export function parseWindowBounds(text: string | null): State {
  const state = emptyState();
  if (text === null) return state;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return state;
  }
  if (!isRecord(raw) || raw.version !== VERSION) return state;
  state.main = pick(mainSchema, raw.main);
  state.popout = pick(rectSchema, raw.popout);
  if (Array.isArray(raw.panes)) {
    for (const item of raw.panes) {
      const pane = pick(paneSchema, item);
      if (pane) state.panes.set(pane.key, pane.bounds);
    }
  }
  trimPanes(state.panes);
  return state;
}

const pick = <T>(schema: z.ZodType<T>, value: unknown): T | null => {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

function trimPanes(panes: Map<string, Rect>) {
  for (const key of panes.keys()) {
    if (panes.size <= MAX_PANES) return;
    panes.delete(key);
  }
}

const serialize = (state: State): string =>
  JSON.stringify({ version: VERSION, main: state.main, popout: state.popout, panes: [...state.panes].map(([key, bounds]) => ({ key, bounds })) });

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * 覚えた値をウィンドウの様子から決める。最大化・フルスクリーン・最小化の間の大きさは利用者が決めた大きさではないので覚えず、前に覚えた通常の大きさを残す
 * （戻したときに開く大きさ。前の値がないとき = 広げた状態で初めて動いたときだけ、Electron の覚えている通常の大きさを使う）
 */
export function rememberBounds(prev: Rect | null, now: WindowSnapshot): Rect {
  const normal = !now.maximized && !now.fullScreen && !now.minimized;
  return normal ? now.bounds : (prev ?? now.normalBounds);
}

/** メインのウィンドウの覚える様子（最小化の間は Dock に入っているだけなので、前の様子のまま） */
export function rememberMain(prev: MainWindowBounds | null, now: WindowSnapshot): MainWindowBounds {
  if (now.minimized && prev) return prev;
  return { bounds: rememberBounds(prev?.bounds ?? null, now), maximized: now.maximized && !now.minimized, fullScreen: now.fullScreen && !now.minimized };
}

export function createWindowBoundsStore({ read, write, clock }: WindowBoundsStoreDeps): WindowBoundsStore {
  const state = parseWindowBounds(read());
  /** 書いていない変化があるか */
  let dirty = false;
  let finished = false;
  let paused = false;
  let timer: TimerHandle | null = null;

  const flush = () => {
    clock.clearTimeout(timer);
    timer = null;
    if (!dirty) return;
    try {
      write(serialize(state));
      dirty = false;
    } catch {
      // 書けなくてもウィンドウの操作は止めない（dirty のまま残し、次に変わったとき・閉じたときにまた書く）
    }
  };
  /** 変わったら覚え、止まってから書く（同じ値なら何もしない） */
  const changed = (apply: () => boolean) => {
    if (finished || paused || !apply()) return;
    dirty = true;
    clock.clearTimeout(timer);
    timer = clock.setTimeout(flush, WRITE_DELAY_MS);
  };

  return {
    main: () => state.main,
    setMain: (value) =>
      changed(() => {
        if (same(state.main, value)) return false;
        state.main = value;
        return true;
      }),
    pane: (key) => state.panes.get(key) ?? null,
    setPane: (key, bounds) =>
      changed(() => {
        if (same(state.panes.get(key), bounds)) return false;
        // 入れ直して新しい順の末尾へ（上限で捨てるのは、長く使っていない欄から）
        state.panes.delete(key);
        state.panes.set(key, bounds);
        trimPanes(state.panes);
        return true;
      }),
    popout: () => state.popout,
    setPopout: (bounds) =>
      changed(() => {
        if (same(state.popout, bounds)) return false;
        state.popout = bounds;
        return true;
      }),
    flush,
    pause: (on) => {
      if (on) flush();
      paused = on;
    },
    finish: () => {
      flush();
      finished = true;
    },
  };
}
