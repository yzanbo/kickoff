import { useRef, useState, type KeyboardEvent } from "react";
import type { Approval, Question } from "@shared/chat/approvalTypes";
import { matchDigitOf } from "@/foundation/ui/commands";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { conversationKeys } from "@/features/conversation/ui/keys";
import { storage } from "@/features/conversation/ui/storage";
import { buildAnswers, SKIP_MESSAGE } from "./questionAnswers";
import { currentOf, keyPick, NO_QUESTION_LIVE, questionDraftOf, questionFormOf, questionLiveOf, reduceQuestionForm, type QuestionFormAction, type QuestionLive } from "./questionForm";
import { readApprovalDraft, useApprovalDraft, writeApprovalDraft } from "./approvalDraftStore";
import type { ApprovalDraft } from "@/features/conversation/ui/storedApprovalDrafts";
import { useResolve } from "./useResolveApproval";

const questionDraft = (d: ApprovalDraft | undefined) => (d?.kind === "question" ? d : undefined);
const sameLive = (a: QuestionLive, b: QuestionLive) =>
  a.peeks.length === b.peeks.length && a.peeks.every((p, i) => p === b.peeks[i]) && a.uploading.length === b.uploading.length && a.uploading.every((u, i) => u === b.uploading[i]);

/**
 * 質問のカードの状態と操作（状態の移り変わりは questionForm.ts、答えの組み立ては questionAnswers.ts）。
 * 選んだ選択肢・「その他」の文と添付・いまの質問の位置・たたんだかは承認の書きかけの店（approvalDraftStore.ts）に残し、
 * カードが外れても（タブ・画面を替えた・開き直した）戻す。図を見ている選択肢とアップロードの途中かはこの中だけに持つ。
 * 質問が 2 つ以上なら、出し方（1 問ずつ / すべて）を設定に覚える
 */
export function useQuestionForm(approval: Approval) {
  const questions = (approval.input.questions as Question[] | undefined) ?? [];
  const { id, chat_id: chatId } = approval;
  const { sending, error, resolve } = useResolve(approval);
  const [layout, setLayout] = useSetting(storage.settings.questionLayout);
  const stepped = layout === "steps" && questions.length > 1;
  const stored = questionDraft(useApprovalDraft(chatId, id));
  const [live, setLive] = useState(NO_QUESTION_LIVE);
  /** 同じ操作の中で続けて当てるとき（欄に入って「その他」を選び、そのまま文を書くなど）に、描き直しを待たずに前の結果から当てる */
  const liveRef = useRef(live);
  const form = questionFormOf(stored, live);
  const ctx = { questions, stepped };
  const dispatch = (action: QuestionFormAction) => {
    const prev = questionFormOf(questionDraft(readApprovalDraft(chatId, id)), liveRef.current);
    const next = reduceQuestionForm(prev, action, ctx);
    if (next === prev) return;
    writeApprovalDraft(chatId, id, () => questionDraftOf(next));
    const nextLive = questionLiveOf(next);
    if (sameLive(nextLive, liveRef.current)) return;
    liveRef.current = nextLive;
    setLive(nextLive);
  };
  const current = currentOf(form, questions.length);
  const built = buildAnswers(questions, form.entries);
  const isLast = current >= questions.length - 1;

  const answer = () => {
    if (!sending && built.complete) void resolve({ action: "answer", answers: built.answers, ...(Object.keys(built.attachments).length > 0 ? { attachments: built.attachments } : {}) });
  };
  /** 次へ（いまの質問に答えていれば。最後なら回答） */
  const next = () => {
    if (!built.answered[current]) return;
    if (isLast) answer();
    else dispatch({ type: "step", index: current + 1 });
  };
  const skip = () => void resolve({ action: "deny", message: SKIP_MESSAGE });
  /** 選択肢を選ぶキー（既定は 1〜9）で、いまの質問の選択肢を選ぶ（押したキーの文字でなく、数字のキーの位置で選ぶ） */
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const action = keyPick(matchDigitOf(e, conversationKeys.pickChoice), form, ctx, { inField: Boolean((e.target as HTMLElement).closest("textarea, input[type=text]")) });
    if (!action) return;
    e.preventDefault();
    dispatch(action);
  };

  return { questions, form, current, stepped, isLast, layout, setLayout, sending, error, ...built, dispatch, answer, next, skip, onKeyDown };
}
