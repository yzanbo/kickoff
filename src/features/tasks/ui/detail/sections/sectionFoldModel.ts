// 1 件の画面の欄の開閉の計算。作業の欄は、覚えた開閉をその状態のあいだだけ使う（状態が変わったら初めの形に戻す。ずっと覚えると、進むたびに
// 開いた欄が増え、閉じた欄はその作業の番になっても閉じたままになるため。状態の名前だと、2 回目の同じ状態に 1 回目の
// 開閉が戻るので、その状態になった時刻で見分ける）。資料の欄と記録は、状態が変わっても覚えたまま
import type { SectionFolds } from "@/features/tasks/ui/storedSectionFolds";
import { WORK_SECTIONS, type RestSection, type WorkSection } from "./workSectionModel";

export type DetailSection = WorkSection | RestSection;

const isWork = (section: DetailSection): boolean => (WORK_SECTIONS as readonly string[]).includes(section);

/** 欄が開いているか（at = いまの状態になった時刻） */
export function sectionOpenOf(folds: SectionFolds | null, at: string, section: DetailSection, defaultOpen: boolean): boolean {
  if (folds === null) return defaultOpen;
  if (!isWork(section)) return folds.rest[section] ?? defaultOpen;
  return folds.at === at ? (folds.work[section] ?? defaultOpen) : defaultOpen;
}

/** 欄の開閉を覚える（前の状態のときに覚えた作業の欄の分は捨てる） */
export function withSectionOpen(folds: SectionFolds | null, at: string, section: DetailSection, open: boolean): SectionFolds {
  const work = folds?.at === at ? folds.work : {};
  const rest = folds?.rest ?? {};
  return isWork(section) ? { at, work: { ...work, [section]: open }, rest } : { at, work, rest: { ...rest, [section]: open } };
}

/** 欄や回の初めの値（at = いまの状態になった時刻） */
export interface KeptDefault {
  at: string;
  open: boolean;
}

/**
 * 初めの値を、同じ状態のあいだは「開く」から「閉じる」へ変えない。残りの指摘・☑ があるときに開く欄と回は、その最後の 1 件を操作した途端に閉じて、
 * 元に戻す所まで隠れるため。変わらなければ prev をそのまま返す
 */
export function keptDefaultOf(prev: KeptDefault, at: string, open: boolean): KeptDefault {
  if (prev.at !== at) return { at, open };
  return open && !prev.open ? { at, open } : prev;
}

/** 初めの値が変わって閉じるとき（自分で押したのではない）に、開いたままにするか。中に書きかけがあれば、閉じると消えるので残す */
export const keepsOpen = (now: boolean, hasDraft: boolean): boolean => !now && hasDraft;
