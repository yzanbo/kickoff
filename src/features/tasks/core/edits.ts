// タスクの中身を変える（状態・取消の理由・ステップの確定・ステップ・参考資料・タスク候補の状態）。誰が変えたか（人・AI）を残す。
// AI に許す範囲（確定したステップは足すだけ・聞かずに移せる状態など）は AI のツールが先に確かめ、ここは流れの決まりで確かめる
import { webUrlOf } from "@shared/foundation/linkTarget";
import type { Project } from "@shared/projects/types";
import { TASK_STATE_LABELS, taskNumberLabel, type TaskState } from "@shared/chat/chatTask";
import { aiCanMove, canMove, opensNewRound, proposalApplies } from "@shared/tasks/flow";
import { taskNameOf } from "@shared/tasks/names";
import { parseTaskRefTarget, positiveIdOf, taskRefTarget } from "@shared/tasks/refs";
import { STEP_KIND_LABELS, type StepKind } from "@shared/tasks/steps";
import { CANDIDATE_STATE_LABELS, type Actor, type CandidateItem, type CandidateState, type NewRefBody, type TaskRef, type TaskStep } from "@shared/tasks/types";
import type { Clock } from "@/foundation/core/clock";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import type { TaskRow } from "./db/tasks";
import type { TaskService } from "./service";

export type TaskEdits = ReturnType<typeof createTaskEdits>;

/** 押している最中の確かめ（自分の変更で「済んでいます」にしない） */
interface Except {
  except?: number;
}

const reasonOf = (reason?: string | null): string | null => reason?.trim() || null;

/** フォルダの中を指す相対パスか（絶対パスと、「..」・「.」・空の名前を含むものを断る） */
const isRelativePath = (p: string): boolean => p !== "" && !p.startsWith("/") && p.split("/").every((seg) => seg !== "" && seg !== "." && seg !== "..");

/** 参考資料のタスクを引く（ほかのプロジェクトのものも） */
interface RefFinder {
  task(projectId: number, number: number): TaskRow | undefined;
  /** プロジェクトの名前（ないプロジェクトは null） */
  projectName(projectId: number): string | null;
}

/** 参考資料の先の形をそろえて確かめる（種類ごと）。own = 参考資料を持つタスク。タスクは、ほかのプロジェクト（共通を含む）のものも指せるが、自分自身は断る */
function refTarget(body: NewRefBody, own: TaskRow, find: RefFinder): string {
  const target = body.target.trim();
  switch (body.kind) {
    case "note":
    case "file":
      if (!isRelativePath(target)) throw new Invalid("フォルダの中の相対パスを書いてください");
      return target;
    case "task": {
      const parsed = parseTaskRefTarget(target);
      if (!parsed) throw new Invalid("タスクの番号を書いてください（ほかのプロジェクトのタスクは「プロジェクト ID:番号」）");
      const projectId = parsed.projectId ?? own.project_id;
      const other = projectId === own.project_id ? null : find.projectName(projectId);
      if (projectId !== own.project_id && other === null) throw new Invalid(`プロジェクト ID ${projectId} が見つかりません`);
      const task = find.task(projectId, parsed.number);
      if (!task) throw new Invalid(`タスク ${taskNumberLabel(parsed.number, other)} が見つかりません`);
      if (task.id === own.id) throw new Invalid("タスク自身は参考資料にできません");
      return taskRefTarget(projectId, parsed.number, own.project_id);
    }
    case "chat": {
      const id = positiveIdOf(target);
      if (id === null) throw new Invalid("チャットの ID が正しくありません");
      return String(id);
    }
    case "url": {
      const url = webUrlOf(target);
      if (!url) throw new Invalid("http か https の URL を書いてください");
      return url.href;
    }
  }
}

/** 記録に残す名前を引く（チャット・プロジェクトの機能から借りる） */
export interface EditNames {
  /** チャットの表示の名前（見つからなければ null） */
  chatTitle(chatId: number): string | null;
  /** プロジェクトの名前（見つからなければ null） */
  projectName(projectId: number): string | null;
}

export function createTaskEdits(s: TaskService, clock: Pick<Clock, "iso">, names: EditNames) {
  /** まだ押されていない確かめのうち、いまのタスクに合わなくなったものを「済んでいます」にする */
  const staleProposals = (row: TaskRow, except?: number): void =>
    void s.records.proposals.staleWhere({ taskId: row.id }, (p) => p.id !== except && !proposalApplies(p.payload, { task: row, candidate: null }));
  /** タスク候補の確かめのうち、いまの候補の状態に合わなくなったものを「済んでいます」にする */
  const staleCandidateProposals = (project: Project, rel: string, except?: number): void => {
    const candidate = { state: s.candidates.get(project.id, rel)?.state ?? ("open" as const) };
    s.records.proposals.staleWhere({ projectId: project.id, candidatePath: rel }, (p) => p.id !== except && !proposalApplies(p.payload, { task: null, candidate }));
  };
  /** いまの回のステップ（前の回は直しの前の記録として残すので、変えさせない） */
  const stepOf = (t: TaskRow, stepId: number): TaskStep => {
    const step = s.tasks.steps.get(t.id, stepId);
    if (!step) throw new NotFound("ステップが見つかりません");
    if (step.round !== t.round) throw new Conflict("前の回のステップは変えられません");
    return step;
  };
  /** いまの回の実行のリストのステップの数（実行待ちにできるか） */
  const runSteps = (t: TaskRow): number => s.tasks.stepCountOf(t.id).run?.total ?? 0;
  const refOf = (t: TaskRow, refId: number): TaskRef => {
    const ref = s.tasks.refs.get(t.id, refId);
    if (!ref) throw new NotFound("参考資料が見つかりません");
    return ref;
  };
  const finder: RefFinder = { task: (projectId, number) => s.tasks.get(projectId, number), projectName: names.projectName };
  // 記録には、タスク・チャットの参考資料のそのときの名前（ほかのプロジェクトのタスクはプロジェクトの名前も）を残す（あとで消えても・名前が変わっても、何を足した・外したかが読めるように）
  const refEvent = (project: Project, ref: Pick<TaskRef, "kind" | "target">) => {
    const pointed = ref.kind === "task" ? parseTaskRefTarget(ref.target) : null;
    const projectId = pointed?.projectId ?? project.id;
    const task = pointed ? s.tasks.get(projectId, pointed.number) : undefined;
    const title = task ? taskNameOf(task.folder) : ref.kind === "chat" ? names.chatTitle(Number(ref.target)) : null;
    return { ref_kind: ref.kind, target: ref.target, title, project: pointed && projectId !== project.id ? names.projectName(projectId) : null };
  };
  /** 参考資料を足す前に確かめ、先の形をそろえる（AI のツールが承認を聞く前にも呼ぶ。同じ先がもうあれば断る。ドラッグでまとめて足したときに重ねないように） */
  const prepareRef = (project: Project, number: number, body: NewRefBody): string => {
    const t = s.require(project, number);
    const target = refTarget(body, t, finder);
    const same = s.tasks.refs.list(t.id).find((r) => r.kind === body.kind && r.target === target);
    if (same) throw new Conflict(`もう参考資料にあります（ID ${same.id}）`);
    return target;
  };
  const textOf = (text: string): string => {
    const t = text.trim();
    if (!t) throw new Invalid("ステップの文を書いてください");
    return t;
  };

  /** 実行待ちにする（検討中で、ステップが 1 つ以上あるとき。ステップを確定して実行待ちへ） */
  async function confirm(project: Project, number: number, actor: Actor, opts: Except = {}): Promise<TaskRow> {
    const t = s.require(project, number);
    if (t.state !== "considering") throw new Conflict("検討中のタスクだけを実行待ちにできます");
    if (runSteps(t) === 0) throw new Invalid("実行のステップを 1 つ以上書いてから実行待ちにしてください");
    const now = clock.iso();
    const row = s.tasks.update(t.id, { state: "ready", steps_confirmed_at: now, state_changed_at: now });
    s.records.events.add(t.id, actor, { kind: "state", from: "considering", to: "ready", reason: null });
    staleProposals(row, opts.except);
    await s.afterTaskChange(project, row, { chats: true });
    return row;
  }

  /**
   * 状態を変える（人は canMove、AI は aiCanMove。検討中 → 実行待ちはステップの確定。取消には理由が要る）。検討中へ戻すと確定前になり、
   * 直し（opensNewRound）なら新しい回を始める（前の回のステップは残し、進みと実行待ちにできるかは新しい回で数える）
   */
  async function setState(project: Project, number: number, to: TaskState, actor: Actor, opts: Except & { reason?: string | null } = {}): Promise<TaskRow> {
    const t = s.require(project, number);
    if (t.state === to) return t;
    if (!(actor === "user" ? canMove(t.state, to) : aiCanMove(t.state, to))) throw new Invalid(`${TASK_STATE_LABELS[t.state]}から${TASK_STATE_LABELS[to]}には移せません`);
    if (t.state === "considering" && to === "ready") return confirm(project, number, actor, opts);
    const reason = to === "cancelled" ? reasonOf(opts.reason) : null;
    if (to === "cancelled" && !reason) throw new Invalid("取消の理由を書いてください");
    const row = s.tasks.update(t.id, {
      state: to,
      state_changed_at: clock.iso(),
      ...(reason ? { cancel_reason: reason } : {}),
      ...(to === "considering" ? { steps_confirmed_at: null } : {}),
      ...(opensNewRound(t.state, to) ? { round: t.round + 1 } : {}),
    });
    s.records.events.add(t.id, actor, { kind: "state", from: t.state, to, reason });
    staleProposals(row, opts.except);
    await s.afterTaskChange(project, row, { chats: true });
    return row;
  }

  return {
    confirm,
    setState,
    /** 取消の理由を直す（取消でなくても、次に取消にするときの下書きになる） */
    async setCancelReason(project: Project, number: number, reason: string, actor: Actor): Promise<TaskRow> {
      const t = s.require(project, number);
      const r = reasonOf(reason);
      if (!r) throw new Invalid("理由を書いてください");
      if (r === t.cancel_reason) return t;
      const row = s.tasks.update(t.id, { cancel_reason: r });
      s.records.events.add(t.id, actor, { kind: "cancel_reason", reason: r });
      await s.afterTaskChange(project, row);
      return row;
    },
    steps: {
      /** いまの回の kind のリストに足す（after の後ろ。null なら先頭、undefined なら最後） */
      async add(project: Project, number: number, text: string, after: number | null | undefined, actor: Actor, kind: StepKind = "run"): Promise<TaskStep> {
        const t = s.require(project, number);
        if (after != null && stepOf(t, after).kind !== kind) throw new Invalid(`ID ${after} のステップは${STEP_KIND_LABELS[kind]}のリストにありません`);
        const step = s.tasks.steps.add(t.id, textOf(text), { round: t.round, kind }, after);
        s.records.events.add(t.id, actor, { kind: "step_added", text: step.text });
        await s.afterTaskChange(project, t);
        return step;
      },
      async setText(project: Project, number: number, stepId: number, text: string, actor: Actor): Promise<void> {
        const t = s.require(project, number);
        const next = textOf(text);
        if (stepOf(t, stepId).text === next) return;
        s.tasks.steps.setText(stepId, next);
        s.records.events.add(t.id, actor, { kind: "step_edited", text: next });
        await s.afterTaskChange(project, t);
      },
      /** チェックを入れる・外す（誰がいつを残す。外すと消える） */
      async check(project: Project, number: number, stepId: number, checked: boolean, actor: Actor): Promise<void> {
        const t = s.require(project, number);
        const step = stepOf(t, stepId);
        if ((step.checked_at !== null) === checked) return;
        s.tasks.steps.check(stepId, checked ? actor : null);
        s.records.events.add(t.id, actor, { kind: "step_checked", text: step.text, checked });
        await s.afterTaskChange(project, t);
      },
      /** いまの回のレビューのリストを書き直す（AI がレビューを始める・やり直すとき。確かめは挟まない） */
      async writeReview(project: Project, number: number, texts: readonly string[], actor: Actor): Promise<TaskStep[]> {
        const t = s.require(project, number);
        const written = s.tasks.steps.replaceList(t.id, { round: t.round, kind: "review" }, texts.map(textOf));
        s.records.events.add(t.id, actor, { kind: "review_steps_written", count: written.length });
        await s.afterTaskChange(project, t);
        return written;
      },
      /** 1 つのリストの中で並べ替える（ids はいまの回の同じリストのステップ。ほかのリストの並びは変えない） */
      async reorder(project: Project, number: number, ids: readonly number[], actor: Actor): Promise<void> {
        const t = s.require(project, number);
        const kinds = new Set(ids.map((id) => stepOf(t, id).kind));
        if (kinds.size > 1) throw new Invalid("並べ替えられるのは同じリストのステップだけです");
        const order = () => s.tasks.steps.list(t.id).map((step) => step.id).join(",");
        const before = order();
        s.tasks.steps.reorder(t.id, ids);
        if (order() === before) return;
        s.records.events.add(t.id, actor, { kind: "steps_reordered" });
        await s.afterTaskChange(project, t);
      },
      async remove(project: Project, number: number, stepId: number, actor: Actor): Promise<void> {
        const t = s.require(project, number);
        const step = stepOf(t, stepId);
        s.tasks.steps.remove(stepId);
        s.records.events.add(t.id, actor, { kind: "step_removed", text: step.text });
        await s.afterTaskChange(project, t);
      },
      /** 確かめで押された、確定したステップの書き換え・削除（いまの回の実行のリストだけ。もうないステップと、変わらない文は飛ばす） */
      async applyEdit(project: Project, number: number, remove: readonly number[], replace: readonly { id: number; text: string }[], actor: Actor): Promise<void> {
        const t = s.require(project, number);
        const current = (id: number): TaskStep | undefined => {
          const step = s.tasks.steps.get(t.id, id);
          return step && step.round === t.round && step.kind === "run" ? step : undefined;
        };
        for (const r of replace) {
          const text = r.text.trim();
          const step = current(r.id);
          if (!step || !text || step.text === text) continue;
          s.tasks.steps.setText(r.id, text);
          s.records.events.add(t.id, actor, { kind: "step_edited", text });
        }
        for (const id of remove) {
          const step = current(id);
          if (!step) continue;
          s.tasks.steps.remove(id);
          s.records.events.add(t.id, actor, { kind: "step_removed", text: step.text });
        }
        await s.afterTaskChange(project, t);
      },
    },
    refs: {
      prepare: prepareRef,
      async add(project: Project, number: number, body: NewRefBody, actor: Actor): Promise<TaskRef> {
        const t = s.require(project, number);
        const target = prepareRef(project, number, body);
        const ref = s.tasks.refs.add(t.id, body.kind, target, body.memo?.trim() || null);
        s.records.events.add(t.id, actor, { kind: "ref_added", ...refEvent(project, ref) });
        await s.afterTaskChange(project, t);
        return ref;
      },
      async setMemo(project: Project, number: number, refId: number, memo: string | null, actor: Actor): Promise<void> {
        const t = s.require(project, number);
        const ref = refOf(t, refId);
        const next = memo?.trim() || null;
        if (ref.memo === next) return;
        s.tasks.refs.setMemo(refId, next);
        s.records.events.add(t.id, actor, { kind: "ref_memo", ...refEvent(project, ref), memo: next });
        await s.afterTaskChange(project, t);
      },
      async remove(project: Project, number: number, refId: number, actor: Actor): Promise<void> {
        const t = s.require(project, number);
        const ref = refOf(t, refId);
        s.tasks.refs.remove(refId);
        s.records.events.add(t.id, actor, { kind: "ref_removed", ...refEvent(project, ref) });
        await s.afterTaskChange(project, t);
      },
    },
    candidates: {
      /** タスク候補を完了・取消にする・戻す（番号もフォルダも作らない。取消には理由が要る。戻しても理由は残す） */
      async setState(project: Project, rel: string, state: CandidateState, opts: Except & { reason?: string | null } = {}): Promise<CandidateItem> {
        const item = await s.candidateItem(project, rel);
        if (item.state === state) return item;
        if (state !== "open" && item.state !== "open") throw new Conflict(`${CANDIDATE_STATE_LABELS[item.state]}の候補は、戻してから変えてください`);
        const reason = state === "cancelled" ? reasonOf(opts.reason) : null;
        if (state === "cancelled" && !reason) throw new Invalid("取消の理由を書いてください");
        s.candidates.set(project.id, rel, state, reason ?? undefined);
        staleCandidateProposals(project, rel, opts.except);
        await s.backupCandidate(project);
        s.changed(project, null);
        return s.candidateItem(project, rel);
      },
    },
  };
}
