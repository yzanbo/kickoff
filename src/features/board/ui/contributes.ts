// board が拡張点に出すもの（app/renderer/registry.ts が入れる）: プロジェクトの画面のボード・「全」の画面の全プロジェクト
import { allViews, projectViews } from "@/features/projects/ui";
import { allProjectsView } from "./allViews";
import { boardView } from "./projectViews";

export const contributes = [projectViews.item(boardView), allViews.item(allProjectsView)];
