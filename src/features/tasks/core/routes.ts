// タスクのルート（取り決めは @shared/tasks/contract.ts）。変える操作は、変えたあとの 1 件の画面か候補を返す
import { z } from "zod";
import { taskContract } from "@shared/tasks/contract";
import type { Project } from "@shared/projects/types";
import { TASK_SEARCH_MAX } from "@shared/tasks/types";
import { isTaskPromptKind, type TaskPromptKind } from "@shared/tasks/prompts";
import { Invalid } from "@/foundation/core/errors";
import { implement, type Param } from "@/foundation/core/http/implement";
import { parseId } from "@/foundation/core/http/input";
import { idsBody } from "@/foundation/core/http/zodParts";
import type { TaskChats } from "./chats";
import type { BranchRecorder } from "./branches/recorder";
import type { TaskClosings } from "./closing/index";
import { alsoInQuery, closingBodySchema, closingPlanQuery } from "./closing/schemas";
import type { TaskEdits } from "./edits";
import { GITHUB_WAIT_READ_MS, type TaskGitHubStatesApi } from "./githubStates";
import type { TaskImports } from "./imports";
import type { TaskProposals } from "./proposals";
import type { TaskService } from "./service";
import type { TaskStart } from "./start";
import type { TaskStructure } from "./structure";
import {
  candidateFolderRenameSchema,
  candidateMoveSchema,
  candidatePatchSchema,
  findingPatchSchema,
  findingSelectionSchema,
  implWorkplaceSchema,
  linkChatSchema,
  newCandidateFolderSchema,
  newCandidateSchema,
  newFindingSchema,
  newGitHubLinkSchema,
  newRefSchema,
  newTaskChatSchema,
  reviewTaskChatSchema,
  taskBranchNameSchema,
  taskChatAskSchema,
  newStepSchema,
  newTaskSchema,
  newViewpointSchema,
  proposalAnswerSchema,
  refPatchSchema,
  stepPatchSchema,
  viewpointPatchSchema,
  taskBranchSettingsSchema,
  taskImportSchema,
  taskPatchSchema,
  taskPromptSchema,
} from "./schemas";

/** 探す文（長すぎるものは断る） */
const searchQuery = z.object({ q: z.string().max(TASK_SEARCH_MAX).optional() });

/** 番号・ID（正の整数でなければ 400。あるかは処理が確かめる） */
const numberParam: Param<number> = { parse: parseId };

/** 頼み方の種類（知らない種類は 400） */
const kindParam: Param<TaskPromptKind> = {
  parse: (raw) => {
    if (!isTaskPromptKind(raw)) throw new Invalid("頼み方の種類が正しくありません");
    return raw;
  },
};

export function taskRoutes(d: {
  projectParam: Param<Project>;
  service: TaskService;
  structure: TaskStructure;
  edits: TaskEdits;
  proposals: TaskProposals;
  chats: TaskChats;
  start: TaskStart;
  imports: TaskImports;
  githubStates: TaskGitHubStatesApi;
  closings: TaskClosings;
  branches: Pick<BranchRecorder, "recordWorktree">;
}) {
  const { service: s, structure, edits, proposals, chats, start, imports, githubStates, closings } = d;
  return implement(taskContract, {
    context: { projectId: d.projectParam, number: numberParam, stepId: numberParam, reviewId: numberParam, viewpointId: numberParam, findingId: numberParam, linkId: numberParam, refId: numberParam, proposalId: numberParam, chatId: numberParam, kind: kindParam },
    "GET /api/tasks": { run: () => s.index() },
    "GET /api/projects/:projectId/tasks": { run: ({ projectId }) => s.board(projectId) },
    "GET /api/projects/:projectId/task-search": { query: searchQuery, run: ({ projectId, query }) => s.search(projectId, query.q ?? "") },
    "GET /api/projects/:projectId/tasks/:number": { run: ({ projectId, number }) => s.detail(projectId, number) },
    "POST /api/projects/:projectId/tasks": {
      body: newTaskSchema,
      run: async ({ projectId, body }) => {
        const row = await structure.create(projectId, body, "user");
        return s.detail(projectId, row.number);
      },
    },
    "PATCH /api/projects/:projectId/tasks/:number": {
      body: taskPatchSchema,
      run: async ({ projectId, number, body }) => {
        // 移し方で青へ入れるかを決めるので、省いた呼び出しをどれかの移し方とみなさずに断る。入れない移し方も、名前を変える前に断る
        // （半分だけ変えないため。setState も同じ決まりで断る）
        if (body.state !== undefined) {
          if (body.via === undefined) throw new Invalid("状態を移すときは、移し方（via）を書いてください");
          edits.checkMove(projectId, number, body.state, body.via);
        }
        if (body.name !== undefined) await structure.rename(projectId, number, body.name, "user");
        if (body.state !== undefined) {
          await edits.setState(projectId, number, body.state, "user", {
            via: body.via,
            reason: body.cancel_reason,
            implWorkplace: body.impl_workplace,
          });
        } else {
          if (body.cancel_reason !== undefined) await edits.setCancelReason(projectId, number, body.cancel_reason, "user");
          if (body.impl_workplace !== undefined) await edits.recordImplWorkplace(projectId, number, body.impl_workplace);
        }
        return s.detail(projectId, number);
      },
    },
    "GET /api/projects/:projectId/tasks/:number/cleanup": { query: closingPlanQuery, run: ({ projectId, number, query }) => closings.planOf(projectId, number, alsoInQuery(query)) },
    "GET /api/projects/:projectId/tasks/:number/cleanup/remotes": { run: ({ projectId, number }) => closings.remotesOf(projectId, number) },
    "POST /api/projects/:projectId/tasks/:number/cleanup": {
      body: closingBodySchema,
      run: ({ projectId, number, body }) => closings.close(projectId, number, body),
    },
    "DELETE /api/projects/:projectId/tasks/:number/cleanup-notice": {
      run: ({ projectId, number }) => {
        closings.dismiss(projectId, number);
        return s.detail(projectId, number);
      },
    },
    "DELETE /api/projects/:projectId/tasks/:number": { run: ({ projectId, number }) => structure.remove(projectId, number) },
    "POST /api/projects/:projectId/tasks/:number/steps": {
      body: newStepSchema,
      run: async ({ projectId, number, body }) => {
        await edits.steps.add(projectId, number, body, "user");
        return s.detail(projectId, number);
      },
    },
    "PUT /api/projects/:projectId/tasks/:number/steps/order": {
      body: idsBody,
      run: async ({ projectId, number, body }) => {
        await edits.steps.reorder(projectId, number, body.ids, "user");
        return s.detail(projectId, number);
      },
    },
    "PATCH /api/projects/:projectId/tasks/:number/steps/:stepId": {
      body: stepPatchSchema,
      run: async ({ projectId, number, stepId, body }) => {
        if (body.text !== undefined) await edits.steps.setText(projectId, number, stepId, body.text, "user");
        if (body.checked !== undefined) await edits.steps.check(projectId, number, stepId, body.checked, "user");
        if (body.goal) await edits.steps.setGoal(projectId, number, stepId, "user");
        return s.detail(projectId, number);
      },
    },
    "DELETE /api/projects/:projectId/tasks/:number/steps/:stepId": {
      run: async ({ projectId, number, stepId }) => {
        await edits.steps.remove(projectId, number, stepId, "user");
        return s.detail(projectId, number);
      },
    },
    "POST /api/projects/:projectId/tasks/:number/reviews/:reviewId/viewpoints": {
      body: newViewpointSchema,
      run: async ({ projectId, number, reviewId, body }) => {
        await edits.viewpoints.add(projectId, number, reviewId, body, "user");
        return s.detail(projectId, number);
      },
    },
    "PATCH /api/projects/:projectId/tasks/:number/viewpoints/:viewpointId": {
      body: viewpointPatchSchema,
      run: async ({ projectId, number, viewpointId, body }) => {
        if (body.text !== undefined) await edits.viewpoints.setText(projectId, number, viewpointId, body.text, "user");
        if (body.checked !== undefined) await edits.viewpoints.check(projectId, number, viewpointId, body.checked, "user");
        return s.detail(projectId, number);
      },
    },
    "DELETE /api/projects/:projectId/tasks/:number/viewpoints/:viewpointId": {
      run: async ({ projectId, number, viewpointId }) => {
        await edits.viewpoints.remove(projectId, number, viewpointId, "user");
        return s.detail(projectId, number);
      },
    },
    "POST /api/projects/:projectId/tasks/:number/findings": {
      body: newFindingSchema,
      run: async ({ projectId, number, body }) => {
        await edits.findings.add(projectId, number, body, "user");
        return s.detail(projectId, number);
      },
    },
    "PATCH /api/projects/:projectId/tasks/:number/findings/:findingId": {
      body: findingPatchSchema,
      run: async ({ projectId, number, findingId, body }) => {
        await edits.findings.update(projectId, number, findingId, body, "user");
        return s.detail(projectId, number);
      },
    },
    "PUT /api/projects/:projectId/tasks/:number/findings/selection": {
      body: findingSelectionSchema,
      run: async ({ projectId, number, body }) => {
        await edits.findings.selectAll(projectId, number, body.selected, "user");
        return s.detail(projectId, number);
      },
    },
    "POST /api/projects/:projectId/tasks/:number/github-links": {
      body: newGitHubLinkSchema,
      run: async ({ projectId, number, body }) => {
        await edits.githubLinks.add(projectId, number, body.url, "user");
        return s.detail(projectId, number);
      },
    },
    "DELETE /api/projects/:projectId/tasks/:number/github-links/:linkId": {
      run: async ({ projectId, number, linkId }) => {
        await edits.githubLinks.remove(projectId, number, linkId, "user");
        return s.detail(projectId, number);
      },
    },
    "GET /api/projects/:projectId/tasks/:number/github-states": {
      run: async ({ projectId, number }) => {
        const links = s.githubLinks.list(s.require(projectId, number).id);
        const [states, linked] = await Promise.all([githubStates.read(projectId, links, GITHUB_WAIT_READ_MS), githubStates.linkedRepo(projectId)]);
        return { states, linked };
      },
    },
    "POST /api/projects/:projectId/tasks/:number/refs": {
      body: newRefSchema,
      run: async ({ projectId, number, body }) => {
        await edits.refs.add(projectId, number, body, "user");
        return s.detail(projectId, number);
      },
    },
    "PATCH /api/projects/:projectId/tasks/:number/refs/:refId": {
      body: refPatchSchema,
      run: async ({ projectId, number, refId, body }) => {
        await edits.refs.setMemo(projectId, number, refId, body.memo, "user");
        return s.detail(projectId, number);
      },
    },
    "DELETE /api/projects/:projectId/tasks/:number/refs/:refId": {
      run: async ({ projectId, number, refId }) => {
        await edits.refs.remove(projectId, number, refId, "user");
        return s.detail(projectId, number);
      },
    },
    "POST /api/projects/:projectId/tasks/:number/chats": {
      body: linkChatSchema,
      run: async ({ projectId, number, body }) => {
        await chats.linkCleared(projectId, number, body.chat_id, "user", body.relink === true);
        return s.detail(projectId, number);
      },
    },
    "DELETE /api/projects/:projectId/tasks/:number/chats/:chatId": {
      run: async ({ projectId, number, chatId }) => {
        await chats.unlinkCleared(projectId, number, chatId, "user");
        return s.detail(projectId, number);
      },
    },
    "POST /api/projects/:projectId/tasks/:number/new-chat": { body: newTaskChatSchema, run: ({ projectId, number, body }) => start.newChat(projectId, number, body) },
    "POST /api/projects/:projectId/tasks/:number/fix-chat": { body: taskChatAskSchema, run: ({ projectId, number, body }) => start.fixInChat(projectId, number, body) },
    "POST /api/projects/:projectId/tasks/:number/review-chat": { body: reviewTaskChatSchema, run: ({ projectId, number, body }) => start.reviewInChat(projectId, number, body) },
    "POST /api/projects/:projectId/tasks/:number/start-chat": { body: taskChatAskSchema, run: ({ projectId, number, body }) => start.startInChat(projectId, number, body) },
    "DELETE /api/projects/:projectId/tasks/:number/start-drafts/:kind": {
      run: ({ projectId, number, kind }) => {
        if (s.startDrafts.clear(s.require(projectId, number).id, kind)) s.changed(projectId, number);
        return s.detail(projectId, number);
      },
    },
    "PUT /api/projects/:projectId/tasks/:number/impl-workplace": {
      body: implWorkplaceSchema,
      run: async ({ projectId, number, body }) => {
        await edits.setImplWorkplace(projectId, number, body);
        // 選んだワークツリーにチャットがまだいなくても、残ったものとして片付けられるように
        if (body.kind === "worktree" && body.worktree_path) void d.branches.recordWorktree(projectId, s.require(projectId, number).id, body.worktree_path);
        return s.detail(projectId, number);
      },
    },
    "POST /api/projects/:projectId/tasks/:number/branch-name": { body: taskBranchNameSchema, run: ({ projectId, number, body }) => start.branchName(projectId, number, body) },
    "GET /api/projects/:projectId/task-branch-settings": { run: ({ projectId }) => start.branchSettings(projectId) },
    "PUT /api/projects/:projectId/task-branch-settings": { body: taskBranchSettingsSchema, run: ({ projectId, body }) => start.setBranchSettings(projectId, body) },
    "GET /api/projects/:projectId/task-prompts": { run: ({ projectId }) => start.prompts(projectId) },
    "PUT /api/projects/:projectId/task-prompts/:kind": { body: taskPromptSchema, run: ({ projectId, kind, body }) => start.setPrompt(projectId, kind, body.text) },
    "POST /api/projects/:projectId/task-imports": { body: taskImportSchema, run: ({ projectId, body }) => imports.run(projectId, body.folders) },
    "POST /api/projects/:projectId/candidates": { body: newCandidateSchema, run: ({ projectId, body }) => structure.addCandidate(projectId, body, "user") },
    "POST /api/projects/:projectId/candidates/move": { body: candidateMoveSchema, run: ({ projectId, body }) => structure.moveCandidate(projectId, body.path, { title: body.title }, "user") },
    "POST /api/projects/:projectId/candidate-folders": { body: newCandidateFolderSchema, run: async ({ projectId, body }) => ({ heading: await structure.folders.add(projectId, body.heading, "user", { numbered: body.numbered, createFolder: body.create_folder }) }) },
    "PATCH /api/projects/:projectId/candidate-folders": {
      body: candidateFolderRenameSchema,
      run: async ({ projectId, body }) => ({ heading: await structure.folders.rename(projectId, body.heading, body.name, "user") }),
    },
    "PATCH /api/projects/:projectId/candidates": { body: candidatePatchSchema, run: ({ projectId, body }) => edits.candidates.setState(projectId, body.path, body.state, { reason: body.cancel_reason }) },
    "GET /api/projects/:projectId/task-proposals": { run: ({ projectId }) => proposals.pending(projectId) },
    "GET /api/task-proposals/:proposalId": { run: ({ proposalId }) => proposals.get(proposalId) },
    "POST /api/projects/:projectId/task-proposals/:proposalId/accept": { body: proposalAnswerSchema, run: ({ projectId, proposalId, body }) => proposals.accept(projectId, proposalId, body) },
    "POST /api/projects/:projectId/task-proposals/:proposalId/reject": { run: ({ projectId, proposalId }) => proposals.reject(projectId, proposalId) },
  });
}
