// タスクの AI のツールの組（kickoff_chat の list_tasks・read_task・edit_candidate・create_task・edit_task・check_step・link_chat・propose_task。order 65 = ノートを書く（62）の次・ターミナル（70）の前）。
// 1 操作 1 ツールにすると増えすぎるので、種類の引数（kind）でまとめる。どれも聞かずに使わせ（読む・聞かずにしてよい変更・確かめを出す）、
// 共通のチャットからほかのプロジェクトへ書くときだけ設定に従って聞く（aiTaskBase.ts）。中身は aiTaskReads.ts・aiTaskWrites.ts・aiTaskProposals.ts
import { z } from "zod";
import { defineAiTool, type AiToolGroup } from "@/foundation/core/aiTools/tool";
import { isCommonChatTurn, projectRefInput, projectRefSchema } from "@/features/chat/core/index";
import { TASK_PHASE_LABELS, TASK_PHASES, TASK_STATE_LABELS, TASK_STATES, taskPhaseOf } from "@shared/chat/chatTask";
import { nextMoveLines, nextStateOf } from "@shared/tasks/flow";
import { FINDING_STATUSES, REVIEW_PARTS, REVIEW_SIDES, reviewCheckingStateOf, type FindingStatus } from "@shared/tasks/reviews";
import { WAITS_ASK_EXCEPTION, WAITS_BEFORE_MERGE, WAITS_WHEN } from "@shared/tasks/promptRules";
import { askMoveTo, startButtonsOf } from "@shared/tasks/startButtons";
import { isStepWritingState } from "@shared/tasks/steps";
import { CANDIDATE_EDIT_KINDS, LINK_CHAT_ACTIONS, TASK_EDIT_KINDS, TASK_TOOLS } from "@shared/tasks/tools";
import { AI_PROPOSAL_KINDS, TASK_NAME_MAX, TASK_REF_KINDS, TASK_REF_TARGET_MAX, TASK_SEARCH_MAX, TASK_TEXT_MAX } from "@shared/tasks/types";
import { TASK_WAIT_REASON_MAX } from "@shared/tasks/waits";
import type { TaskToolDeps } from "./aiTaskBase";
import { proposeTask } from "./aiTaskProposals";
import { createTaskReads } from "./aiTaskReads";
import { DONE_BY_USER } from "./aiStateText";
import { createTaskWrites } from "./aiTaskWrites";
import { aiFindingMoveNotes } from "./findingModel";

/** 状態の流れ（大グループごとに流れの順で並べる。名前は画面と同じものを使い、状態を変えたときに案内がずれないようにする） */
const STATE_FLOW = TASK_PHASES.map((phase) => TASK_STATES.filter((s) => taskPhaseOf(s) === phase).map((s) => TASK_STATE_LABELS[s]).join(" → ")).join("、");

// 使い方の文の移す先は、表（次の状態・ボタンの移す先・レビューの確認の状態）から作る（文に写すと、流れを変えたときに古い移す先が残るため）
const L = TASK_STATE_LABELS;
/** チャットで頼まれたときに移す先（ボタンと同じ移す先）と、終えた作業の続きを頼まれたときに直に移す状態（［続ける］の「続ける」の頼み方がある状態） */
const ASK_MOVES = `「設計して」「設計を直して」「設計を戻して」は、どの状態からでも${L[askMoveTo("impl_waiting", "design")]}、「実行して」「実装して」は${L[askMoveTo("impl_waiting", "execute")]}、「仕様レビューして」は${L[askMoveTo("spec_writing", "spec_review")]}、実装のあとの「レビューして」は${L[askMoveTo("impl_review_waiting", "review")]}、「直して」は大グループが仕様なら${L[askMoveTo("spec_review_checking", "spec_fix")]}・設計なら${L[askMoveTo("impl_waiting", "design")]}・ほかは${L[askMoveTo("impl_review_checking", "review_fix")]}、「戻して」は大グループが設計なら${L[askMoveTo("impl_waiting", "design")]}。終えた作業の続き（「実装の続きをして」）は${TASK_STATES.filter((s) => startButtonsOf(s).some((b) => b.kind === "continue"))
  .map((s) => L[s])
  .join("・")}へ直に移す`;
/** ステップ作成で、書いたら進む先 */
const STEPS_WRITTEN_TO = TASK_STATES.filter(isStepWritingState)
  .flatMap((s) => {
    const next = nextStateOf(s);
    return next === null ? [] : [L[next]];
  })
  .join("・");

/** タスクのツールの使い方（MCP の instructions として AI に渡す） */
const TASK_INSTRUCTIONS = [
  "list_tasks・read_task・edit_candidate・create_task・edit_task・check_step・link_chat・propose_task は、Kickoff のタスク（ツールパネルの「タスク」。番号付きのフォルダ（資料の置き場）と、状態・ステップ・参考資料の組。番号が ID で「63」「0063」と呼ばれる）とタスク候補（タスク化する前の思いつき）を扱う。どれも聞かずに使う（誰が変えたかは記録に残る）。",
  `「63 を実行して」「仕様レビューして」「設計して」「続けて」「レビューして」「直して」と頼まれたら、read_task で読み、link_chat でこのチャットをつなぐ（読むだけではつながらない）。いまの状態の作業でなければ、確かめを出さずに edit_task の state で当たる状態へ聞かずに移してから始める（${WAITS_ASK_EXCEPTION}。ボタンと同じ移す先: ${ASK_MOVES}）。${L.design_writing}の続きだけは、もう${L.design_writing}でも、始める前に state で${L.design_writing}を指定する（作業するチャットをこのチャットにするため）。`,
  "タスクを作る・名前を変える・取消の理由を直す・タスク候補をゴミ箱へ入れる・タスク候補のフォルダを作る / 名前を変える / 消すのは、頼まれたときだけ。自分で見つけたことは edit_candidate の add でタスク候補へ入れる。",
  "タスクの作業で PR・Issue を作ったら、聞かずに edit_task の add_github でそのタスクに紐づける。ほかの PR・Issue の紐づけ（人が作ったものなど）と外す（remove_github）のは、頼まれたときだけ。番号だけ言われたら「#45」のまま url に渡す（Kickoff がプロジェクトの連携先のリポジトリで、PR か Issue かを引く）。",
  `タスクには、ほかのタスクの完了待ちを付けられる（状態は変わらず、作業も止めない印）。${WAITS_WHEN}。${WAITS_BEFORE_MERGE}。`,
  "ステップは「実装 N」「修正 N」のリスト（実装ステップ作成・実装後レビュー修正ステップ作成に入ると、チェックのあるリストなら次のリストが作られる。いまのリストは、状態に入って最後に使い始めたもの）の行。完了条件は、行に付けた完了条件の印で決まる（1 つのリストに 1 つ。完了条件の行は edit_task の add_step に goal: true を付けて足すと、いちばん下に入って印が付く。付け替えは set_goal）。位置を指定せずに足す行は、いまのリストの完了条件の行の上に入る。チェックのないステップは、どのリストのものでも聞かずに直せる・消せる。チェックの付いたステップは直さない・消さない・チェックを外さない（誤りに気づいたら、チャットで利用者に伝える。直すのは利用者）。",
  `レビュー（仕様レビュー・実装後レビュー）は側ごとに回で記録する。レビュー中に観点を書く・チェックする・指摘を書くと、その側の回が始まる（中断していた回は、見ていたものが同じなら続き、変わっていれば閉じて新しい回）。観点は始めに edit_task の write_viewpoints で書き（チェックのないものだけを書き直し、チェック済みは残る。実装後レビューは part でコード・仕様に分ける）、1 つ見たら check_step の viewpoint_id でチェックを入れる。チェックの付いた観点も、ステップと同じく直さない・消さない・チェックを外さない。最初から見直すときは new_review で新しい回にする。レビューで見つけた問題は edit_task の add_finding でレビュー指摘として登録する（実装後レビューは part でコード・仕様に分ける）。指摘ごとにチップを選ぶ: AI が決めて直してよいものは「AI に任せてよい」（needs_human を省く。☑ が付く）、人に聞きたいもの（直す先がコードか仕様書か迷うものなど）は「人の判断が要る」（needs_human: true と、問い question・選択肢 options（おすすめの 1 つに recommended）・「直さない」の理由 skip_reason）。直すときは ☑ の付いた指摘だけを、答えがあればその答えに従って直し、1 件直すたびに update_finding（finding_status: fixed、note に修正内容）で修正済みにする（再レビューで同じ問題が残っていれば update_finding で未対応へ戻し、チップを付け直す）。☑ の付いた「人の判断が要る」指摘に答えがなければ、直し始める前にチャットで聞き、answer_finding で答えを書く。「この指摘だけ直して」と頼まれたら select_findings で ☑ を付け直す。見送り（update_finding の wont_fix）は、人に頼まれたときだけ（チャットで「直さない」と答えた・見送るよう頼まれたときは note に理由を書き、「そのほか」の答えが直さない意味のときは note を付けない。その答えの文が理由になる）。指摘がなくても、レビューを終えたら確認へ移して止まる。レビュー中から確認（${REVIEW_SIDES.map((side) => L[reviewCheckingStateOf(side)]).join("・")}）へ移すと回を終え、ほかの状態へ移すとレビューを中断して入る前の状態へ戻してから移る（回が始まる前は確認へ移せない）。`,
  `状態は ${TASK_STATES.length} 個で、大グループ（${TASK_PHASES.map((p) => TASK_PHASE_LABELS[p]).join("・")}）に分かれる: ${STATE_FLOW}。AI の番（AI が作業する）は「〜中」と「〜ステップ作成」、仕様作成は利用者と AI で考え、ほかは利用者の番。edit_task の state で、どの状態へも聞かずに移す（${WAITS_ASK_EXCEPTION}。作業を始めるとき・終えたとき・チャットで頼まれたとき。実装待ち・完了確認・取消・取消から戻すも、確かめを出さずに移す）。${DONE_BY_USER}作業を終えたら次へ移す（${nextMoveLines().join("・")}）。ステップ作成では、ステップを書いたらそのまま${STEPS_WRITTEN_TO}へ移して進める（止まるのは利用者がはっきり頼んだときだけ。そのときは「ステップを書いたので確かめてください」と伝え、「進めて」と言われたら移す）。人の番の状態（〜待ち・〜確認・〜修正済み）では、自分では先へ進めない（チャットで頼まれたら移す）。`,
  "AI の番の状態で、作業を頼まれたチャットかその子・孫のチャットの AI が作業中のあいだ（ロック）は、ほかのチャットからの状態の移しと、その状態の作業の書き込み（ステップ・チェック・観点・指摘など）が「チャット〇〇で AI が作業中です」と断られる。そのときは利用者に伝え、終わるのを待つか止めてもらう。",
  "propose_task で確かめを出すのは、つなぎ替えとタスク候補の完了 / 取消だけ（押すのは利用者。出したら待たずに作業を続ける。結果は次に送るときの指示で伝わる）。タスクを消す・ほかのチャットをつなぐのは利用者だけ。",
];

/** 共通のチャットにだけ足す使い方（ほかのプロジェクトのタスクを読み書きできる。チャットはつなげない。番号だけなら共通のタスク） */
const COMMON_TASK_INSTRUCTIONS = [
  "このチャットは共通のチャットなので、project でほかのプロジェクトのタスクも読める。変えるのはほかのプロジェクトへの書き込みなので、利用者の設定によっては承認を聞く。ほかのプロジェクトのタスクにはこのチャットをつなげないので、そのタスクの作業を頼まれたら、このチャットをそのプロジェクトへ移すか（move_workplace の project）、そこに新しいチャットを作るか（create_chat の project）を利用者に聞く。",
  "番号だけ言われたタスク（「63」）は共通のタスク（project を省く）。ほかのプロジェクトのタスクは「kickoff の 63」のように名前を添えて頼まれるので、project にその名前を渡す。ほかのプロジェクトのタスクを伝えるときは「kickoff 0063」のように番号の前にプロジェクトの名前を付ける（ツールの結果もその形）。",
];

/** タスクの番号（AI が読む説明つき） */
/** update_finding の finding_status の説明（AI が変えるときの限り（頼まれたときだけ・人だけ）は findingModel の表から添え、ほかは状態ごとに書く） */
const FINDING_STATUS_DOCS: Record<FindingStatus, { name: string; notes: readonly string[] }> = {
  fixed: { name: "修正済み", notes: [] },
  open: { name: "未対応へ戻す", notes: ["再レビューの再指摘はチップを付け直す", "見送りから戻すときは、いつも人の判断が要るで、前に直さないと決めたことに触れた question と options が要る"] },
  wont_fix: { name: "見送り", notes: ["note に理由"] },
};
const FINDING_STATUS_DOC_ORDER: readonly FindingStatus[] = ["fixed", "open", "wont_fix"];
const findingStatusDoc = (status: FindingStatus): string => {
  const notes = [...aiFindingMoveNotes(status), ...FINDING_STATUS_DOCS[status].notes];
  return `${status} = ${FINDING_STATUS_DOCS[status].name}${notes.length > 0 ? `（${notes.join("。")}）` : ""}`;
};

const taskNumber = () => z.number().int().positive().describe("タスクの番号（「0063」なら 63）");

/** タスクの AI のツールの組（どのチャットにも出す。共通のチャットは project でほかのプロジェクトのタスクも扱う） */
export function taskToolGroup(d: TaskToolDeps): AiToolGroup {
  const reads = createTaskReads(d);
  const writes = createTaskWrites(d);
  return {
    server: "kickoff_chat",
    order: 65,
    instructions: (turn) => [...TASK_INSTRUCTIONS, ...(isCommonChatTurn(d.store.projects, turn) ? COMMON_TASK_INSTRUCTIONS : [])],
    open: () => [
      defineAiTool({
        server: "kickoff_chat",
        name: TASK_TOOLS.list.name,
        title: TASK_TOOLS.list.label,
        description: "タスクとタスク候補の一覧（番号・名前・状態・進み（状態ごとに、ステップ・レビューの観点・直す指摘））。既定では完了・取消を含めない",
        input: {
          query: z.string().max(TASK_SEARCH_MAX).optional().describe("探す文（番号・名前・ステップ・取消の理由・参考資料のメモ・タスク候補の名前。空白で区切ると全部を含むもの）"),
          include_closed: z.boolean().optional().describe("true なら完了・取消のタスクと候補も出す（頼まれたときだけ）"),
          project: projectRefInput("タスクを読む"),
        },
        readOnly: true,
        run: (input, turn) => reads.list(input, turn),
      }),
      defineAiTool({
        server: "kickoff_chat",
        name: TASK_TOOLS.read.name,
        title: TASK_TOOLS.read.label,
        description: "1 つのタスクの中身（状態・フォルダの場所・いまのリストのステップ（ID・チェック・完了条件）と前のリストの要約・レビューの記録と、レビュー中ならいまの回の観点の ID・指摘の ID・参考資料の ID・GitHub の紐づけの ID と状態・確かめ・タスクのチャット）と、このチャットとのつながりを読む（読むだけではつながない）",
        input: { number: taskNumber(), project: projectRefInput("タスクを読む") },
        readOnly: true,
        run: (input, turn) => reads.read(input, turn),
      }),
      defineAiTool({
        server: "kickoff_chat",
        name: TASK_TOOLS.candidate.name,
        title: TASK_TOOLS.candidate.label,
        description:
          "タスク候補（タスク候補のフォルダの中の .md）を足す・タイトルか見出しを変える・Kickoff のゴミ箱へ入れる。見出し（タスク候補の中のフォルダ）を作る・名前を変える・中の候補ごとゴミ箱へ入れる。本文を直すときは、そのファイルを直接書き換える",
        input: {
          kind: z
            .enum(CANDIDATE_EDIT_KINDS)
            .describe(
              "add = 足す・move = タイトルか見出しを変える・trash = Kickoff のゴミ箱へ入れる（頼まれたときだけ。3 日は戻せる）・add_folder = 見出しのフォルダを作る・rename_folder = 見出しのフォルダの名前を変える・trash_folder = 見出しのフォルダを中の候補ごと Kickoff のゴミ箱へ入れる（フォルダの 3 つは頼まれたときだけ。3 日は戻せる）",
            ),
          title: z.string().max(TASK_NAME_MAX).optional().describe("add: 候補のタイトル（ファイル名になる）。move: 新しいタイトル（省くと同じ）"),
          heading: z.string().max(TASK_REF_TARGET_MAX).nullable().optional().describe("add: 入れる見出し（タスク候補の中のフォルダ。「a/b」で入れ子。省くと直下）。move: 新しい見出し（null で直下、省くと同じ）。add_folder・rename_folder・trash_folder: そのフォルダ（「a/b」で入れ子）"),
          name: z.string().max(TASK_NAME_MAX).optional().describe("rename_folder: フォルダの新しい名前（最後の 1 つの名前だけ。ほかのフォルダへは動かさない）"),
          content: z.string().max(1_000_000).optional().describe("add: 候補の本文（Markdown）"),
          path: z.string().max(TASK_REF_TARGET_MAX).optional().describe("move・trash: 候補の、タスク候補のフォルダからの相対パス（list_tasks のタスク候補の行）"),
          project: projectRefInput("タスク候補の"),
        },
        run: (input, turn) => writes.candidates(input, turn),
      }),
      defineAiTool({
        server: "kickoff_chat",
        name: TASK_TOOLS.create.name,
        title: TASK_TOOLS.create.label,
        description:
          "タスクを作る（次の番号のフォルダを作って仕様作成に。頼まれたときだけ）。タスク候補からなら、候補の .md がフォルダへ移る。作ったタスクにはこのチャットをつなぐ（ほかのタスクにつながっていれば、つなぎ替えの確かめを出す。子チャットはつながない）",
        input: {
          name: z.string().max(TASK_NAME_MAX).optional().describe("タスクの名前（from_candidate と、どちらか 1 つ）"),
          from_candidate: z.string().max(TASK_REF_TARGET_MAX).optional().describe("タスク化するタスク候補の、フォルダからの相対パス"),
          project: projectRefInput("タスクを作る"),
        },
        run: (input, turn) => writes.create(input, turn),
      }),
      defineAiTool({
        server: "kickoff_chat",
        name: TASK_TOOLS.edit.name,
        title: TASK_TOOLS.edit.label,
        description: "タスクのステップ・レビューの観点と回・レビュー指摘・参考資料・GitHub の紐づけ・完了待ち・名前・取消の理由を変える、状態を移す（ステップ・観点・指摘・紐づけの ID は read_task で確かめる）",
        input: {
          kind: z
            .enum(TASK_EDIT_KINDS)
            .describe(
              "add_step = ステップを足す（text・after・goal）・edit_step / remove_step = ステップを直す / 消す（step_id。チェックのないものだけ。どのリストのものでも）・set_goal = その行（step_id）に完了条件の印を付け替える（並び・文・チェックは変えない。前の行の印は外れる）・write_viewpoints = いまのレビューの回のチェックのない観点を書き直す（viewpoints。チェック済みは残る）・add_viewpoint = 観点を足す（text・part・after）・edit_viewpoint / remove_viewpoint = 観点を直す / 消す（viewpoint_id。いまの回のチェックのないものだけ）・new_review = レビューを新しい回にする（いまの回を閉じて始め直す）・add_finding = レビュー指摘を登録する（title・body・evidence・part・チップ needs_human と question・options・skip_reason）・update_finding = レビュー指摘の状態を変える（finding_id・finding_status・note。未対応へ戻すときはチップも）・answer_finding = チャットで受けた答えを指摘に書く（finding_id・answer_option か answer_text）・select_findings = 直す範囲の ☑ を選んだ指摘だけに付け直す（finding_ids。「この指摘だけ直して」と頼まれたとき）・add_ref = 参考資料を足す（ref_kind・target・memo）・remove_ref = 参考資料を外す（ref_id）・add_github = GitHub の PR・Issue を紐づける（url）・remove_github = GitHub の紐づけを外す（github_link_id）・add_waits = ほかのタスクの完了待ちを付ける（waits。利用者が待つと決めたら。1 つでも付けられなければ、どれも付けない）・remove_waits = 完了待ちを外す（wait_numbers。頼まれたときだけ）・rename = 名前を変える（name。頼まれたときだけ）・cancel_reason = 取消の理由を直す（reason。頼まれたときだけ）・state = 状態を移す（state）",
            ),
          number: taskNumber(),
          text: z.string().max(TASK_TEXT_MAX).optional().describe("add_step・edit_step: ステップの文。add_viewpoint・edit_viewpoint: 観点の文"),
          goal: z.boolean().optional().describe("add_step: true なら完了条件の行として、完了条件の印を付けてリストのいちばん下に足す（前の行の印は外れる。after とは一緒に使えない）"),
          step_id: z.number().int().positive().optional().describe("edit_step・remove_step・set_goal: ステップの ID"),
          after: z
            .number()
            .int()
            .positive()
            .nullable()
            .optional()
            .describe("add_step: この ID のステップの後ろ（そのステップのリスト）に足す（null でいまのリストの先頭。省くと、いまのリストの完了条件の行の上（完了条件の行がなければいちばん下））。add_viewpoint: この ID の観点の後ろに足す（null で先頭。省くといちばん下）"),
          viewpoints: z
            .array(z.object({ text: z.string().min(1).max(TASK_TEXT_MAX), part: z.enum(REVIEW_PARTS).optional() }))
            .min(1)
            .max(50)
            .optional()
            .describe("write_viewpoints: 見る観点（上から見る順。チェック済みの観点の後ろに並ぶ）"),
          part: z
            .enum(REVIEW_PARTS)
            .optional()
            .describe("add_viewpoint・viewpoints の各要素・add_finding: 実装後レビューの部分（code = コード（省いたとき）・spec = 仕様。仕様レビューの観点と指摘には使わない）"),
          viewpoint_id: z.number().int().positive().optional().describe("edit_viewpoint・remove_viewpoint: 観点の ID（read_task の観点の行）"),
          title: z.string().max(TASK_NAME_MAX).optional().describe("add_finding: レビュー指摘のタイトル"),
          body: z.string().max(TASK_TEXT_MAX).optional().describe("add_finding: レビュー指摘の詳細な内容"),
          evidence: z.string().max(TASK_REF_TARGET_MAX).optional().describe("add_finding: ファイル・行などの根拠"),
          needs_human: z
            .boolean()
            .optional()
            .describe("add_finding・update_finding（open へ戻すとき）: チップ。true = 人の判断が要る（question と options が要る。☑ は付かない）・省くか false = AI に任せてよい（☑ が付く）"),
          question: z.string().max(TASK_TEXT_MAX).optional().describe("add_finding・update_finding（open）: 人に聞く問い（needs_human: true のとき）"),
          options: z
            .array(z.object({ text: z.string().min(1).max(TASK_TEXT_MAX), recommended: z.boolean().optional() }))
            .max(8)
            .optional()
            .describe("add_finding・update_finding（open）: 選択肢（おすすめの 1 つに recommended: true。「直さない」は Kickoff がいつも最後に足すので書かない）"),
          skip_reason: z.string().max(TASK_TEXT_MAX).optional().describe("add_finding・update_finding（open）: 「直さない」の選択肢に添える理由（例: いまの速さで困らないため）"),
          finding_id: z.number().int().positive().optional().describe("update_finding・answer_finding: レビュー指摘の ID"),
          finding_status: z
            .enum(FINDING_STATUSES)
            .optional()
            .describe(`update_finding: 状態（${FINDING_STATUS_DOC_ORDER.map(findingStatusDoc).join("・")}）`),
          note: z
            .string()
            .max(TASK_TEXT_MAX)
            .optional()
            .describe("update_finding: 修正内容（fixed のとき必須）・見送りの理由（wont_fix のとき。「そのほか」の答えのある指摘は省くとその答え）・再指摘の理由。answer_finding: 「直さない」の理由（指摘に理由がないとき）"),
          answer_option: z.number().int().positive().optional().describe("answer_finding: 選んだ選択肢の番号（1 から。選択肢の数 + 1 は「直さない」で、すぐ見送りになる）"),
          answer_text: z.string().max(TASK_TEXT_MAX).optional().describe("answer_finding: 「そのほか」の答え（利用者の言葉のまま）"),
          finding_ids: z
            .array(z.number().int().positive())
            .max(100)
            .optional()
            .describe("select_findings: ☑ を付ける指摘の ID（直す範囲の中の未対応だけ。範囲の中のほかの ☑ は外れ、範囲の外の ☑ は変えない）"),
          ref_kind: z.enum(TASK_REF_KINDS).optional().describe("add_ref: 参考資料の種類（note = ノート・task = タスク・file = 作業場所のファイル・url・chat = チャット）"),
          target: z.string().max(TASK_REF_TARGET_MAX).optional().describe("add_ref: 先（note はノートのフォルダからの相対パス・file は作業場所からの相対パス・task は番号（ほかのプロジェクトのタスクは ref_project も）・url は URL・chat はチャットの ID）"),
          ref_project: projectRefSchema
            .optional()
            .describe("add_ref で ref_kind: task のとき: 参考資料にするタスクのプロジェクトの名前か ID（省くと、変えるタスクと同じプロジェクト）。ほかのプロジェクトを指せるのは共通のチャットからだけ"),
          memo: z.string().max(TASK_TEXT_MAX).optional().describe("add_ref: なぜ参考か（短く）"),
          ref_id: z.number().int().positive().optional().describe("remove_ref: 参考資料の ID"),
          url: z
            .string()
            .max(TASK_REF_TARGET_MAX)
            .optional()
            .describe("add_github: 紐づける PR・Issue の URL（github.com。ほかのリポジトリも可）か、プロジェクトの連携先のリポジトリの「#番号」"),
          github_link_id: z.number().int().positive().optional().describe("remove_github: GitHub の紐づけの ID（read_task の GitHub の行）"),
          waits: z
            .array(z.object({ number: z.number().int().positive(), reason: z.string().max(TASK_WAIT_REASON_MAX).optional() }))
            .min(1)
            .max(50)
            .optional()
            .describe("add_waits: 完了を待つ相手のタスクの番号と、待つ理由（短く。もう付いている相手に渡すと、理由だけを直す）。同じプロジェクトのタスクだけ"),
          wait_numbers: z.array(z.number().int().positive()).min(1).max(50).optional().describe("remove_waits: 外す相手のタスクの番号"),
          name: z.string().max(TASK_NAME_MAX).optional().describe("rename: 新しい名前"),
          reason: z.string().max(TASK_TEXT_MAX).optional().describe("cancel_reason・state（cancelled へ移すとき。省ける）: 取消の理由"),
          state: z
            .enum(TASK_STATES)
            .optional()
            .describe(`state: 移す先（${TASK_STATES.map((s) => `${s} = ${L[s]}`).join("・")}。どれも聞かずに移せる。${WAITS_ASK_EXCEPTION}）`),
          project: projectRefInput("タスクの"),
        },
        run: (input, turn) => writes.edit(input, turn),
      }),
      defineAiTool({
        server: "kickoff_chat",
        name: TASK_TOOLS.check.name,
        title: TASK_TOOLS.check.label,
        description: "ステップ（step_id）かレビューの観点（viewpoint_id）にチェックを入れる・外す（1 つ終えたら・見終えたらすぐ入れる。利用者の画面にすぐ出る。チェックの付いたもののチェックは外さない）",
        input: {
          number: taskNumber(),
          step_id: z.number().int().positive().optional().describe("ステップの ID（viewpoint_id と、どちらか 1 つ）"),
          viewpoint_id: z.number().int().positive().optional().describe("レビューの観点の ID（いまのレビューの回のもの。step_id と、どちらか 1 つ）"),
          checked: z.boolean().optional().describe("false ならチェックを外す（省くと入れる）"),
          project: projectRefInput("タスクの"),
        },
        run: (input, turn) => writes.check(input, turn),
      }),
      defineAiTool({
        server: "kickoff_chat",
        name: TASK_TOOLS.link.name,
        title: TASK_TOOLS.link.label,
        description: "このチャットをタスクにつなぐ・外す（つなぐのは、このチャットがどのタスクにもつながっていないときだけ。子チャットは親と同じタスクになるので、つなぐ・外すはできない）",
        input: {
          number: taskNumber(),
          action: z.enum(LINK_CHAT_ACTIONS).optional().describe("link = つなぐ（省いたとき）・unlink = 外す"),
          project: projectRefInput("タスクの"),
        },
        run: (input, turn) => writes.link(input, turn),
      }),
      defineAiTool({
        server: "kickoff_chat",
        name: TASK_TOOLS.propose.name,
        title: TASK_TOOLS.propose.label,
        description:
          "利用者が押すと変わる確かめを出す（つなぎ替えとタスク候補の完了 / 取消だけ。待たない。同じタスク・候補の同じ種類のまだ押されていない確かめは置き換わる）。状態を移す・チェックのないステップを直すのに確かめは出さない（edit_task で聞かずにする）",
        input: {
          kind: z
            .enum(AI_PROPOSAL_KINDS)
            .describe(
              "relink_chat = このチャットをこのタスクへつなぎ替える（子チャットは出せない）・candidate_done / candidate_cancel = タスク候補を完了 / 取消にする（candidate_path。取消は reason）",
            ),
          number: taskNumber().optional().describe("relink_chat: つなぎ替える先のタスクの番号（「0063」なら 63）"),
          candidate_path: z.string().max(TASK_REF_TARGET_MAX).optional().describe("candidate_done・candidate_cancel: 候補の、タスク候補のフォルダからの相対パス"),
          reason: z.string().max(TASK_TEXT_MAX).optional().describe("candidate_cancel: 取消の理由の下書き（利用者が直せる）"),
          note: z.string().max(TASK_TEXT_MAX).optional().describe("利用者に添える一言（なぜ出すか）"),
          project: projectRefInput("タスクの"),
        },
        run: (input, turn) => proposeTask(d, input, turn),
      }),
    ],
  };
}
