// 質問のカードの状態（純粋）: いまの質問・たたんだか・質問ごとの入力と図を見ている選択肢。入力は質問の位置をキーに持つ。
// 残すのは storedApprovalDrafts.ts の QuestionDraft（図を見ている選択肢とアップロードの途中は画面を開いている間だけ = QuestionLive）
import type { Question } from "@shared/chat/approvalTypes";
import { OTHER, type OtherFiles, type QuestionPick } from "./questionAnswers";
import type { QuestionDraft } from "@/features/conversation/ui/storedApprovalDrafts";

/** 1 問の入力と、図を見ている選択肢（乗せた・ピントのある選択肢のラベル） */
export interface QuestionEntry extends QuestionPick {
  peek: string | null;
}

export interface QuestionForm {
  /** 1 問ずつのときの、いまの質問の位置（質問の数より大きければ最後の質問） */
  step: number;
  /** たたんだ（見出しといまの質問の 1 行だけ。入力は残す） */
  folded: boolean;
  /** 質問ごとの入力（位置の順。まだ触っていない質問は undefined） */
  entries: readonly (QuestionEntry | undefined)[];
}

export type QuestionFormAction =
  | { type: "toggle"; index: number; label: string }
  | { type: "other"; index: number; text: string }
  | { type: "files"; index: number; files: OtherFiles }
  | { type: "peek"; index: number; label: string | null }
  | { type: "step"; index: number }
  | { type: "fold"; folded: boolean };

/** 当てるときに要る質問と出し方（stepped = 1 問ずつ進める） */
export interface QuestionFormContext {
  questions: readonly Question[];
  stepped: boolean;
}

export const EMPTY_QUESTION_FORM: QuestionForm = { step: 0, folded: false, entries: [] };
const EMPTY_ENTRY: QuestionEntry = { selected: [], other: "", files: null, peek: null };

/** いまの質問の位置 */
export const currentOf = (form: QuestionForm, count: number): number => Math.max(0, Math.min(form.step, count - 1));

const withEntry = (form: QuestionForm, index: number, change: (e: QuestionEntry) => QuestionEntry): QuestionForm => {
  const before = form.entries[index] ?? EMPTY_ENTRY;
  const after = change(before);
  if (after === before) return form;
  const entries = [...form.entries];
  entries[index] = after;
  return { ...form, entries };
};

/** 選ぶ（1 つ選ぶ質問は選び直し、複数選ぶ質問は付け外し）。1 問ずつのとき、1 つ選ぶ質問で選択肢を選んだら次の質問へ（「その他」は書いてから進む） */
function toggle(form: QuestionForm, index: number, label: string, { questions, stepped }: QuestionFormContext): QuestionForm {
  const q = questions[index];
  if (!q) return form;
  const next = withEntry(form, index, (e) => ({
    ...e,
    selected: !q.multiSelect ? [label] : e.selected.includes(label) ? e.selected.filter((l) => l !== label) : [...e.selected, label],
  }));
  return stepped && !q.multiSelect && label !== OTHER && index < questions.length - 1 ? { ...next, step: index + 1 } : next;
}

/** 添付を足した・アップロードし始めた（前になかった添付があるか、アップロードの途中） */
const filesGrew = (before: OtherFiles | null, after: OtherFiles): boolean =>
  after.uploading || after.attachments.some((a) => !before?.attachments.some((b) => b.id === a.id));

/** 「その他」を選ぶ（選んでいなければ。1 つ選ぶ質問ではほかの選択を外す） */
const pickOther = (e: QuestionEntry, q: Question): QuestionEntry =>
  e.selected.includes(OTHER) ? e : { ...e, selected: q.multiSelect ? [...e.selected, OTHER] : [OTHER] };

export function reduceQuestionForm(form: QuestionForm, action: QuestionFormAction, ctx: QuestionFormContext): QuestionForm {
  switch (action.type) {
    case "toggle":
      return toggle(form, action.index, action.label, ctx);
    case "other":
      return withEntry(form, action.index, (e) => ({ ...e, other: action.text }));
    case "files": {
      const q = ctx.questions[action.index];
      // ドラッグで添付したとき（欄に入らずに添付した）も「その他」を選ぶ（選ばないと添付が回答に入らない）。
      // 残していた添付を欄に戻しただけのときは選び直さない（複数選ぶ質問で外した「その他」を、画面に戻るたびに選ばないように）
      return withEntry(form, action.index, (e) => {
        const next = { ...e, files: action.files };
        return q && filesGrew(e.files, action.files) ? pickOther(next, q) : next;
      });
    }
    case "peek":
      return withEntry(form, action.index, (e) => (e.peek === action.label ? e : { ...e, peek: action.label }));
    case "step":
      return { ...form, step: action.index };
    case "fold":
      return { ...form, folded: action.folded };
  }
}

/**
 * 選択肢を選ぶキー（conversationKeys.pickChoice。既定は 1〜9）で押した数字の何番目か（nth。0 から。どれでもなければ -1）から、選ぶいまの質問の選択肢
 * （数字の n で n 番目。1 問ずつ・質問が 1 つのときだけ。文を書いている欄では効かせない）。選ばないなら null
 */
export function keyPick(nth: number, form: QuestionForm, ctx: QuestionFormContext, { inField }: { inField: boolean }): QuestionFormAction | null {
  if (nth < 0 || inField) return null;
  if (ctx.questions.length > 1 && !ctx.stepped) return null;
  const current = currentOf(form, ctx.questions.length);
  const option = ctx.questions[current]?.options[nth];
  if (!option) return null;
  return { type: "toggle", index: current, label: option.label };
}

/** 画面を開いている間だけ持つもの（質問の位置の順の、図を見ている選択肢と「その他」の添付をアップロードしている途中か） */
export interface QuestionLive {
  peeks: readonly (string | null)[];
  uploading: readonly boolean[];
}

export const NO_QUESTION_LIVE: QuestionLive = { peeks: [], uploading: [] };

/** 残した書きかけ（なければ undefined）と、画面を開いている間だけのものから、カードの状態を作る */
export function questionFormOf(draft: QuestionDraft | undefined, live: QuestionLive): QuestionForm {
  const count = Math.max(draft?.entries.length ?? 0, live.peeks.length, live.uploading.length);
  const entries = Array.from({ length: count }, (_, i): QuestionEntry | undefined => {
    const stored = draft?.entries[i] ?? null;
    const peek = live.peeks[i] ?? null;
    const uploading = live.uploading[i] ?? false;
    if (!stored && peek === null && !uploading) return undefined;
    const attachments = stored?.attachments ?? [];
    return { selected: stored?.selected ?? [], other: stored?.other ?? "", files: attachments.length > 0 || uploading ? { attachments, uploading } : null, peek };
  });
  return { step: draft?.step ?? 0, folded: draft?.folded ?? false, entries };
}

/** カードの状態から残す書きかけ（添付はアップロードできたものだけ） */
export function questionDraftOf(form: QuestionForm): QuestionDraft {
  return {
    kind: "question",
    step: form.step,
    folded: form.folded,
    entries: form.entries.map((e) => (e ? { selected: [...e.selected], other: e.other, attachments: [...(e.files?.attachments ?? [])] } : null)),
  };
}

/** カードの状態から、画面を開いている間だけ持つもの */
export const questionLiveOf = (form: QuestionForm): QuestionLive => ({
  peeks: form.entries.map((e) => e?.peek ?? null),
  uploading: form.entries.map((e) => e?.files?.uploading ?? false),
});
