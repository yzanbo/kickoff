// ワークツリーが実行に足すもの: AI のツール finish_worktree（kickoff_chat の order 90。確かめ・予約は aiFinish.ts、消すのは remove.ts。ここはツールを呼んだチャットを渡すだけ）と、
// 作業場所がポートの範囲を持つワークツリーなら開発サーバーの番号 PORT（contributor "worktrees"・order 10）
import { defineAiTool, type AiToolGroup } from "@/foundation/core/aiTools/tool";
import { z } from "zod";
import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import type { TurnContributor } from "@/features/chat/core/index";
import type { WorktreeEnvService } from "./env/service";
import type { AiWorktreeFinish } from "./aiFinish";

/** ワークツリーを片付けるツールの使い方（MCP の instructions として AI に渡す） */
const WORKTREE_INSTRUCTIONS = [
  "finish_worktree は、ワークツリーを片付ける（ワークツリーのフォルダを Kickoff のゴミ箱へ移し、手元のブランチを消し、ポートの範囲を空け、そのワークツリーの中で開いている内蔵ターミナルを止める = 中の開発サーバーも止まる。そのワークツリーだけの Docker の組のコンテナとデータは、答えたあと裏で消す）。本体への取り込み（マージ）は含まない（取り込みは別に行う）。",
  "使うのは、利用者がチャットで頼んだときだけ（「後始末して」「このワークツリーを消して」「捨てて」など）。自分の判断で消さない。承認は聞かない。",
  "GitHub 側のブランチは消さない。利用者が「GitHub 側も消して」「リモートのブランチも消して」のようにはっきり頼んだときだけ delete_remote: true を付ける（「片付けて」「後始末して」だけなら付けない。長く使うブランチも PR がマージ済みに見えることがあるため）。付けても、同じ名前のブランチの PR がマージ済みで、そのあとにコミットが足されていないと確かめられたときだけ、裏で消す。消さなかった理由は答え（予約ならお知らせ）に出る。",
  `取り込んでいないコミット・コミットしていない変更があっても消す。フォルダはコミットしていない変更・無視しているファイル（.env など）ごと、取り込んでいないコミットは控えに入れて、${TRASH_KEEP_DAYS} 日間は Kickoff のゴミ箱から戻せる。結果の文（取り込み済みか・控えに入れたもの）はそのまま利用者に伝える。`,
  "答えはフォルダをゴミ箱へ移した時点で返す。裏で続ける後片付け（Docker のコンテナとデータ・GitHub 側のブランチ）の結果は答えに入らない（できなかったときは、このチャットのお知らせと Kickoff の画面のダイアログに出る）。後片付けを待たずに作業を続けてよい。",
  "ワークツリー自身のチャットからは、自分のワークツリーだけを消せる（worktree は省く）。このチャットの作業が終わってから Kickoff が消す（予約）ので、予約したら作業を終える。本体のチャットからは、同じプロジェクトのどのワークツリーでも worktree（ブランチの名前かフォルダ）で指してその場で消す（作業中のチャットがあれば断られる）。ほかのワークツリーのチャットからは消せない。",
  "ワークツリーは Bash の git worktree remove で消さず、必ずこのツールを使う（控え・ポートの範囲・チャットの作業場所の付け替えが漏れるため）。",
];

/**
 * ワークツリーを片付けるツールの組（カードなし。どのチャットにも渡し、本体のチャットはどのワークツリーでも、ワークツリーのチャットは自分のものだけ。
 * 消せないチャットからは理由の文で断る）
 */
export function worktreeToolGroup(finisher: AiWorktreeFinish): AiToolGroup {
  return {
    server: "kickoff_chat",
    order: 90,
    instructions: WORKTREE_INSTRUCTIONS,
    open: ({ chatId }) => [
      defineAiTool({
        server: "kickoff_chat",
        name: "finish_worktree",
        description: `ワークツリーを片付ける（利用者が頼んだときだけ。フォルダは変更ごと ${TRASH_KEEP_DAYS} 日間ゴミ箱から戻せる。中で開いている内蔵ターミナルも止める。Docker は答えたあと裏で消し、その結果は答えに入らない。GitHub 側のブランチは delete_remote を付けたときだけ。自分のワークツリーなら作業の終わりに消す予約）`,
        input: {
          worktree: z.string().min(1).optional().describe("消すワークツリー（ブランチの名前かフォルダ）。ワークツリー自身のチャットからは省く（自分のワークツリー）"),
          delete_remote: z.boolean().optional().describe("GitHub 側のブランチも消す（利用者が GitHub 側も消してと頼んだときだけ true。省くと消さない）"),
        },
        run: ({ worktree, delete_remote }) => finisher.finishFromChat(chatId, worktree, delete_remote),
      }),
    ],
  };
}

/** 作業場所がポートの範囲を持つワークツリーなら、開発サーバーの番号（PORT=範囲の先頭+00）を AI のコマンドに渡す（env の order 10。GitHub・kickoff-trash より先） */
export function worktreeTurnParts(envs: WorktreeEnvService): TurnContributor {
  return { name: "worktrees", order: 10, contribute: ({ cwd }) => ({ env: envs.envFor(cwd) }) };
}
