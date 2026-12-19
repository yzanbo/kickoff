// chatList がプロジェクトの画面の見出し（projectHeaderStats）に出すもの: 範囲ごとの状態の数の組（このプロジェクト・すべて）
import type { ProjectHeaderStat } from "@/features/projects/ui";
import { ProjectStateScopes } from "./activeChats/StateScopeGroup";

export const stateScopesItem: ProjectHeaderStat = { id: "stateScopes", order: 10, Component: ProjectStateScopes };
