// レビュー指摘の操作（足す・状態・☑・チップ・答え）。決まりは findingModel.ts と @shared/tasks/findings。
// 完了した回の件数は変えず、レビュー中に登録・再指摘した分だけ、その側の進行中の回に紐づける。AI の登録・再指摘はレビューの作業なので、
// 回が始まる前なら回を始めてから書く。人の操作は、回が始まる前ならレビューの外の操作として回に付けず、回も始めない。
// どの操作も 1 つのトランザクションで書き、修正の状態のあいだは修正の記録の対象を ☑ に合わせる（fixTargets.ts）
import type { Project } from "@shared/projects/types";
import { taskPhaseOf } from "@shared/chat/chatTask";
import { fixScopeOf, inFixScope, sideOfPhase } from "@shared/tasks/findings";
import {
  REVIEW_SIDE_LABELS,
  reviewingSideOf,
  type FindingAnswerBody,
  type FindingAnswerVia,
  type FindingPatch,
  type FindingStatus,
  type NewFindingBody,
  type ReviewWorkplace,
  type TaskReview,
  type TaskReviewFinding,
} from "@shared/tasks/reviews";
import type { Actor, TaskEventDetail } from "@shared/tasks/types";
import type { Clock } from "@/foundation/core/clock";
import { tx } from "@/foundation/core/db/tx";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import type { FindingChip } from "./db/findings";
import type { TaskRow } from "./db/tasks";
import { answerNoteOf, answerOfBody, chipOfInput, reopenEffectOf, reopenKindOf, type ChipInput } from "./findingModel";
import { syncFixRecord } from "./fixTargets";
import type { ReviewEdits } from "./reviewEdits";
import { partForSide } from "./reviewRoundModel";
import type { TaskService } from "./service";

const trimmed = (value: string | null | undefined): string | null => value?.trim() || null;

/** 人が＋で足した指摘のチップ（AI に任せてよい。人が書いた中身をそのまま直す中身にできるので ☑ も付ける） */
const HUMAN_CHIP: FindingChip = { needsHuman: false, question: null, options: null, skipReason: null };

export const CHECK_ONLY_OPEN = "☑ は未対応の指摘にだけ付けられます";

/** 指定した ID 群がそのタスクの未対応の指摘であることを確かめ、重複を除いた ID を返す */
export function validateFixFindingIds(s: TaskService, t: TaskRow, rawIds: readonly number[] | undefined): number[] {
  const ids = [...new Set(rawIds ?? [])];
  if (ids.length === 0) throw new Invalid("修正する未対応のレビュー指摘を 1 件以上選んでください");
  for (const id of ids) {
    const f = s.reviews.getFinding(t.id, id);
    if (!f) throw new Invalid(`レビュー指摘 ID ${id} がこのタスクに見つかりません`);
    if (f.status !== "open") throw new Conflict(`レビュー指摘 ID ${id}「${f.title}」は未対応ではないため ☑ を付けられません`);
  }
  return ids;
}

export function createFindingEdits(s: TaskService, reviews: Pick<ReviewEdits, "ensure">, clock: Pick<Clock, "iso">) {
  /** 紐づけるレビューの回（レビュー中だけ。AI は回が始まる前なら始め、人は始まっている回だけ。workplace は AI を呼んだチャットの作業場所） */
  const roundFor = async (project: Project, t: TaskRow, actor: Actor, workplace: ReviewWorkplace | null): Promise<TaskReview | undefined> => {
    const side = reviewingSideOf(t.state);
    if (side === null) return undefined;
    return actor === "ai" ? reviews.ensure(project, t.number, workplace, "レビュー指摘を書け") : s.reviews.startedReview(t.id, side);
  };

  /** 書く操作を 1 つのトランザクションで流し（修正の記録の対象を ☑ に合わせる）、確定後に控えと知らせを出す */
  async function commit<T>(project: Project, number: number, fn: (t: TaskRow) => T): Promise<T> {
    const done = tx(
      s.db,
      () => {
        const t = s.require(project, number);
        const result = fn(t);
        syncFixRecord(s, t);
        return { t, result };
      },
      "immediate",
    );
    await s.afterTaskChange(project, done.t);
    return done.result;
  }

  const findingOf = (t: TaskRow, findingId: number): TaskReviewFinding => {
    const f = s.reviews.getFinding(t.id, findingId);
    if (!f) throw new NotFound("レビュー指摘が見つかりません");
    return f;
  };
  const event = (t: TaskRow, actor: Actor, detail: TaskEventDetail) => s.records.events.add(t.id, actor, detail);
  const editEvent = (t: TaskRow, actor: Actor, f: TaskReviewFinding, change: Extract<TaskEventDetail, { kind: "finding_edit" }>["change"], answer: string | null = null) =>
    event(t, actor, { kind: "finding_edit", title: f.title, change, answer });

  /** 状態を変える（未対応へ戻すときの ☑・答え・チップは findingModel の reopenEffectOf。直し終えたら ☑ は店が外す） */
  function changeStatus(t: TaskRow, f: TaskReviewFinding, status: FindingStatus, note: string | null, actor: Actor, active: TaskReview | undefined, chip: ChipInput) {
    const reopen = status === "open" ? reopenEffectOf(reopenKindOf(actor, f.status, active !== undefined), chip) : undefined;
    const updated = s.reviews.updateFindingStatus(t.id, f.id, {
      status,
      note,
      reviewId: active?.id ?? null,
      actor,
      selected: reopen?.selected,
      clearAnswer: reopen?.clearAnswer,
      chip: reopen?.chip,
    });
    event(t, actor, { kind: "finding_status", title: updated.title, from: f.status, to: updated.status, note });
    return updated;
  }

  /** 答えを書く（「直さない」はすぐ見送り: 理由は AI が書いた理由、なければ note。ほかは ☑ を付け、直す AI はその答えに従う） */
  function writeAnswer(t: TaskRow, f: TaskReviewFinding, body: FindingAnswerBody, note: string | null, via: FindingAnswerVia, actor: Actor) {
    if (f.status !== "open") throw new Invalid("答えられるのは未対応の指摘だけです");
    const answer = answerOfBody(f, body, via, clock.iso());
    const skip = answer.kind === "skip";
    const reason = skip ? (f.skip_reason ?? note) : null;
    if (skip && reason === null) throw new Invalid("見送りの理由を書いてください（この指摘の「直さない」には理由がありません）");
    const text = answerNoteOf(f, answer);
    const answered = s.reviews.setAnswer(t.id, f.id, { answer, note: text, selected: !skip, actor });
    editEvent(t, actor, answered, "answered", text);
    return skip ? changeStatus(t, answered, "wont_fix", reason, actor, undefined, {}) : answered;
  }

  function setChecked(t: TaskRow, f: TaskReviewFinding, selected: boolean, actor: Actor) {
    if (selected && f.status !== "open") throw new Invalid(CHECK_ONLY_OPEN);
    if (f.selected_for_fix === selected) return f;
    s.reviews.setSelection(t.id, [f.id], selected);
    editEvent(t, actor, f, selected ? "checked" : "unchecked");
    return findingOf(t, f.id);
  }

  function setChip(t: TaskRow, f: TaskReviewFinding, needsHuman: boolean, actor: Actor) {
    if (f.needs_human === needsHuman) return f;
    const updated = s.reviews.setNeedsHuman(t.id, f.id, needsHuman, actor);
    editEvent(t, actor, updated, needsHuman ? "needs_human" : "ai_ok");
    return updated;
  }

  return {
    /**
     * レビュー指摘を足す（レビュー中なら、その側の回に紐づけ、ほかは回なし）。側は回の側、回がなければ足したときの大グループで決める。
     * 部分は実装側だけ（省けばコード）。チップは AI が書き（chip）、人が足したものは「AI に任せてよい」。AI に任せてよいものには ☑ を付ける
     */
    async add(project: Project, number: number, body: NewFindingBody, actor: Actor, workplace: ReviewWorkplace | null = null, chip: ChipInput = {}): Promise<TaskReviewFinding> {
      const t = s.require(project, number);
      const title = trimmed(body.title);
      if (!title) throw new Invalid("レビュー指摘のタイトルを書いてください");
      // 回を始める前に確かめる（書けない指摘のために回を始めないため）
      const written = actor === "ai" ? chipOfInput(chip) : HUMAN_CHIP;
      const active = await roundFor(project, t, actor, workplace);
      const side = active?.side ?? sideOfPhase(taskPhaseOf(t.state));
      return commit(project, number, (row) => {
        const finding = s.reviews.addFinding(row.id, {
          reviewId: active?.id ?? null,
          side,
          part: partForSide(side, body.part),
          title,
          body: body.body?.trim() ?? "",
          evidence: trimmed(body.evidence),
          chip: written,
          selected: !written.needsHuman,
          actor,
        });
        event(row, actor, { kind: "finding_added", title: finding.title, review_side: finding.first_review_side, review_number: finding.first_review_number });
        return finding;
      });
    },

    /**
     * レビュー指摘を変える（書いた項目だけ。答え → 状態 → チップ → ☑ の順に当てる）。見送りには理由が要る（AI は人に頼まれたときだけ。案内で守る。
     * 「そのほか」の答えのある指摘を AI が理由なしで見送るときは、その答えを理由にする）。レビュー中の未対応戻しは、その側の回に再指摘として記録する。
     * chip は AI が未対応へ戻すときに書き直すチップと問い
     */
    async update(
      project: Project,
      number: number,
      findingId: number,
      patch: FindingPatch,
      actor: Actor,
      workplace: ReviewWorkplace | null = null,
      chip: ChipInput = {},
    ): Promise<TaskReviewFinding> {
      const t = s.require(project, number);
      const current = findingOf(t, findingId);
      if (patch.answer !== undefined && patch.status !== undefined) throw new Invalid("答えと状態は一緒に変えられません");
      const otherAnswer = current.answer?.kind === "other" ? current.answer.text : null;
      const note = trimmed(patch.note) ?? (patch.status === "wont_fix" && actor === "ai" ? otherAnswer : null);
      if (patch.status === "wont_fix" && !note) throw new Invalid("見送りの理由を書いてください");
      if (patch.status === "fixed" && actor === "ai" && !note) throw new Invalid("修正内容を note に書いてください");
      const active = patch.status === "open" ? await roundFor(project, t, actor, workplace) : undefined;
      return commit(project, number, (row) => {
        let f = findingOf(row, findingId);
        if (patch.answer !== undefined) f = writeAnswer(row, f, patch.answer, note, "screen", actor);
        // 既に同じ状態で、レビュー中の再指摘でもなければ状態は変えない
        if (patch.status !== undefined && (f.status !== patch.status || (patch.status === "open" && active))) f = changeStatus(row, f, patch.status, note, actor, active, chip);
        if (patch.needs_human !== undefined) f = setChip(row, f, patch.needs_human, actor);
        if (patch.selected_for_fix !== undefined) f = setChecked(row, f, patch.selected_for_fix, actor);
        return f;
      });
    },

    /** チャットで受けた答えを書く（AI のツール。画面で答えたときと同じ動き: 「直さない」はすぐ見送り、ほかは ☑） */
    async answer(project: Project, number: number, findingId: number, body: FindingAnswerBody, note: string | null, actor: Actor): Promise<TaskReviewFinding> {
      return commit(project, number, (t) => writeAnswer(t, findingOf(t, findingId), body, trimmed(note), "chat", actor));
    },

    /** 直す範囲の未対応の ☑ をまとめて付ける・外す（［すべてチェック］・［チェックをすべて外す］。範囲の外の ☑ には触らない）。変わった数を返す */
    async selectAll(project: Project, number: number, selected: boolean, actor: Actor): Promise<number> {
      return commit(project, number, (t) => {
        const scope = fixScopeOf(t.state);
        const ids = s.reviews.listFindings(t.id).flatMap((f) => (f.status === "open" && inFixScope(scope, f) ? [f.id] : []));
        const changed = s.reviews.setSelection(t.id, ids, selected);
        if (changed.length > 0) event(t, actor, { kind: "findings_checked", count: changed.length, checked: selected });
        return changed.length;
      });
    },

    /**
     * 直す範囲の中で、選んだ指摘だけに ☑ を付け直す（「この指摘だけ直して」。範囲の外の ☑ には触らない: 仕様の大グループで頼んでも、実装側の ☑ は残すため）。
     * 選べるのは範囲の中の未対応だけ
     */
    async selectOnly(project: Project, number: number, findingIds: readonly number[], actor: Actor): Promise<TaskReviewFinding[]> {
      return commit(project, number, (t) => {
        const ids = [...new Set(findingIds)];
        if (ids.length === 0) throw new Invalid("☑ を付ける指摘を 1 件以上選んでください");
        const scope = fixScopeOf(t.state);
        const findings = s.reviews.listFindings(t.id);
        for (const id of ids) {
          const f = findings.find((x) => x.id === id);
          if (!f) throw new Invalid(`レビュー指摘 ID ${id} がこのタスクに見つかりません`);
          if (f.status !== "open") throw new Invalid(`レビュー指摘 ID ${id}「${f.title}」は未対応ではありません（${CHECK_ONLY_OPEN}）`);
          if (!inFixScope(scope, f)) throw new Invalid(`レビュー指摘 ID ${id}「${f.title}」は直す範囲（${scope.map((side) => REVIEW_SIDE_LABELS[side]).join("・")}の指摘）の外です`);
        }
        const others = findings.flatMap((f) => (f.status === "open" && inFixScope(scope, f) && !ids.includes(f.id) ? [f.id] : []));
        s.reviews.setSelection(t.id, others, false);
        s.reviews.setSelection(t.id, ids, true);
        event(t, actor, { kind: "findings_checked", count: ids.length, checked: true });
        return s.reviews.listFindings(t.id).filter((f) => ids.includes(f.id));
      });
    },
  };
}
