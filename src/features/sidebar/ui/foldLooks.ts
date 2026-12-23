// サイドバーの開閉の見出しの見た目（FoldHead の look。控えめなまとまりは土台の FOLD_ROW）
import type { FoldLook } from "@/foundation/ui/kit/FoldHead";

/** 自分で作ったグループ（件数は名前の後ろ） */
export const FOLD_GROUP: FoldLook = { wrap: "custom-group", head: "custom-group-head", name: "custom-group-name", count: "custom-group-count" };

/** プロジェクトのグループ（縦並びの見出し。件数は中のプロジェクトの数） */
export const FOLD_PROJECT_GROUP: FoldLook = { wrap: "project-group", head: "project-group-head", name: "project-group-name", count: "project-group-count", iconSize: 14 };

/** 並べ方のまとまり（状態・作業場所・タスク。件数は名前のボタンの中） */
export const FOLD_SECTION: FoldLook = { wrap: "status-group", head: "status-group-head", name: "status-group-name", count: "status-group-count", countInName: true };

/** まとまりの中で「固定」の小見出しの後ろに並ぶ残りを包むクラス（行の表の view が固定を分けるとき。BucketTree） */
export const AFTER_PINNED = "sidebar-after-pinned";
