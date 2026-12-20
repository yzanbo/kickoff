import assert from "node:assert/strict";
import { test } from "vitest";
import { makeProject } from "./testing";
import { activeUserProjectsIn, hasUserProjects, isActiveProject, isActiveUserProject, isCommonProject, isCommonProjectIn, isMoveTargetProject, isUserProject, moveTargetRefusal, projectOwnerLabel } from "./kinds";

const ARCHIVED = { archived_at: "2026-01-01T00:00:00.000Z" };

test("isUserProject: 種類のない、利用者が作ったプロジェクトだけ（共通は外す）", () => {
  assert.equal(isUserProject(makeProject(1)), true);
  assert.equal(isUserProject(makeProject(2, ARCHIVED)), true);
  assert.equal(isUserProject(makeProject(3, { kind: "common" })), false);
});

test("isActiveProject・isActiveUserProject: アーカイブしていないものだけを選ぶ（isActiveProject は共通も）", () => {
  assert.equal(isActiveUserProject(makeProject(1)), true);
  assert.equal(isActiveUserProject(makeProject(2, ARCHIVED)), false);
  assert.equal(isActiveUserProject(makeProject(3, { kind: "common" })), false);
  assert.equal(isActiveProject(makeProject(1)), true);
  assert.equal(isActiveProject(makeProject(2, ARCHIVED)), false);
  assert.equal(isActiveProject(makeProject(3, { kind: "common" })), true);
});

test("isMoveTargetProject・moveTargetRefusal: チャットを移せるのは共通とアーカイブしていない利用者のプロジェクトで、アーカイブしたものは名前を添えて断る", () => {
  assert.equal(isMoveTargetProject(makeProject(1)), true);
  assert.equal(isMoveTargetProject(makeProject(2, { kind: "common" })), true);
  assert.equal(isMoveTargetProject(makeProject(3, ARCHIVED)), false);
  assert.equal(moveTargetRefusal(makeProject(1)), null);
  assert.equal(moveTargetRefusal(makeProject(2, { kind: "common" })), null);
  assert.equal(moveTargetRefusal(makeProject(3, { ...ARCHIVED, name: "古い" })), "アーカイブしたプロジェクト「古い」へは、チャットを移せません");
});

test("activeUserProjectsIn: 渡した ID の順に、ない・アーカイブした・共通のプロジェクトを外して引く", () => {
  const projects = new Map([makeProject(1), makeProject(2, ARCHIVED), makeProject(3, { kind: "common" }), makeProject(4)].map((p) => [p.id, p]));
  assert.deepEqual(
    activeUserProjectsIn("4,9,2,3,1", (id) => projects.get(id)).map((p) => p.id),
    [4, 1],
  );
});

test("isCommonProject: 種類が共通のものだけ", () => {
  assert.equal(isCommonProject(makeProject(1)), false);
  assert.equal(isCommonProject(makeProject(2, { kind: "common" })), true);
});

test("isCommonProjectIn: 一覧の中の共通の ID だけ（一覧にない ID は共通でない）", () => {
  const projects = [makeProject(1), makeProject(2, { kind: "common" })];
  assert.equal(isCommonProjectIn(projects, 2), true);
  assert.equal(isCommonProjectIn(projects, 1), false);
  assert.equal(isCommonProjectIn(projects, 3), false);
  assert.equal(isCommonProjectIn([], 2), false);
});

test("hasUserProjects: 利用者が作ったプロジェクトがあるか（アーカイブしたものも数え、共通は数えない）", () => {
  assert.equal(hasUserProjects([makeProject(1, { kind: "common" })]), false);
  assert.equal(hasUserProjects([makeProject(1, { kind: "common" }), makeProject(2, ARCHIVED)]), true);
  assert.equal(hasUserProjects([]), false);
});

test("projectOwnerLabel: 共通なら「共通」、ほかは「このプロジェクト」", () => {
  assert.equal(projectOwnerLabel(true), "共通");
  assert.equal(projectOwnerLabel(false), "このプロジェクト");
});
