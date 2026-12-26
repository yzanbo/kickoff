// タスクの取り決め（ルートは src/features/tasks/core/routes.ts）。:number はプロジェクトの中のタスクの番号。
// 変える操作は、変えたあとの 1 件の画面を返す（画面は知らせを待たずに入れ替える）。スマホには開かない（スマホはチャットの名前の番号とバッジだけ）
import { empty, route, type Contract } from "@shared/foundation/contract";
import type { TaskBranchSettings } from "./branches";
import type { ClosingBody, ClosingOutcome, ClosingPlan, RemoteCheckResult } from "./closing";
import type { NewGitHubLinkBody, TaskGitHubStates } from "./githubLinks";
import type { TaskPrompt, TaskPromptBody } from "./prompts";
import type { CandidateFolderRef, CandidateFolderRenameBody, CandidateMoveBody, CandidatePatch, NewCandidateBody, NewCandidateFolderBody } from "./candidateBodies";
import type { FindingPatch, FindingSelectionBody, NewFindingBody, NewViewpointBody, ViewpointPatch } from "./reviews";
import type {
  CandidateItem,
  FixTaskChatBody,
  FixTaskChatResult,
  LinkChatBody,
  NewRefBody,
  NewStepBody,
  NewTaskBody,
  NewTaskChatBody,
  NewTaskChatResult,
  ReviewTaskChatBody,
  ReviewTaskChatResult,
  StartTaskChatBody,
  StartTaskChatResult,
  StepPatch,
  TaskBoard,
  TaskBranchNameBody,
  TaskBranchNameResult,
  TaskDetail,
  TaskIndexEntry,
  TaskImportBody,
  TaskImportResult,
  TaskPatch,
  TaskProposal,
  TaskSearchResult,
} from "./types";
import type { TaskWaitsBody } from "./waits";
import type { TaskWorkplace } from "./workplace";

/** 確かめを押すときの中身（cancel_reason はタスク候補の取消の理由で、省けば確かめの下書き。空なら断る） */
export interface ProposalAnswer {
  cancel_reason?: string;
}

export const taskContract = {
  /** 全プロジェクトのタスク（⌘K。番号の付いたタスクだけ。DB の覚えをそのまま返し、置き場は読み直さない。並びはプロジェクト・番号の順） */
  "GET /api/tasks": route<never, TaskIndexEntry[]>(),
  /** 一覧（タスク・タスク候補・取り込み待ち。フォルダの名前が変わっていれば、控えの番号で見つけ直して覚え直す） */
  "GET /api/projects/:projectId/tasks": route<never, TaskBoard>(),
  /** 一覧を探す（番号・名前・取消の理由・ステップの文・参考資料のメモ・タスク候補の名前。q がない・空なら全部） */
  "GET /api/projects/:projectId/task-search": route<never, TaskSearchResult, { q?: string }>(),
  /** 1 件（ないタスクは 404） */
  "GET /api/projects/:projectId/tasks/:number": route<never, TaskDetail>(),
  /** タスクを作る（次の番号でフォルダを作り仕様作成に。タスク候補からなら .md をフォルダへ移す。同じ名前のフォルダがあれば 409） */
  "POST /api/projects/:projectId/tasks": route<NewTaskBody, TaskDetail>({ status: 201 }),
  /**
   * 状態・取消の理由・名前（フォルダの名前）を変える（状態はどこからどこへも移せ、移し方 via が要る（省けば 400。menu・drag で AI の番へは 400）。
   * 元に戻す（undo）は、レビュー中から中断して戻すのと、片付けの知らせの出ている完了・取消から戻す先へ戻すのだけ（ほかは 400。戻す先が青で、完了・取消にした
   * AI のチャットかその子孫が作業中なら 409）。移しても直す指摘の ☑・ステップの確定・レビューの記録は消さない。取消の理由は省ける。
   * チャットのアーカイブとワークツリーの片付けは POST …/cleanup）
   */
  "PATCH /api/projects/:projectId/tasks/:number": route<TaskPatch, TaskDetail>(),
  /**
   * 片付けの計画（つないだチャットの様子と、そのチャットがいま使っているワークツリー。git を呼ぶので、1 件の画面を開いたときに読む）。
   * deleting = 消すと選んでいるブランチ（空白でつなぐ。まとめて除いて、たどれなくなるコミットを数える）
   */
  "GET /api/projects/:projectId/tasks/:number/cleanup": route<never, ClosingPlan, { deleting?: string; remotes?: string; merged?: string }>(),
  /** 残っているブランチの、GitHub 側の様子（GitHub に聞くので時間がかかる。答えは覚えない） */
  "GET /api/projects/:projectId/tasks/:number/cleanup/remotes": route<never, RemoteCheckResult[]>(),
  /**
   * 選んだものを片付ける（最後まで待って答える）。to = 片付けたあとの状態（null ならいまのままで、知らせを消す）。見せたときから失うものが増えた・ブランチが変わったなどなら、
   * 何も変えずに changed（新しい計画）。一部でもできなければ partial で、完了・知らせを消すまでは進めない（取消は、確かめのあと先に移す）。
   * 片付けている途中・知らせが出ていない・つないだチャットが作業中（取消のほか）なら、何も変えずに 409
   */
  "POST /api/projects/:projectId/tasks/:number/cleanup": route<ClosingBody, ClosingOutcome>(),
  /** 片付けの知らせを閉じる（×。印を消すだけ。出ていなければ何もしない。片付けている途中は 409） */
  "DELETE /api/projects/:projectId/tasks/:number/cleanup-notice": route<never, TaskDetail>(),
  /** タスクを消す（フォルダを Kickoff のゴミ箱へ入れ、管理の情報を消す。つないだチャットは消さない。番号は使い直さない） */
  "DELETE /api/projects/:projectId/tasks/:number": empty(),
  /** ステップを足す（足す先のリストと位置は NewStepBody。位置を指定しなければ、そのリストの完了条件の行の上へ） */
  "POST /api/projects/:projectId/tasks/:number/steps": route<NewStepBody, TaskDetail>({ status: 201 }),
  /** ids の順に並べ直す（書いていないものは後ろに続ける） */
  "PUT /api/projects/:projectId/tasks/:number/steps/order": route<{ ids: number[] }, TaskDetail>(),
  /** ステップの文・チェックを変える・完了条件にする（goal。並びは変えずに、同じリストの完了条件をこの行へ移す） */
  "PATCH /api/projects/:projectId/tasks/:number/steps/:stepId": route<StepPatch, TaskDetail>(),
  "DELETE /api/projects/:projectId/tasks/:number/steps/:stepId": route<never, TaskDetail>(),
  /** レビューの観点を足す（どのレビューにも。部分は実装後レビューだけで、省けばコード） */
  "POST /api/projects/:projectId/tasks/:number/reviews/:reviewId/viewpoints": route<NewViewpointBody, TaskDetail>({ status: 201 }),
  /** レビューの観点の文・チェックを変える（人はチェック済みの観点も直せる） */
  "PATCH /api/projects/:projectId/tasks/:number/viewpoints/:viewpointId": route<ViewpointPatch, TaskDetail>(),
  "DELETE /api/projects/:projectId/tasks/:number/viewpoints/:viewpointId": route<never, TaskDetail>(),
  /**
   * レビュー指摘を登録する（レビュー中で回が始まっていれば、その回に紐づけ、ほかは手動登録で、側は大グループで決まる。部分は実装側だけで、省けばコード）。
   * 人が足した指摘は「AI に任せてよい」で ☑ が付く
   */
  "POST /api/projects/:projectId/tasks/:number/findings": route<NewFindingBody, TaskDetail>({ status: 201 }),
  /**
   * レビュー指摘を変える（状態・☑・チップ・答え。見送りには理由 note が要る。☑ は未対応にだけ付けられ、ほかは 400。「直さない」の答えはすぐ見送りで、
   * AI が理由を書いていなければ note が理由。未対応へ戻すと ☑ が付き、答えは消える）
   */
  "PATCH /api/projects/:projectId/tasks/:number/findings/:findingId": route<FindingPatch, TaskDetail>(),
  /** 直す範囲の未対応の ☑ をまとめて付ける・外す（［すべてチェック］・［チェックをすべて外す］。範囲の外の ☑ は変えない） */
  "PUT /api/projects/:projectId/tasks/:number/findings/selection": route<FindingSelectionBody, TaskDetail>(),
  /** GitHub の PR・Issue を紐づける（URL の正規化と重複防止はコアで行う） */
  "POST /api/projects/:projectId/tasks/:number/github-links": route<NewGitHubLinkBody, TaskDetail>({ status: 201 }),
  /** GitHub の PR・Issue との紐づけだけを解除する */
  "DELETE /api/projects/:projectId/tasks/:number/github-links/:linkId": route<never, TaskDetail>(),
  /** 紐づけた PR・Issue の状態（GitHub に聞く。10 秒まで待ち、間に合わなければ最後に確認したもの）と、プロジェクトの連携先 */
  "GET /api/projects/:projectId/tasks/:number/github-states": route<never, TaskGitHubStates>(),
  "POST /api/projects/:projectId/tasks/:number/refs": route<NewRefBody, TaskDetail>({ status: 201 }),
  "PATCH /api/projects/:projectId/tasks/:number/refs/:refId": route<{ memo: string | null }, TaskDetail>(),
  "DELETE /api/projects/:projectId/tasks/:number/refs/:refId": route<never, TaskDetail>(),
  /**
   * チャットを直につなぐ（同じプロジェクトのチャットだけ。ほかのプロジェクトは 400。ほかのタスクにつながっていれば、relink を付けなければ 409。
   * 子孫は引き継ぐ。記録に残し、知らせの tasks（前と後のタスク）と chat（チャットと子孫）を出す）
   */
  "POST /api/projects/:projectId/tasks/:number/chats": route<LinkChatBody, TaskDetail>({ status: 201 }),
  /** チャットを外す（直につないだ・引き継いだもの。フォルダの中のファイルのチャットと、このタスクにつながっていないチャットは 409） */
  "DELETE /api/projects/:projectId/tasks/:number/chats/:chatId": route<never, TaskDetail>(),
  /**
   * 新しいチャットで頼む（1 件の画面の頼むボタン。kind のボタンがいまの状態になければ 409、直すボタンで直す範囲の ☑ が 0 件でも 409。
   * チャットを作って最初の作業の前に直につなぎ、ボタンの移す先へ移す（送信待ちに入れたときも。直すボタンはチャットを作る前に移し、作れなければ戻す）。
   * new_worktree_branch があれば new_worktree_base の元からワークツリーを作り、worktree_path があればいまあるそのワークツリーで動かす
   * （このプロジェクトのワークツリーでなければ 400 / 404。共通は 409。両方は 400）。新しいワークツリーは用意を待たずに返し、用意ができてから送る
   */
  "POST /api/projects/:projectId/tasks/:number/new-chat": route<NewTaskChatBody, NewTaskChatResult>({ status: 201 }),
  /** 確認の状態から、いまあるチャットで直すボタンの修正を始める（kind が直すボタンでなければ 409・☑ が 0 件でも 409。移してから送り、送れなければ戻す） */
  "POST /api/projects/:projectId/tasks/:number/fix-chat": route<FixTaskChatBody, FixTaskChatResult>(),
  /** いまあるチャットへ実装後レビューを頼む（照らし合わせてから実装後レビュー中へ移し、ゲートを付けて送る。送れなければ戻す。回は送るときに始まる） */
  "POST /api/projects/:projectId/tasks/:number/review-chat": route<ReviewTaskChatBody, ReviewTaskChatResult>(),
  /**
   * いまあるチャットに、直すボタンと実装後レビューのほかの頼むボタン（仕様レビュー開始・再レビュー・実行する・［続ける］）で頼む（kind のボタンがいまの状態になければ 409。
   * 直すボタンは fix-chat、実装後レビューは review-chat で頼む（400））。ロック中は 409。ボタンの移す先へ移し、頼んだチャットを作業を頼まれたチャットにしてから送り、
   * 送れなければ戻す。実行する・実装中の［続ける］などは、頼んだチャットの作業場所を実装の作業場所に記録する。move があれば、作業場所を移してから送る予約に置いて
   * すぐ返す（fix-chat も。取りやめたら、移す前の状態へ戻し、draft をポップオーバーへ戻す）
   */
  "POST /api/projects/:projectId/tasks/:number/start-chat": route<StartTaskChatBody, StartTaskChatResult>(),
  /** 取りやめた予約から戻した、頼むボタン（kind）のポップオーバーの内容を捨てる（既定に戻す。なくても 200） */
  "DELETE /api/projects/:projectId/tasks/:number/start-drafts/:kind": route<never, TaskDetail>(),
  /**
   * 人が実装の作業場所の記録を書き換える（実装後レビューの頼む先の［実装の作業場所をここにする］と、記録を確かめられないときに新しいチャットで選んだ作業場所。
   * 状態を問わず書き換える。ワークツリーは、このプロジェクトのいまあって使えるものだけ（ほかは 400、フォルダがなければ 404）。本体のパスは本体として記録する。
   * 変わったら知らせ tasks を出す）
   */
  "PUT /api/projects/:projectId/tasks/:number/impl-workplace": route<TaskWorkplace, TaskDetail>(),
  /**
   * 新しいワークツリーのブランチの名前の案を AI に 1 回だけ聞く（「タスクを実行する」の［AI に考えてもらう］／［この設定で提案］）。
   * 聞けない AI・答えから名前を作れない・聞けなかったら 400。ないタスクは 404
   */
  "POST /api/projects/:projectId/tasks/:number/branch-name": route<TaskBranchNameBody, TaskBranchNameResult>(),
  /** プロジェクトのタスク用ブランチ名接頭辞の固定設定（未保存時は既定値 task/・AI編集可） */
  "GET /api/projects/:projectId/task-branch-settings": route<never, TaskBranchSettings>(),
  /** プロジェクトのタスク用ブランチ名接頭辞の固定設定を保存し、知らせ task_branch_settings を出す（共通プロジェクトは 409） */
  "PUT /api/projects/:projectId/task-branch-settings": route<TaskBranchSettings, TaskBranchSettings>(),
  /** タスクの頼み方（仕様レビュー開始・仕様修正開始・実行する・続ける・実装後レビューを頼む・実装後レビュー指摘を直す。変えていないものは既定の文） */
  "GET /api/projects/:projectId/task-prompts": route<never, TaskPrompt[]>(),
  /** 頼み方を変える（text が null・空なら既定に戻す。知らない種類・長すぎる文は 400）。変えたあとの全部の種類を返し、知らせ task_prompts を出す */
  "PUT /api/projects/:projectId/task-prompts/:kind": route<TaskPromptBody, TaskPrompt[]>(),
  /**
   * 取り込み待ちのフォルダを取り込む（人だけ。控えがあれば控えのとおり、なければ名前の頭の印の状態か仕様作成で。印はフォルダと中の同じ名前のファイルの名前から外す。
   * 名前が番号で始まるチャットをつなぎ、名前から番号と印を外す。取り込めないもの（もうない・同じ番号のタスクがある）は failed に理由を返し、ほかは続ける）
   */
  "POST /api/projects/:projectId/task-imports": route<TaskImportBody, TaskImportResult>(),
  /** タスク候補を入れる（_candidates/見出し/タイトル.md を作る。同じ名前があれば 409。numbered なら番号を付ける） */
  "POST /api/projects/:projectId/candidates": route<NewCandidateBody, CandidateItem>({ status: 201 }),
  /** タスク候補の名前を変える（ない候補は 404・同じ名前があれば 409。状態・記録・ノートのチャットは付いていく） */
  "POST /api/projects/:projectId/candidates/move": route<CandidateMoveBody, CandidateItem>(),
  /** タスク候補を完了・取消にする・戻す（番号もフォルダも作らない。.md は動かさない） */
  "PATCH /api/projects/:projectId/candidates": route<CandidatePatch, CandidateItem>(),
  /** タスク候補のフォルダを作る（同じ名前があれば 409。numbered なら番号を付ける）。消すのはノートのゴミ箱の道（中のタスク候補ごと） */
  "POST /api/projects/:projectId/candidate-folders": route<NewCandidateFolderBody, CandidateFolderRef>({ status: 201 }),
  /** タスク候補のフォルダの名前を変える（ないフォルダは 404・同じ名前があれば 409。中のタスク候補・状態・ノートのチャットは付いていく） */
  "PATCH /api/projects/:projectId/candidate-folders": route<CandidateFolderRenameBody, CandidateFolderRef>(),
  /** まだ押されていない確かめ（タスクとタスク候補の分。古い順） */
  "GET /api/projects/:projectId/task-proposals": route<never, TaskProposal[]>(),
  /** 1 つの確かめ（チャットのカードが、ツールの結果の確かめ ID から読む。共通のチャットが出したほかのプロジェクトの分もあるのでプロジェクトを指さない。ないものは 404） */
  "GET /api/task-proposals/:proposalId": route<never, TaskProposal>(),
  /** 確かめを押す（もう押せない確かめは 409「済んでいます」） */
  "POST /api/projects/:projectId/task-proposals/:proposalId/accept": route<ProposalAnswer, TaskProposal>(),
  /** 確かめを［しない］で閉じる（記録に残す） */
  "POST /api/projects/:projectId/task-proposals/:proposalId/reject": route<never, TaskProposal>(),
} as const satisfies Contract;

/** 完了待ちの取り決め（ルートは src/features/tasks/core/waitRoutes.ts。処理のファイルを分けるため、上とは別の組にする） */
export const taskWaitsContract = {
  /** 完了待ちを付ける・外す・理由を直す（差分。1 つでも断ったら全部変えない）。待つ側の状態は変わらない */
  "POST /api/projects/:projectId/tasks/:number/waits": route<TaskWaitsBody, TaskDetail>(),
  /** 「✓ 待ちが終わりました」を消す（人が自分でそのタスクを開いたとき。出ていなければ何もしない） */
  "DELETE /api/projects/:projectId/tasks/:number/waits-ended": empty<never>(),
} as const satisfies Contract;
