// projects の画面のテストの補助: プロジェクトの一覧を読んだことにする（上の機能のテストが、名前・種類・しまったかを一覧から引けるように）
import { onTestFinished } from "vitest";
import type { Project } from "@shared/projects/types";
import { projectsStore } from "./stores/projects";

/** プロジェクトの一覧を projects で読んだことにする（テストが終わったら空に戻す） */
export function loadProjects(projects: Project[]): void {
  projectsStore.set(projects);
  onTestFinished(() => projectsStore.set([]));
}
