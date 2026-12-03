// 全 DB の画面の計算（欄の並び・欄の開閉の覚え方・行の説明。純粋。開いている接続の覚え方は state/allDbSelection.ts）
import { DB_ENGINE_LABELS, DB_ENVIRONMENT_LABELS, type DbConnection } from "@shared/database/types";
import { projectSection, type AllViewSectionBase } from "@/features/projects/ui";
import { COMMON_CONNECTIONS_TITLE } from "@/features/database/ui/dbFormat";

/** 欄の開閉を覚える場所（ツールパネルの DB の木とは別。欄の並びが違うため） */
export const ALL_DB_FOLD_PLACE = "allDb";

/** 全 DB の画面の欄 1 つ（共通の接続は開閉の覚えのキー common で初めから開き、プロジェクトの欄は閉じる = 開くまで接続の一覧を読まない） */
export interface AllDbSection extends AllViewSectionBase {
  /** 接続の持ち主（共通の接続は共通のプロジェクトの id） */
  projectId: number;
  common: boolean;
}

/**
 * 欄の並び: いちばん上に共通の接続（共通のプロジェクトがまだ分からない・ないときは null で入れない）、その下にプロジェクトを渡した順で
 * （サイドバーと同じ並び。共通・アーカイブしたものは置く側が外して渡す。共通は上の欄で出すので二重に出さない）
 */
export function allDbSections(common: { id: number } | null, projects: readonly { id: number; name: string }[]): AllDbSection[] {
  const top: AllDbSection[] = common ? [{ foldKey: "common", projectId: common.id, title: COMMON_CONNECTIONS_TITLE, common: true, defaultOpen: true }] : [];
  return [...top, ...projects.map((p) => ({ ...projectSection(p), common: false }))];
}

/** 行に乗せたときの説明（「名前（PostgreSQL · 本番）を…」。種類と環境は行に印とバッジでも出す。右クリックは接続のメニュー） */
export const connectionRowTip = (c: Pick<DbConnection, "name" | "engine" | "environment">): string => `${c.name}（${DB_ENGINE_LABELS[c.engine]} · ${DB_ENVIRONMENT_LABELS[c.environment]}）を右の DB クライアントで開く。右クリックで接続のメニュー`;
