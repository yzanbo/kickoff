// このウィンドウの中の、離れる前の確かめ（confirmLeave）とすべて保存（saveAll）。計画の決まりは shared の leave.ts で、
// ここは未保存の登録簿の項目への頼み（並べる・聞く・保存する・そろえる・捨てる）を持つ。
// ウィンドウをまたぐ確かめ（アプリの終了など）も、メインから同じ頼みを呼ぶ
import { choose } from "@/foundation/ui/kit/ask";
import { leaveIdOf, leavePlan, leaveQuestions, type LeaveAnswer, type LeaveItem, type LeaveQuestion, type LeaveSave } from "@shared/foundation/leave";
import { unsavedEntries, type SaveResult, type UnsavedEntry } from "./unsaved";

/** 1 つのウィンドウの中だけの確かめで使うウィンドウの番号 */
const HERE = 0;

type Address = Pick<LeaveItem, "key" | "step" | "stamp">;
type Filter = (entry: UnsavedEntry) => boolean;
const everywhere: Filter = () => true;

/** 書きかけのある項目を並べる（同じ文を 2 か所で開いていれば 1 つにまとめる） */
export function listLeave(filter: Filter = everywhere, window = HERE): LeaveItem[] {
  const items = new Map<string, LeaveItem>();
  for (const e of unsavedEntries()) {
    if (!filter(e) || !e.dirty()) continue;
    const item: LeaveItem = { window, key: e.key, step: e.step, title: e.title, stamp: e.stamp(), exit: e.exit, kept: e.kept() };
    const id = leaveIdOf(item);
    if (!items.has(id)) items.set(id, item);
  }
  return [...items.values()];
}

/** いまの項目のうち、並べたときの書きかけのままのもの（描き直しで登録し直されていても、見分けで引く） */
const entriesAt = (at: Address, filter: Filter = everywhere) =>
  unsavedEntries().filter((e) => e.key === at.key && e.step === at.step && filter(e) && e.dirty() && e.stamp() === at.stamp);

/** 違う文のうちの 1 つの呼び名（asking = 聞いているウィンドウ） */
function placeLabel(variant: LeaveItem, variants: readonly LeaveItem[], asking: number): string {
  const mates = variants.filter((v) => v.window === variant.window);
  if (mates.length > 1) return `${mates.indexOf(variant) + 1} つ目に開いたタブの内容を保存`;
  if (variant.window === asking) return "このウィンドウの内容を保存";
  const others = variants.filter((v) => v.window !== asking);
  return others.length > 1 ? `ほかのウィンドウ（${others.indexOf(variant) + 1} つ目）の内容を保存` : "ほかのウィンドウの内容を保存";
}

/** 文書 1 つを保存するか聞く（キャンセルなら null） */
export async function askLeave(q: LeaveQuestion, { action = "", window = HERE, signal }: { action?: string; window?: number; signal?: AbortSignal } = {}): Promise<LeaveAnswer | null> {
  const differs = q.variants.length > 1;
  const picked = await choose<string>({
    title: `「${q.title}」への変更を保存しますか？`,
    message: `${action}${differs ? "2 か所で違う内容を書いています。選ばなかったほうの変更は消えます。" : "保存しないと、変更は消えます。"}`,
    choices: [
      { value: "discard", label: "保存しない" },
      ...(differs ? q.variants.map((v, i) => ({ value: String(i), label: placeLabel(v, q.variants, window) })) : [{ value: "0", label: "保存", primary: true }]),
    ],
    signal,
  });
  if (!picked) return null;
  return picked.value === "discard" ? { kind: "discard" } : { kind: "save", pick: q.variants[Number(picked.value)] };
}

/** 保存する（同じ文を開いているこのウィンドウのほかの所は、filter の外でも保存済みにそろえる）。もう書きかけでなければ、済んだことにする */
export async function saveLeave(at: Address, filter?: Filter): Promise<SaveResult> {
  const [first] = entriesAt(at, filter);
  if (!first) return { ok: true, hash: null };
  const result = await first.save().catch((): SaveResult => ({ ok: false }));
  // 保存を待つ間に書き足した所をそろえると、保存していない文が保存済みになるので、済んでから引き直す
  if (result.ok && result.hash !== null) settleLeave(at, result.hash);
  return result;
}

/** ほかのウィンドウが同じ文を保存した（hash は保存したあとの指紋）: 保存済みにそろえる */
export function settleLeave(at: Address, hash: string): void {
  for (const e of entriesAt(at)) e.settle?.(hash);
}

/** その文が、まだ書きかけのままか */
export const isLeft = (at: Address, filter?: Filter): boolean => entriesAt(at, filter).length > 0;

/**
 * 捨てる（聞いたあとに書き足されたものは、見分けが違うので捨てない）。filter の外で開いている同じ文書は捨てず、控えも残し直す。
 * 返す関数は、捨てたものを戻す
 */
export function discardLeave(items: readonly Address[], filter?: Filter): () => void {
  const undos = items.flatMap((at) => entriesAt(at, filter)).map((e) => e.discard());
  const left = unsavedEntries().filter((e) => e.dirty() && items.some((at) => at.key === e.key && at.step === e.step));
  for (const e of left) e.rekeep?.();
  return () => {
    for (const undo of undos) undo?.();
  };
}

/** 保存を順に行う（1 つでも保存できない・保存したのに同じ文が書きかけのままなら false） */
async function runSaves(saves: readonly LeaveSave[], filter: Filter): Promise<boolean> {
  for (const { item } of saves) {
    const result = await saveLeave(item, filter);
    if (!result.ok || isLeft(item, filter)) return false;
  }
  return true;
}

/**
 * filter に当てはまる、まだ保存していない文書を離れてよいか。文書ごとに「保存 / 保存しない / キャンセル」を聞き、
 * 答えを全部集めてから保存し、最後に捨てる（途中でキャンセル・保存できなければ離れず、「保存しない」と答えたものも残す）。
 * 答えたあとに書き足された文書は聞き直す。action は何をするか（確かめの文の頭に出す 1 文）。書きかけがなければ聞かずに true
 */
export async function confirmLeave(filter: Filter, o: { action?: string } = {}): Promise<boolean> {
  const drops = new Map<string, LeaveItem>();
  for (;;) {
    const items = listLeave(filter).filter((i) => !drops.has(leaveIdOf(i)));
    if (items.length === 0) break;
    const answers: { question: LeaveQuestion; answer: LeaveAnswer }[] = [];
    for (const question of leaveQuestions(items)) {
      const answer = await askLeave(question, o);
      if (!answer) return false;
      answers.push({ question, answer });
    }
    const plan = leavePlan(answers);
    if (!(await runSaves(plan.saves, filter))) return false;
    for (const item of plan.drops) drops.set(leaveIdOf(item), item);
  }
  discardLeave([...drops.values()], filter);
  return true;
}

/**
 * ⌘⇧S: まだ保存していない文書を、1 つずつ順に保存する（ほかで変わっていたときの確かめが重ならないように。本文 → 題名の順）。
 * 保存できた数・できなかった数と、同じ文書のほかの所に残した違う文の数を返す（1 つが失敗しても、ほかは保存する）
 */
export async function saveAll(): Promise<{ saved: number; failed: number; differing: number }> {
  let saved = 0;
  let failed = 0;
  let differing = 0;
  const questions = leaveQuestions(listLeave());
  for (const { item, other } of leavePlan(questions.map((question) => ({ question, answer: { kind: "save", pick: question.items[0] } }))).saves) {
    if ((await saveLeave(item)).ok) saved++;
    else failed++;
    differing += other.length;
  }
  return { saved, failed, differing };
}
