// chatList がプロジェクトの画面の見出し（projectHeaderItems）に出すもの: 範囲ごとの状態の数の組（このプロジェクト・すべて）
import type { ProjectHeaderItem } from "@/features/projects/ui";
import { ProjectStateScopes } from "./activeChats/StateScopeGroup";

export const stateScopesItem: ProjectHeaderItem = { id: "stateScopes", slot: "stats", order: 10, Component: ProjectStateScopes };
