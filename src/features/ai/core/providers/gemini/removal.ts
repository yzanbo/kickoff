// agy の会話を公式のコマンド agy conversations clean で消し、そのコマンドが残すフォルダ（brain/<会話の ID>/。やり取りの記録・作業用のファイル・計画の文書）も消す。
// clean は条件しだいで会話をまとめて消すコマンドなので、消す前に --dry-run で対象がその会話とサブエージェントだけなのを確かめる。
// 答えの形は agy 1.5.32 で確かめた（npm run probe:sessions -- agy）
import { lstat, realpath, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { CommandError, runCommand } from "@/foundation/core/system/exec";
import { kept, oneAtATime, SESSION_COMMAND_TIMEOUT_MS, type SessionRemoval, type SessionRemoveResult } from "@/features/ai/core/providers/sessionRemoval";
import { agySessionExists } from "./sessionFiles";
import { agySubagentIds } from "./subagentIds";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export interface AgyRemovalDeps {
  /** agy の実行ファイル（なければ null） */
  executable(): string | null;
  env: Record<string, string | undefined>;
  /** agy の置き場（agyDataDir） */
  agyDir: string;
  /** コマンドの実行（テストは偽物） */
  run?: typeof runCommand;
  /** 会話の一覧の題名（会話の ID → 題名） */
  titles(): Promise<Map<string, string>>;
}

type Preview = { kind: "matched"; ids: string[] } | { kind: "missing" } | { kind: "unreadable"; result: SessionRemoveResult };

/** --dry-run の表から、消える会話の ID を読む（数の行と、ID で始まる行の数が合わなければ、知らない形なので null） */
export function agyCleanTargets(stdout: string): string[] | null {
  const count = /^Matched (\d+) conversation\(s\) to delete\b/m.exec(stdout);
  const ids = [...stdout.matchAll(/^\s+([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\s/gm)].map((m) => m[1]);
  return count && ids.length > 0 && ids.length === Number(count[1]) ? ids : null;
}

/** コマンドの失敗の読み方（「その ID の会話はない」なら missing。知らない失敗は、消えたことにしない） */
function failureOf(error: unknown, sessionId: string): Preview {
  if (!(error instanceof CommandError)) return { kind: "unreadable", result: kept("unknown_answer") };
  if (error.code === "ENOENT") return { kind: "unreadable", result: kept("cli_missing") };
  if (error.timedOut) return { kind: "unreadable", result: kept("timeout") };
  if (error.code === 1 && error.stderr.trim() === `Error: conversation "${sessionId}" not found`) return { kind: "missing" };
  return { kind: "unreadable", result: kept("unknown_answer") };
}

export function agySessionRemoval(deps: AgyRemovalDeps): SessionRemoval {
  const run = deps.run ?? runCommand;
  /** 引数は ID より前に置く（agy は ID のあとの引数を読まない）。標準入力はすぐ閉じる（聞かれても待たせない） */
  const clean = (executable: string, flag: "--dry-run" | "--yes", sessionId: string) =>
    run(executable, ["conversations", "clean", flag, sessionId], { cwd: os.homedir(), env: deps.env as NodeJS.ProcessEnv, timeout: SESSION_COMMAND_TIMEOUT_MS, input: "" });

  const preview = async (executable: string, sessionId: string): Promise<Preview> => {
    try {
      const ids = agyCleanTargets(await clean(executable, "--dry-run", sessionId));
      return ids ? { kind: "matched", ids } : { kind: "unreadable", result: kept("unknown_answer") };
    } catch (e) {
      return failureOf(e, sessionId);
    }
  };

  /** 残ったフォルダを消す（ID は確かめ済み。brain の直下の本物のフォルダのときだけ） */
  const removeBrain = async (sessionId: string): Promise<SessionRemoveResult> => {
    const brain = path.join(deps.agyDir, "brain");
    const dir = path.join(brain, sessionId);
    try {
      if ((await lstat(dir)).isDirectory() && path.dirname(await realpath(dir)) === (await realpath(brain))) {
        await rm(dir, { recursive: true, force: true });
        return { kind: "gone" };
      }
      return kept("unknown_answer");
    } catch (e) {
      return (e as NodeJS.ErrnoException).code === "ENOENT" ? { kind: "gone" } : kept("unknown_answer");
    }
  };

  return oneAtATime({
    async remove(sessionId, { stillUnused, relativesInUse, saveLeftovers }) {
      const executable = deps.executable();
      if (!executable) return kept("cli_missing");
      if (!UUID.test(sessionId)) return kept("unknown_answer");
      const exists = await agySessionExists(deps.agyDir, sessionId);
      const subagents = exists ? agySubagentIds(deps.agyDir, sessionId) : [];
      const found = await preview(executable, sessionId);
      if (found.kind === "unreadable") return found.result;
      if (found.kind === "missing") {
        // 本体があるのに agy が知らないと言うなら、消えたとは決められない
        if (exists) return kept("unknown_answer");
        return stillUnused() ? removeBrain(sessionId) : { kind: "in_use" };
      }
      // 本体が見つからないのに agy は知っている（置き場が変わった）・ほかの会話まで対象に入っているなら、消さない
      const expected = new Set([sessionId, ...subagents]);
      if (!exists || !found.ids.includes(sessionId) || !found.ids.every((id) => expected.has(id))) return kept("unknown_answer");
      if (subagents.length > 0 && relativesInUse()) return kept("referenced");
      if (!stillUnused()) return { kind: "in_use" };
      saveLeftovers(subagents.filter((id) => UUID.test(id)));
      const failed = await clean(executable, "--yes", sessionId).then(
        () => null,
        (e: unknown) => failureOf(e, sessionId),
      );
      // 消えたかは、終わり方でなく本体で決める（開いている会話は、成功と答えても残る）
      if ((await agySessionExists(deps.agyDir, sessionId)) === false) return removeBrain(sessionId);
      return failed?.kind === "unreadable" ? failed.result : kept("unknown_answer");
    },
    async removeLeftover(sessionId, parentId) {
      const executable = deps.executable();
      if (!executable) return kept("cli_missing");
      if (!UUID.test(sessionId) || !UUID.test(parentId)) return kept("unknown_answer");
      for (const id of [parentId, sessionId]) {
        if (await agySessionExists(deps.agyDir, id)) return { kind: "in_use" };
        const found = await preview(executable, id);
        if (found.kind === "unreadable") return found.result;
        if (found.kind === "matched") return kept("unknown_answer");
      }
      return removeBrain(sessionId);
    },
    async labels(sessionIds) {
      if (sessionIds.length === 0 || !deps.executable()) return new Map();
      const titles = await deps.titles().catch(() => new Map<string, string>());
      return new Map(sessionIds.flatMap((id) => (titles.has(id) ? [[id, titles.get(id)!] as const] : [])));
    },
  });
}
