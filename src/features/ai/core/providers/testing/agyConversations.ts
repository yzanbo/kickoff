// agy の置き場の作り物と、agy conversations clean の偽物（一時フォルダだけを触る。答えの形は agy 1.5.32 で確かめたもの）。テストからだけ使う
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { CommandError, type runCommand } from "@/foundation/core/system/exec";

const utf8 = (s: string) => new TextEncoder().encode(s);
/** protobuf のバイト列の欄 */
function bytesField(field: number, payload: Uint8Array): Uint8Array {
  const varint = (n: number): number[] => (n >= 0x80 ? [(n & 0x7f) | 0x80, ...varint(n >>> 7)] : [n]);
  return Uint8Array.from([...varint((field << 3) | 2), ...varint(payload.length), ...payload]);
}
const join = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((p) => [...p]));

/** サブエージェントを起こした行（入力は f5、できた会話の ID は f140） */
const invokeStep = (callId: string, conversationId: string) =>
  join(
    bytesField(5, bytesField(4, join(bytesField(1, utf8(callId)), bytesField(2, utf8("invoke_subagent"))))),
    bytesField(140, bytesField(2, bytesField(1, utf8(`Created:\n${JSON.stringify({ conversationId })}`)))),
  );

const notFound = (id: string) => new CommandError({ code: 1, stderr: `Error: conversation "${id}" not found\n` });

/** 一時フォルダの agy の置き場。calls には流したコマンドの引数が残る */
export function fakeAgyConversations() {
  const agyDir = tempDir();
  const dbOf = (id: string) => path.join(agyDir, "conversations", `${id}.db`);
  const brainOf = (id: string) => path.join(agyDir, "brain", id);
  const children = new Map<string, string[]>();
  const below = (id: string): string[] => (children.get(id) ?? []).flatMap((c) => [c, ...below(c)]);
  const calls: string[][] = [];
  let before: (args: string[]) => string | void = () => undefined;
  const exists = (id: string) => fs.existsSync(dbOf(id));
  const fake = {
    agyDir,
    calls,
    brainOf,
    exists,
    /** 会話を置く（subagents はその会話が起こしたサブエージェントの会話） */
    add(id: string, subagents: string[] = []) {
      fs.mkdirSync(path.dirname(dbOf(id)), { recursive: true });
      const db = new DatabaseSync(dbOf(id));
      db.exec("CREATE TABLE steps (idx INTEGER PRIMARY KEY, step_payload BLOB)");
      subagents.forEach((child, i) => db.prepare("INSERT INTO steps VALUES (?, ?)").run(i, invokeStep(`call-${i}`, child)));
      db.close();
      fs.mkdirSync(brainOf(id), { recursive: true });
      fs.writeFileSync(path.join(brainOf(id), "plan.md"), "計画");
      children.set(id, subagents);
    },
    /** 流す直前に割り込む（投げれば失敗。文を返せばその答え。何も返さなければ、ふだんどおり） */
    interrupt(fn: typeof before) {
      before = fn;
    },
    run: (async (_file, args) => {
      calls.push(args);
      const answered = before(args);
      if (answered !== undefined) return answered;
      const [, , flag, id] = args;
      if (!exists(id)) throw notFound(id);
      const ids = [id, ...below(id).filter(exists)];
      if (flag === "--yes") for (const each of ids) fs.unlinkSync(dbOf(each));
      const rows = ids.map((each) => `  ${each}  416.0 KB  2026-12-23  main  (untitled)`);
      return [`Matched ${ids.length} conversation(s) to delete (416.0 KB on disk):`, "  ID                                    SIZE      MODIFIED    ROLE  TITLE", ...rows, "", "Dry run only; no changes made.", ""].join("\n");
    }) as typeof runCommand,
  };
  return fake;
}
