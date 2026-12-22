// ウィンドウをまたぐ書きかけの確かめ 1 回分の順番（Electron に依らない。頼みの送り方は leaveCalls.ts、計画の決まりは shared の leave.ts）。
// 並べる → 全部の答えを集める → 保存する → 入力を止めて並べ直す → 呼ぶ側の仕事 → 捨てる。
// 捨てるのは呼ぶ側の仕事が済んでからなので、途中でやめても・仕事が失敗しても、書きかけは元のまま
import type { LeaveRequest, LeaveResult } from "@shared/foundation/ipc";
import { leaveIdOf, leavePlan, leaveQuestions, type LeaveAnswer, type LeaveItem, type LeaveQuestion } from "@shared/foundation/leave";
import type { LeaveOutcome } from "./leaveCalls";

export const HOLD_TEXT = "確かめています…";

export interface LeaveSessionPort {
  /** 確かめるウィンドウ（途中で開いた・閉じたものも入るよう、並べるたびに読む） */
  windows(): number[];
  call(window: number, request: LeaveRequest): Promise<LeaveOutcome>;
  /** 返事を待たずに頼む */
  tell(window: number, request: LeaveRequest): void;
  /** 聞く・直してもらうウィンドウを前に出す */
  front(window: number): void;
  /** 聞くウィンドウを選ぶ（持っているウィンドウのうち、いま前にあるもの。なければ先頭） */
  asker(windows: readonly number[]): number;
}

export interface LeaveSessionOptions {
  /** そのウィンドウで確かめる文書の見分けの頭（null なら全部） */
  under(window: number): string[] | null;
  /** 聞くものか */
  needs(item: LeaveItem): boolean;
  /** 聞かずに見るだけ（聞くものがあれば進まない。利用者が席を外しているかもしれないとき） */
  quiet?: boolean;
  /** 何をするか（聞く文の頭に出す 1 文。省けば出さない） */
  action?: string;
}

/** 確かめの結果。ok なら入力は止めたまま: 進むと決まったら discard、捨てたあとで失敗したら undo を呼び、どれでも最後に release で終える */
export type LeaveEnd =
  | { ok: false }
  | {
      ok: true;
      discard(): Promise<void>;
      /** discard で捨てたものを戻す */
      undo(): Promise<void>;
      /** 止めている間に出す文を替える */
      setHoldText(text: string): void;
      release(): void;
    };

/** 利用者がやめた（キャンセル・保存の待ちをやめた） */
class Cancelled extends Error {}

export async function runLeaveSession(port: LeaveSessionPort, { under, needs, quiet = false, action = "" }: LeaveSessionOptions): Promise<LeaveEnd> {
  /** 利用者が「保存せずに進む」を選んだウィンドウ（以後は頼まない） */
  const skipped = new Set<number>();
  /** 捨てると答えたもの（書き足されたら見分けが変わり、聞き直す） */
  const drops = new Map<string, LeaveItem>();
  const held = new Set<number>();
  const idOf = (i: LeaveItem) => `${i.window}\n${leaveIdOf(i)}`;
  const windows = () => port.windows().filter((w) => !skipped.has(w));

  /** 頼む（ウィンドウがなくなった・飛ばしたら null。前の答えは、読み込み直したあとの画面には効かないので捨てる） */
  const call = async (window: number, request: LeaveRequest): Promise<LeaveResult | null> => {
    if (skipped.has(window)) return null;
    const outcome = await port.call(window, request);
    if (outcome.kind === "done") return outcome.result;
    if (outcome.kind === "cancel") throw new Cancelled();
    if (outcome.kind === "skip") skipped.add(window);
    held.delete(window);
    for (const [id, item] of drops) if (item.window === window) drops.delete(id);
    return null;
  };
  /** まだ答えを聞いていない書きかけ */
  const listOpen = async (): Promise<LeaveItem[]> => {
    const results = await Promise.all(windows().map((w) => call(w, { kind: "list", under: under(w) })));
    return results.flatMap((r) => (r?.kind === "items" ? r.items : [])).filter((i) => needs(i) && !drops.has(idOf(i)));
  };
  const hold = () =>
    Promise.all(
      windows().map(async (w) => {
        held.add(w);
        await call(w, { kind: "hold", text: HOLD_TEXT });
      }),
    );
  const release = () => {
    // 飛ばしたウィンドウも、止める頼みを遅れて行うことがある（頼みは送った順に届くので、あとから送れば外れる）
    for (const w of port.windows()) port.tell(w, { kind: "release" });
    held.clear();
  };
  const setHoldText = (text: string) => {
    for (const w of held) port.tell(w, { kind: "hold", text });
  };
  /** 文書ごとに聞く（持っていたウィンドウがなくなったら undefined = 並べ直す） */
  const askAll = async (items: readonly LeaveItem[]) => {
    const answers: { question: LeaveQuestion; answer: LeaveAnswer }[] = [];
    for (const question of leaveQuestions(items)) {
      const window = port.asker([...new Set(question.items.map((i) => i.window))]);
      port.front(window);
      const result = await call(window, { kind: "ask", question, action });
      if (result?.kind !== "answer") return undefined;
      if (!result.answer) throw new Cancelled();
      answers.push({ question, answer: result.answer });
    }
    return answers;
  };
  /** 保存を順に行う（lost = ウィンドウがなくなったので並べ直す） */
  const saveAll = async (saves: ReturnType<typeof leavePlan>["saves"]): Promise<"ok" | "failed" | "lost"> => {
    for (const { item, same } of saves) {
      const result = await call(item.window, { kind: "save", at: { key: item.key, step: item.step, stamp: item.stamp } });
      if (!result) return "lost";
      if (result.kind !== "saved" || !result.ok) {
        // 保存できない理由（ほかで変わった・コアの失敗）は、その文書の画面に出ている
        port.front(item.window);
        return "failed";
      }
      const { hash } = result;
      if (hash === null) continue;
      // 同じウィンドウの中の同じ文は、保存した画面がそろえる
      for (const s of same) if (s.window !== item.window) await call(s.window, { kind: "settle", at: { key: s.key, step: s.step, stamp: s.stamp }, hash });
    }
    return "ok";
  };
  let discarded: number[] = [];
  const undo = async () => {
    await Promise.all(discarded.map((w) => call(w, { kind: "undiscard" }).catch(() => null)));
    discarded = [];
  };
  const discard = async () => {
    const byWindow = new Map<number, LeaveItem[]>();
    for (const item of drops.values()) byWindow.set(item.window, [...(byWindow.get(item.window) ?? []), item]);
    discarded = [...byWindow.keys()];
    await Promise.all([...byWindow].map(([w, items]) => call(w, { kind: "discard", items: items.map(({ key, step, stamp }) => ({ key, step, stamp })) }).catch(() => null)));
  };

  try {
    for (;;) {
      const items = await listOpen();
      if (items.length === 0) {
        // 入力を止めてから見直す（見直したあとに打った文が、聞かれずに消えないように）
        await hold();
        const left = await listOpen();
        // 止めている間に開いた・読み込み直したウィンドウがあれば、そこも止めて見直す
        if (left.length === 0 && windows().every((w) => held.has(w))) return { ok: true, discard, undo, setHoldText, release };
        release();
        continue;
      }
      if (quiet) return { ok: false };
      const answers = await askAll(items);
      if (!answers) continue;
      const plan = leavePlan(answers);
      const saved = await saveAll(plan.saves);
      if (saved === "failed") return { ok: false };
      if (saved === "ok") for (const item of plan.drops) drops.set(idOf(item), item);
    }
  } catch (e) {
    // 止めた入力を戻し、聞いている途中でやめたとき（Mac の終了など）に出ているダイアログも閉じる
    release();
    if (e instanceof Cancelled) return { ok: false };
    throw e;
  }
}
