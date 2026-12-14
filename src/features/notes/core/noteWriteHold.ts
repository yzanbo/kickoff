// いま AI に書かせないノート: 上の機能（会議の録音が、録音中・話者を付けている間など）が登録した関数に聞き、ノートの AI のツール（move_note・write_project_note）と、
// Claude の書き込みのツール（Write・Edit など。guard の門に足す守り）で断る。読むのは断らない。
// Bash や Codex の apply_patch のように書く先を見抜けない書き方は断れない（守りはうっかりを防ぐもの）
import path from "node:path";
import type { GuardRuleSource } from "@/features/guard/core/index";
import { pathAndReal } from "@/foundation/core/system/paths";
import { claudeToolOf } from "@shared/ai/claudeTools";

/**
 * このノートをいま AI に書かせてよいか（だめなら AI に返す理由の文、よければ null）。target はノートのファイルかフォルダの絶対パス
 * （字面とリンクを解いた実体の両方で聞く。フォルダなら、その中に書かせないノートがあれば理由を返す = 動かす・名前を変えるのを断るため）
 */
export type NoteWriteHold = (target: string) => string | null;

/** 登録された関数を並べて聞く（どれかが理由を返したら、それを返す） */
export function createNoteWriteHolds() {
  const holds: NoteWriteHold[] = [];
  return {
    add: (fn: NoteWriteHold) => void holds.push(fn),
    /** 登録があるか（なければ門に守りを足さない。書かせないノートがない間は、守りの並びを変えないため） */
    any: () => holds.length > 0,
    /** 書かせない理由（なければ null。登録がなければいつも null = どのノートも書ける） */
    reasonFor(target: string): string | null {
      if (holds.length === 0) return null;
      for (const candidate of pathAndReal(target)) {
        for (const hold of holds) {
          const reason = hold(candidate);
          if (reason !== null) return reason;
        }
      }
      return null;
    },
  };
}

/** ノートの AI のツールが書く・動かす前に確かめる（書かせないなら理由で投げる。dir はノートのフォルダ、rel はそこからの相対パス） */
export function assertNoteWritable(reasonFor: (target: string) => string | null, dir: string, rel: string): void {
  const reason = reasonFor(path.join(dir, rel));
  if (reason !== null) throw new Error(reason);
}

/** Claude の書き込みのツール（パスを取って書き換えるもの）で、書かせないノートを書くのを断る守りを出す関数（createNotes が guard に登録する） */
export function heldNoteRuleSource({ any, reasonFor }: { any(): boolean; reasonFor(target: string): string | null }): GuardRuleSource {
  return {
    name: "heldNote",
    rulesFor: () => (!any() ? [] : [
      {
        name: "heldNote",
        kind: "deny",
        sees: (call) => claudeToolOf(call.name)?.writes === true,
        check: (call) => {
          const key = claudeToolOf(call.name)?.pathKey;
          const file = key ? call.input[key] : undefined;
          const reason = typeof file === "string" && path.isAbsolute(file) ? reasonFor(file) : null;
          return reason === null ? { kind: "pass" } : { kind: "deny", reason };
        },
      },
    ]),
  };
}
