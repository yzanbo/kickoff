// レビュー（仕様レビュー・実装後レビュー）の記録・観点・指摘・経緯の型と純粋な計算。コア・画面・AI の文で同じ形を使う
import type { TaskState } from "@shared/chat/chatTask";
import type { Actor } from "@shared/foundation/actors";

/** レビューの側（spec = 仕様レビュー・impl = 実装後レビュー）。記録と番号は側ごとに別に持つ（中断した仕様レビューが実装後レビューの続きにならないように） */
export const REVIEW_SIDES = ["spec", "impl"] as const;
export type ReviewSide = (typeof REVIEW_SIDES)[number];
export const REVIEW_SIDE_LABELS: Record<ReviewSide, string> = { spec: "仕様レビュー", impl: "実装後レビュー" };

/** 側ごとの確認の状態と、状態の履歴がないときに中断で戻る先（流れの 1 つ前の状態） */
const SIDE_STATES: Record<ReviewSide, { checking: TaskState; back: TaskState }> = {
  spec: { checking: "spec_review_checking", back: "spec_writing" },
  impl: { checking: "impl_review_checking", back: "impl_review_waiting" },
};

/** レビュー中の状態の側（レビュー中でなければ null） */
export const reviewingSideOf = (state: TaskState): ReviewSide | null => (state === "spec_reviewing" ? "spec" : state === "impl_reviewing" ? "impl" : null);
/** その側の確認の状態（レビューを終えて入る先） */
export const reviewCheckingStateOf = (side: ReviewSide): TaskState => SIDE_STATES[side].checking;
/** 状態の履歴に入る前の行がないとき（取り込んだタスクなど）に、中断して戻る先 */
export const reviewFallbackBackOf = (side: ReviewSide): TaskState => SIDE_STATES[side].back;

/**
 * レビューの記録の状態（in_progress = 進行中・interrupted = 中断中（次に始めるとき、見ていたものが同じなら続きにする）・
 * closed = 中断して閉じた（見ていたものが変わった・新しい回にした）・completed = 完了（確認へ進んで件数を固めた））。
 * 進行中と中断中の記録は、側ごとに多くても 1 つ
 */
export const REVIEW_STATUSES = ["in_progress", "interrupted", "closed", "completed"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];
export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = { in_progress: "進行中", interrupted: "中断中", closed: "中断して閉じた", completed: "完了" };

/** まだ終えていない記録（進行中・中断中。次に始めるときに続きにできる） */
export const isOpenReview = (status: ReviewStatus): boolean => status === "in_progress" || status === "interrupted";

/** 実装後レビューの部分（code = コード・spec = 仕様。観点と指摘を見出しの下に分けて並べる。仕様レビューは部分を持たない） */
export const REVIEW_PARTS = ["code", "spec"] as const;
export type ReviewPart = (typeof REVIEW_PARTS)[number];
export const REVIEW_PART_LABELS: Record<ReviewPart, string> = { code: "コード", spec: "仕様" };

/** レビュー対象になった作業場所の種類（main = プロジェクト本体・worktree = ワークツリー） */
export const REVIEW_WORKPLACE_KINDS = ["main", "worktree"] as const;
export type ReviewWorkplaceKind = (typeof REVIEW_WORKPLACE_KINDS)[number];

/** レビュー対象になった作業場所（画面・API で渡す形） */
export interface ReviewWorkplace {
  kind: ReviewWorkplaceKind;
  worktree_path: string | null;
}

/** レビュー指摘の状態（未対応・修正済み・見送り） */
export const FINDING_STATUSES = ["open", "fixed", "wont_fix"] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];
export const FINDING_STATUS_LABELS: Record<FindingStatus, string> = {
  open: "未対応",
  fixed: "修正済み",
  wont_fix: "見送り",
};

/**
 * 指摘の経緯の種類（reported = 初回報告・fixed = 修正済み・wont_fix = 見送り・reopened = 未対応へ戻した（再指摘・訂正・人が戻した）・
 * answered = 問いに答えた（答えを消しても、何と答えたかが経緯に残るように、答えたときに書く））
 */
export const FINDING_ENTRY_KINDS = ["reported", "fixed", "wont_fix", "reopened", "answered"] as const;
export type FindingEntryKind = (typeof FINDING_ENTRY_KINDS)[number];
export const FINDING_ENTRY_KIND_LABELS: Record<FindingEntryKind, string> = {
  reported: "報告",
  fixed: "修正済み",
  wont_fix: "見送り",
  reopened: "再指摘",
  answered: "答え",
};

/** 「人の判断が要る」指摘の選択肢（AI が書く。recommended = おすすめ。「直さない」は入れない: Kickoff がいつも最後に出し、AI はその理由だけを書く） */
export interface FindingOption {
  text: string;
  recommended: boolean;
}

/** 答えた所（screen = 画面で選んだ・書いた・chat = チャットで受けた答えを AI が書いた） */
export const FINDING_ANSWER_VIAS = ["screen", "chat"] as const;
export type FindingAnswerVia = (typeof FINDING_ANSWER_VIAS)[number];

/** 答えの種類（option = 選択肢を選んだ・other = 「そのほか」に文を書いた・skip = 「直さない」を選んだ） */
export const FINDING_ANSWER_KINDS = ["option", "other", "skip"] as const;
export type FindingAnswerKind = (typeof FINDING_ANSWER_KINDS)[number];

/** 問いへの答え（option は選んだ選択肢の番号（0 から。ほかの種類は null）・text は「そのほか」の文（ほかの種類は null）） */
export interface FindingAnswer {
  kind: FindingAnswerKind;
  option: number | null;
  text: string | null;
  via: FindingAnswerVia;
  answered_at: string;
}

/** レビューの記録（1 回分。番号は側ごとに 1 から。閉じた回も番号を使う） */
export interface TaskReview {
  id: number;
  side: ReviewSide;
  /** その側で何回目のレビューか（1 から） */
  review_number: number;
  status: ReviewStatus;
  /** レビュー対象になった作業場所の種類（null = 旧タスクなど作業場所が記録されていない） */
  workplace_kind: ReviewWorkplaceKind | null;
  /** workplace_kind === "worktree" のときのワークツリーのパス（ほかは null） */
  worktree_path: string | null;
  /** 完了時に確定した、その回で報告した指摘数（完了していない・旧記録からの移行で不明なら null） */
  finding_count: number | null;
  started_at: string;
  /** 完了した時刻（完了していなければ null） */
  completed_at: string | null;
}

/** レビューの観点（レビューごとのチェックできるリストの 1 行。並びは渡した順） */
export interface TaskReviewViewpoint {
  id: number;
  review_id: number;
  /** 部分（実装後レビューの観点だけ。仕様レビューは null） */
  part: ReviewPart | null;
  text: string;
  /** チェックした時刻（null = まだ） */
  checked_at: string | null;
  /** チェックしたのは人か AI か（まだなら null） */
  checked_by: Actor | null;
}

/** 指摘の経緯・各回での報告の 1 件 */
export interface TaskReviewFindingEntry {
  id: number;
  /** 報告・再指摘されたレビューの記録の ID（修正・見送り・回に紐づかない手動登録は null） */
  review_id: number | null;
  /** review_id のレビューの側と番号（なければ null） */
  review_side: ReviewSide | null;
  review_number: number | null;
  kind: FindingEntryKind;
  /** 修正内容・見送り理由・再指摘の理由など（なければ null） */
  note: string | null;
  actor: Actor;
  created_at: string;
}

/** レビュー指摘 1 件 */
export interface TaskReviewFinding {
  id: number;
  /** 最初に報告されたレビューの記録の ID（手動登録などで回に紐づかない場合は null） */
  first_review_id: number | null;
  /** first_review_id のレビューの側と番号（なければ null） */
  first_review_side: ReviewSide | null;
  first_review_number: number | null;
  title: string;
  body: string;
  /** ファイル・行などの根拠（なければ null） */
  evidence: string | null;
  /** 側（レビューの指摘はそのレビューの側、どのレビューにも属さない指摘は足したときの大グループで決める。findings.ts の sideOfPhase） */
  side: ReviewSide;
  /** 部分（実装側の指摘だけ。仕様側は null） */
  part: ReviewPart | null;
  status: FindingStatus;
  /** 最新の修正内容または見送り理由（未対応なら null） */
  resolution: string | null;
  /** ☑（直す指摘の印。未対応の指摘にだけ付く。直し終えると外れる） */
  selected_for_fix: boolean;
  /** チップ（true = 人の判断が要る・false = AI に任せてよい） */
  needs_human: boolean;
  /** AI の問い（なければ null。人がチップを付け替えたときなど） */
  question: string | null;
  /** 選択肢（「直さない」は入れない。なければ null） */
  options: FindingOption[] | null;
  /** 「直さない」の選択肢の理由（AI が書く。書いていなければ null で、選んだ人が理由を書く） */
  skip_reason: string | null;
  /** 答え（まだ答えていない・答えを消したなら null） */
  answer: FindingAnswer | null;
  created_by: Actor;
  updated_by: Actor;
  created_at: string;
  updated_at: string;
  /** 報告・修正・見送り・再指摘の経緯（古い順） */
  entries: TaskReviewFindingEntry[];
}

/** レビューの名前（「実装後レビュー 2 回目」） */
export const reviewTitle = (side: ReviewSide, n: number): string => `${REVIEW_SIDE_LABELS[side]} ${n} 回目`;

/** その側の、まだ終えていない記録（進行中か中断中。なければ undefined） */
export const openReviewOf = <R extends Pick<TaskReview, "side" | "status">>(reviews: readonly R[], side: ReviewSide): R | undefined =>
  reviews.find((r) => r.side === side && isOpenReview(r.status));

/** そのレビューの観点（並びは渡した順のまま） */
export const viewpointsOf = <V extends Pick<TaskReviewViewpoint, "review_id">>(viewpoints: readonly V[], reviewId: number): V[] =>
  viewpoints.filter((v) => v.review_id === reviewId);

/** その側の完了したレビューの数 */
export const completedReviewCountOf = (reviews: readonly Pick<TaskReview, "side" | "status">[], side: ReviewSide): number =>
  reviews.filter((r) => r.side === side && r.status === "completed").length;

/** 指定したレビューで報告または再指摘された指摘（ID の順。同じ指摘が複数回記録されていても 1 件にまとめる） */
export function findingsInReview(findings: readonly TaskReviewFinding[], reviewId: number): TaskReviewFinding[] {
  return findings.filter((f) => f.entries.some((e) => e.review_id === reviewId && (e.kind === "reported" || e.kind === "reopened")));
}

/** どのレビューにも紐づかない指摘（回が始まる前やレビューの外で人が足したものなど） */
export function standaloneFindings(findings: readonly TaskReviewFinding[]): TaskReviewFinding[] {
  return findings.filter((f) => !f.entries.some((e) => e.review_id !== null && (e.kind === "reported" || e.kind === "reopened")));
}

/** レビュー指摘を新しく登録する本文（部分は実装側の指摘だけで、省けばコード。side は人が足した欄の側で、省けばいまの状態で決める） */
export interface NewFindingBody {
  title: string;
  body?: string;
  evidence?: string | null;
  part?: ReviewPart;
  side?: ReviewSide;
}

/** 画面で答える本文（option は選択肢の番号（0 から）・other は「そのほか」の文・skip は「直さない」） */
export type FindingAnswerBody = { kind: "option"; option: number } | { kind: "other"; text: string } | { kind: "skip" };

/**
 * レビュー指摘を変える本文（書いた項目だけ。status は状態（見送りには理由 note が要る）・selected_for_fix は ☑（未対応の指摘だけ）・
 * needs_human はチップ（☑ は変えない）・answer は答え（「直さない」で AI が理由を書いていなければ、note が見送りの理由））
 */
export interface FindingPatch {
  status?: FindingStatus;
  note?: string | null;
  selected_for_fix?: boolean;
  needs_human?: boolean;
  answer?: FindingAnswerBody;
}

/** 直す範囲の未対応の ☑ をまとめて付ける・外す（［すべてチェック］・［チェックをすべて外す］） */
export interface FindingSelectionBody {
  selected: boolean;
}

/** 観点を足す（場所は after の後ろ（null ならそのレビューの先頭）。省けばいちばん下。部分は実装後レビューだけで、省けばコード） */
export interface NewViewpointBody {
  text: string;
  part?: ReviewPart;
  after?: number | null;
}

/** 観点の文・チェックを変える（人はチェックの付いた観点も直せる） */
export interface ViewpointPatch {
  text?: string;
  checked?: boolean;
}
