// 殻 RunShell が受けるものと、出来事を回した答えの型
import type { Effect } from "@/features/chat/core/run/machine/types";
import type { Clock } from "@/foundation/core/clock";
import type { ChatRun } from "./chatRun";
import type { RunnerDeps } from "./runnerTypes";

/** 殻が受けるもの（殻を組み立てる runner.ts が時計を決めて渡す） */
export interface ShellDeps extends RunnerDeps {
  clock: Clock;
}

/** 作業の終わりの予約（core/turnEnd.ts）と、プロジェクトの圧縮前指示（殻を組み立てる runner.ts が渡す） */
export interface ShellHooks {
  preCompactOf(projectId: number): string | null;
  turnEndTasks(chatId: number, run: ChatRun, effect: Extract<Effect, { do: "run_turn_end_tasks" | "drop_turn_end_tasks" }>): void;
  /** 最後まで終わった作業でだけ行う予約があるか（あれば作業の終わりは段階 settling） */
  hasTurnEndTasks(chatId: number): boolean;
  /** チャットが作業していないに戻った（出来事を回し終えたあと。待っている予約をもう一度試す） */
  becameIdle(chatId: number): void;
  /** 作業場所の片付け中の印か、使い始めている登録が外れた（待っている予約をもう一度試す） */
  workplaceFreed(): void;
}

/** 出来事を回した答え（渡した出来事の命令と、それが始めた作業の準備。命令の実行が出した出来事のものは含まない） */
export interface Dispatched {
  effects: Effect[];
  started: Promise<void>[];
  /** 出来事を回している間に渡したので、列に積んだだけ（答えはまだない） */
  queued?: boolean;
}
