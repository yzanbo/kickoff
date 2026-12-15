// チャットの AI が作業場所の Git を画面に開くツール（kickoff_chat の open_diff・open_commit）。開くだけなので聞かずに頼む。
// 差分は消したファイルのものもあるので、ファイルがあるかは確かめない。コミットは解いてから頼む（開けたかは待たない）
import { z } from "zod";
import { defineAiTool, type AiToolGroup } from "@/foundation/core/aiTools/tool";
import { git } from "@/foundation/core/workplace/git";
import { gitPrefix } from "@/foundation/core/workplace/reads";
import type { BusEvent } from "@shared/foundation/contract";
import { WORK_OPEN_PLACE_LABELS } from "@shared/chat/openView";
import { lineageOf, workOpenPlaceInput, type ChatStoreDeps } from "@/features/chat/core/index";
import { chatWorkplace, workPathIn } from "@/features/files/core/index";
import { gitCommitDetail } from "./history";

/** 変わったファイルの一覧を断りの文に添える数 */
const LISTED_FILES = 10;

/**
 * AI が渡したコミットの指定（短い SHA・ブランチ・タグ・HEAD~2 など）を、コミットの番号の全体に解く（見つからなければ throw）。
 * 「-」始まりは git のオプションと取り違えるので断る
 */
export async function resolveCommit(dir: string, given: string): Promise<string> {
  const raw = given.trim();
  if (!raw || raw.startsWith("-") || /\s/.test(raw)) throw new Error(`コミットの指定「${given}」が正しくありません。SHA（短くてもよい）かブランチ・タグの名前を渡してください`);
  const hash = (await git(dir).maybe(["rev-parse", "--verify", "--quiet", `${raw}^{commit}`])).trim();
  if (!hash) throw new Error(`コミット「${raw}」が見つかりません（作業場所: ${dir}）`);
  return hash;
}

/** Git を開くツールの組（kickoff_chat の開く組。ファイル 42 の次 = 43。open_diff の使い方の文はファイルの組が open_file と一緒に書く） */
export function gitOpenToolGroup(d: { store: Pick<ChatStoreDeps, "chats" | "settings" | "projects" | "snippets">; publish: (event: BusEvent) => void }): AiToolGroup {
  return {
    server: "kickoff_chat",
    order: 43,
    instructions: [
      "open_commit は、このチャットの作業場所のツールパネルの「履歴」で、そのコミットを選んだ状態にして見せる（path でそのコミットで変わったファイルの差分を出す）。コミットの説明のときに「このコミットです」と見せるのに使う。チェリーピック・リバート・リセットなどの操作は、ツールでなく git で直接行う。",
    ],
    open: ({ chatId }) => [
      defineAiTool({
        server: "kickoff_chat",
        name: "open_diff",
        description: "このチャットの作業場所のまだコミットしていない変更を Kickoff の画面に開く（開くだけ）",
        input: { path: z.string().optional().describe("そのファイルの差分の位置へ移る（作業場所からの相対パスか、中の絶対パス）。省くと変更の全体"), place: workOpenPlaceInput() },
        run(input) {
          const { self, project, dir } = chatWorkplace(d.store, chatId);
          const rel = input.path?.trim() ? workPathIn(dir, input.path) : null;
          d.publish({ type: "open_view", request: { kind: "diff", project_id: project.id, worktree: self.worktree_path, path: rel, place: input.place ?? null, lineage: lineageOf(d.store.chats, self) } });
          const where = input.place ? WORK_OPEN_PLACE_LABELS[input.place] : "設定の「ファイルを開く場所」の場所";
          return `コミットしていない変更${rel ? `（${rel} の位置）` : ""}を${where}で開くよう、画面に頼みました（開けたかは返りません）。`;
        },
      }),
      defineAiTool({
        server: "kickoff_chat",
        name: "open_commit",
        description: "このチャットの作業場所のコミットを、Kickoff のツールパネルの履歴で選んで見せる（開くだけ）",
        input: {
          hash: z.string().min(1).describe("コミットの SHA（短くてもよい）か、ブランチ・タグなどの名前（「main~2」も）"),
          path: z.string().optional().describe("そのコミットで変わったファイル（作業場所からの相対パスか、中の絶対パス）。詳細でその差分を出す。省くと 1 つ目のファイル"),
        },
        async run(input) {
          const { self, project, dir } = chatWorkplace(d.store, chatId);
          if ((await gitPrefix(dir)) === null) throw new Error(`このチャットの作業場所（${dir}）は Git で管理していないので、履歴はありません`);
          const hash = await resolveCommit(dir, input.hash);
          const commit = await gitCommitDetail(dir, hash);
          const short = hash.slice(0, 7);
          // 名前を変えたファイルは前の名前でも受け、いまの名前で選ぶ（詳細の一覧はいまの名前で並ぶ）
          const rel = input.path?.trim() ? workPathIn(dir, input.path) : null;
          const file = rel === null ? null : commit.files.find((f) => f.path === rel || f.old_path === rel);
          if (rel !== null && !file) {
            const listed = commit.files.slice(0, LISTED_FILES).map((f) => f.path);
            const rest = commit.files.length > LISTED_FILES ? ` ほか ${commit.files.length - LISTED_FILES} 件` : "";
            throw new Error(`${rel} はコミット ${short} で変わったファイルではありません（変わったファイル: ${listed.length > 0 ? listed.join("、") + rest : "なし"}）`);
          }
          const path = file?.path ?? null;
          d.publish({ type: "open_view", request: { kind: "commit", project_id: project.id, worktree: self.worktree_path, hash, path, lineage: lineageOf(d.store.chats, self) } });
          return `コミット ${short}「${commit.subject}」${path ? `のファイル「${path}」` : ""}を、ツールパネルの履歴で開くよう画面に頼みました（開けたかは返りません）。`;
        },
      }),
    ],
  };
}
