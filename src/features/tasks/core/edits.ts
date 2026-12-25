// タスクの中身を変える（状態・取消の理由・ステップ・参考資料・タスク候補の状態）。誰が変えたか（人・AI）を残す。
// AI に許す範囲（チェックの付いたステップは変えないなど）は AI のツールが先に確かめ、ここは流れの決まりで確かめる
import { webUrlOf } from "@shared/foundation/linkTarget";
import type { Project } from "@shared/projects/types";
import { taskNumberLabel } from "@shared/chat/chatTask";
import { proposalApplies } from "@shared/tasks/flow";
import { taskNameOf } from "@shared/tasks/names";
import { parseTaskRefTarget, positiveIdOf, taskRefTarget } from "@shared/tasks/refs";
import { CANDIDATE_STATE_LABELS, type Actor, type CandidateItem, type CandidateState, type NewRefBody, type TaskRef } from "@shared/tasks/types";
import type { Clock } from "@/foundation/core/clock";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import type { TaskRow } from "./db/tasks";
import { createFindingEdits } from "./findingEdits";
import { createGitHubLinkEdits } from "./githubLinkEdits";
import { createReviewEdits } from "./reviewEdits";
import type { TaskService } from "./service";
import { createStateEdits } from "./stateEdits";
import { createStepEdits } from "./stepEdits";
import type { TaskStoppedWork } from "./stoppedWork";
import { createViewpointEdits } from "./viewpointEdits";
import { createWaitEdits } from "./waitEdits";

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

/** 記録に残す名前と、チャットの様子を引く（チャット・プロジェクトの機能から借りる） */
export interface EditNames {
  /** チャットの表示の名前（見つからなければ null） */
  chatTitle(chatId: number): string | null;
  /** プロジェクトの名前（見つからなければ null） */
  projectName(projectId: number): string | null;
  /** チャットが残っていて、タスクと同じプロジェクトにあり、ほかのタスクにつながっていないか */
  freeFor(chatId: number, task: Pick<TaskRow, "id" | "project_id">): boolean;
  /** チャットが、いまそのタスクにつながっているか */
  linkedTo(chatId: number, taskId: number): boolean;
}

export function createTaskEdits(s: TaskService, clock: Pick<Clock, "iso">, names: EditNames, stopped: TaskStoppedWork) {
  const states = createStateEdits(s, clock, stopped, names);
  const reviews = createReviewEdits(s, clock);
  const findings = createFindingEdits(s, reviews, clock);
  const githubLinks = createGitHubLinkEdits(s);
  const waits = createWaitEdits(s);
  /** タスク候補の確かめのうち、いまの候補の状態に合わなくなったものを「済んでいます」にする */
  const staleCandidateProposals = (project: Project, rel: string, except?: number): void => {
    const candidate = { state: s.candidates.get(project.id, rel)?.state ?? ("open" as const) };
    s.records.proposals.staleWhere({ projectId: project.id, candidatePath: rel }, (p) => p.id !== except && !proposalApplies(p.payload, { task: null, candidate }));
  };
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

  return {
    setState: states.setState,
    closeDone: states.closeDone,
    checkMove: states.checkMove,
    checkAsk: states.checkAsk,
    recordImplWorkplace: states.recordImplWorkplace,
    setImplWorkplace: states.setImplWorkplace,
    startMove: states.startMove,
    finishStartMove: states.finishStartMove,
    undoStartMove: states.undoStartMove,
    rollbackStartMove: states.rollbackStartMove,
    reservedGone: states.reservedGone,
    reserveRequest: states.reserveRequest,
    setWorker: states.setWorker,
    claimWorker: states.claimWorker,
    takeWorker: states.takeWorker,
    releaseRequest: states.releaseRequest,
    reviews,
    viewpoints: createViewpointEdits(s),
    findings,
    githubLinks,
    waits,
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
    steps: createStepEdits(s, clock),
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
