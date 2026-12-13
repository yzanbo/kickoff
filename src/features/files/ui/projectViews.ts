// files がプロジェクトの画面の表（projectViews）に出す画面: ファイル・検索
import { Files, Search } from "lucide-react";
import { FILES_VIEW_NAMES } from "@shared/files/viewNames";
import type { ProjectViewDef } from "@/features/projects/ui";
import { codeSearchCommand } from "./codeSearchFocus";
import { EditorViewPage } from "./projectViewPages";

const code = { group: "code", places: ["toolPanel", "chatSide"], followsWorkplace: true, Page: EditorViewPage } as const;

export const filesView: ProjectViewDef = { ...FILES_VIEW_NAMES.files, icon: Files, order: 30, ...code };
export const searchView: ProjectViewDef = { ...FILES_VIEW_NAMES.search, icon: Search, order: 40, openCommand: codeSearchCommand.value.id, ...code };
