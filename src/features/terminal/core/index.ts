// ターミナルの機能のコアの入口（ほかの機能はここだけを読む）
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import type { WorktreesApi, WorktreeTerminalsPort } from "@/features/worktrees/core/index";
import type { ChatApi } from "@/features/chat/core/index";
import type { WorkplaceMoveApi } from "@/features/workplaceMove/core/index";
import type { ProjectsApi } from "@/features/projects/core/index";
import { isInside } from "@/foundation/core/system/paths";
import { TerminalSessions, type SpawnTerminal } from "./sessions";
import type { TerminalShell } from "./shell";
import { terminalToolGroup } from "./tools";
import { terminalRoutes, type TerminalDevices } from "./routes/terminals";

/** ほかに出す API（コアのプロセスが、閉じた画面のシェルを止める・読み込み直す前に数える） */
export type TerminalApi = Pick<TerminalSessions, "closeOwnedBy" | "countOwnedBy">;

export interface TerminalEnv {
  /** ログインのシェル（macOS は $SHELL -l） */
  shell: TerminalShell;
  /** シェルに足す環境変数（どちらの Kickoff のターミナルか = KICKOFF_TERMINAL_OF） */
  env?: Record<string, string>;
  /** シェルを起こす（テストは偽物。省けば node-pty） */
  spawn?: SpawnTerminal;
}

/** 内蔵ターミナルのシェル（この Mac の画面は IPC、スマホは WebSocket でつなぐ。ワークツリーのシェルには PORT を渡す。AI は出力を読むだけ） */
export function createTerminal(
  k: Kernel,
  deps: { worktrees: WorktreesApi; projects: Pick<ProjectsApi, "param">; chat: Pick<ChatApi, "store">; devices: TerminalDevices; workplaceMove: Pick<WorkplaceMoveApi, "provideRunningTerminals"> },
  env: TerminalEnv,
): CoreFeature<TerminalApi> {
  const terminals = new TerminalSessions({ shell: env.shell, env: env.env, envOf: (cwd) => deps.worktrees.envs.envFor(cwd), spawn: env.spawn });
  // そのフォルダ（とその中）で動いているシェル（projectId を渡せば、そのプロジェクトか、プロジェクトのないものだけ）
  const inside = (dir: string, projectId: number | null) => terminals.list().filter((t) => (projectId === null || t.project_id === null || t.project_id === projectId) && isInside(dir, t.cwd));
  // 作業場所を移す前の確かめと、ワークツリーを消す前の確かめ・消すときに止めるのは、同じ関数を渡す（数え方を 1 つにする）
  const port: WorktreeTerminalsPort = {
    in: (dir, projectId) => inside(dir, projectId).map((t) => ({ title: t.title, command: t.command })),
    stop: (dir) => {
      const keys = inside(dir, null).map((t) => t.key);
      for (const key of keys) terminals.stop(key, "[ワークツリーを消したので止めました]");
      // 止めたシェルのタブは画面からも閉じる（確認の言葉が「閉じる」なので。どのウィンドウのタブも・AI の後始末で止めたものも）
      if (keys.length > 0) k.bus.publish({ type: "terminals_stopped", keys });
    },
  };
  deps.workplaceMove.provideRunningTerminals(port);
  deps.worktrees.provideTerminals(port);
  return {
    name: "terminal",
    api: terminals,
    routes: [terminalRoutes({ projectParam: deps.projects.param, store: { settings: deps.chat.store.settings, devices: deps.devices }, terminals, bus: k.bus })],
    aiTools: [terminalToolGroup({ store: deps.chat.store, terminals })],
    stop: () => terminals.closeAll(),
  };
}
