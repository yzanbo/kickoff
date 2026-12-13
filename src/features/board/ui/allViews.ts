// board が「全」の画面の表（allViews）に出す画面: 全プロジェクト（全プロジェクトのチャットのカンバン。URL は #/ = 初めの画面）
import { LayoutGrid } from "lucide-react";
import { ALL_PROJECTS_ROUTE, type AllViewDef } from "@/features/projects/ui";
import { AllProjectsPage } from "./AllProjectsPage";

// 起動して初めに開く画面なので遅延読み込みにしない（読み込む間、真ん中が空になる）。中身のカンバンはプロジェクトのボードと同じ部品で、すでに読んでいる
export const allProjectsView: AllViewDef = { id: ALL_PROJECTS_ROUTE.id, label: "全プロジェクト", reading: ["ぜんぷろじぇくと", "zenpurojekuto"], words: ["ぷろじぇくと", "purojekuto", "projects", "home"], icon: LayoutGrid, order: 10, defaultShown: true, Page: AllProjectsPage };
