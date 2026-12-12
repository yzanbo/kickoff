// browser がプロジェクトの画面の表（projectViews）に出す画面: ツールパネルのブラウザ（ツールパネルだけ。ほかの中身を見ている間も隠して置く）
import { Globe } from "lucide-react";
import { BROWSER_VIEW_NAME } from "@shared/browser/viewNames";
import type { ProjectViewDef } from "@/features/projects/ui";
import { BrowserViewPage } from "./projectViewPages";

export const browserView: ProjectViewDef = { id: "browser", ...BROWSER_VIEW_NAME, icon: Globe, group: "browser", order: 0, common: true, places: ["toolPanel"], keepAlive: true, Page: BrowserViewPage };
