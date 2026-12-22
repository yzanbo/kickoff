// 書きかけを離れる前の確かめの計画（純粋）。1 つのウィンドウの中だけの確かめ（画面の leaveLocal.ts）と、
// ウィンドウをまたぐ確かめ（メインの leaveSession.ts）が、同じ決まりを使う。
// 順は「答えを全部集める → 保存する → 捨てる」。どこでやめても、捨てる前なら書きかけは元のまま

/** 保存の順（confirm = 保存の途中でもう一度確かめが出るもの / body = 本文 / name = 題名。題名を先に変えると本文の保存先がなくなる） */
export const LEAVE_STEPS = ["confirm", "body", "name"] as const;
export type LeaveStep = (typeof LEAVE_STEPS)[number];

/** アプリを終えるときの扱い（ask = 聞く / keep = 控えに残るので聞かない） */
export type LeaveExit = "ask" | "keep";

/** 書きかけ 1 つ（文の中身は持たない。同じウィンドウで同じ文を 2 か所に開いていれば 1 つにまとめてある） */
export interface LeaveItem {
  /** 持っているウィンドウ（メインの付けた番号。1 つのウィンドウの中だけの確かめでは 0） */
  window: number;
  /** 文書の見分け */
  key: string;
  step: LeaveStep;
  title: string;
  /** いまの文の見分け（stampOf。答えたあとの書き足しと、2 か所の文の違いを見る） */
  stamp: string;
  exit: LeaveExit;
  /** いまの文が控えに残っているか */
  kept: boolean;
}

/** 文書 1 つへの問い（本文と題名はまとめて 1 回だけ聞く） */
export interface LeaveQuestion {
  key: string;
  title: string;
  items: LeaveItem[];
  /** 文が違う所（2 つ以上あれば、どれを残すかを聞く。同じ文なら 1 つ） */
  variants: LeaveItem[];
}

/** 答え（save = 保存する。文が違えば pick の所のもの / discard = 保存しない） */
export type LeaveAnswer = { kind: "save"; pick: LeaveItem } | { kind: "discard" };

/** 保存 1 つ（item を保存し、same は同じ文なので保存済みにそろえ、other は違う文なので捨てる） */
export interface LeaveSave {
  item: LeaveItem;
  same: LeaveItem[];
  other: LeaveItem[];
}

const unitOf = (i: LeaveItem) => `${i.step}\n${i.key}`;
/** 書きかけの見分け（書き足されたら別のものになる） */
export const leaveIdOf = (i: Pick<LeaveItem, "step" | "key" | "stamp">): string => `${i.step}\n${i.key}\n${i.stamp}`;

/** アプリを終えるときに聞くもの（控えに残っていないものは、残る扱いの文書でも聞く） */
export const mustAskOnExit = (i: LeaveItem): boolean => i.exit === "ask" || !i.kept;
/** 聞けずに終わると消えるもの */
export const lostOnExit = (i: LeaveItem): boolean => !i.kept;

function groupBy<T>(list: readonly T[], keyOf: (value: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const value of list) {
    const key = keyOf(value);
    const group = groups.get(key);
    if (group) group.push(value);
    else groups.set(key, [value]);
  }
  return [...groups.values()];
}

/** 文書ごとの問いにまとめる（並びは見つけた順） */
export function leaveQuestions(items: readonly LeaveItem[]): LeaveQuestion[] {
  return groupBy(items, (i) => i.key).map((list) => {
    // 文の違いは同じ種類（本文どうし・題名どうし）で比べる。種類どうしの stamp が違うのは当たり前なので数えない
    const differing = groupBy(list, unitOf)
      .map((unit) => groupBy(unit, (i) => i.stamp).map(([first]) => first))
      .find((variants) => variants.length > 1);
    return { key: list[0].key, title: list[0].title, items: list, variants: differing ?? [list[0]] };
  });
}

/** 答えから、保存するもの（confirm → body → name の順）と、最後に捨てるもの */
export function leavePlan(answers: readonly { question: LeaveQuestion; answer: LeaveAnswer }[]): { saves: LeaveSave[]; drops: LeaveItem[] } {
  const saves: LeaveSave[] = [];
  const drops: LeaveItem[] = [];
  for (const { question, answer } of answers) {
    if (answer.kind === "discard") {
      drops.push(...question.items);
      continue;
    }
    const { pick } = answer;
    for (const unit of groupBy(question.items, unitOf)) {
      const item = unit.find((i) => i.window === pick.window && i.stamp === pick.stamp) ?? unit.find((i) => i.window === pick.window) ?? unit[0];
      const rest = unit.filter((i) => i !== item);
      const other = rest.filter((i) => i.stamp !== item.stamp);
      saves.push({ item, same: rest.filter((i) => i.stamp === item.stamp), other });
      drops.push(...other);
    }
  }
  saves.sort((a, b) => LEAVE_STEPS.indexOf(a.item.step) - LEAVE_STEPS.indexOf(b.item.step));
  return { saves, drops };
}

/** 文の短い見分け（53 ビットのハッシュと長さ。中身をメインプロセスへ渡さずに比べるため） */
export function stampOf(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${text.length}:${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}
