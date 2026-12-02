// 全 DB の画面の計算（欄の並び・欄の開閉の覚え方・行の説明。純粋。開いている接続の覚え方は state/allDbSelection.ts）
import { DB_ENGINE_LABELS, DB_ENVIRONMENT_LABELS, type DbConnection } from "@shared/database/types";

/** 欄の開閉を覚える場所（右サイドバーの DB の木とは別。欄の並びが違うため） */
export const ALL_DB_FOLD_PLACE = "allDb";

/** いちばん上の欄の見出し（どのプロジェクトにも属さない接続。持ち主は共通の見えないプロジェクト） */
export const COMMON_CONNECTIONS_TITLE = "共通の接続";

/** 全 DB の画面の欄 1 つ */
export interface AllDbSection {
  /** 開閉の覚えのキー（共通の接続は common、プロジェクトは p<id>） */
  foldKey: string;
  /** 接続の持ち主（共通の接続は共通のプロジェクトの id） */
  projectId: number;
  title: string;
  common: boolean;
  /** 覚えていないときに開いているか（共通の接続は開き、プロジェクトは閉じる = 開くまで接続の一覧を読まない） */
  defaultOpen: boolean;
}

/**
 * 欄の並び: いちばん上に共通の接続（共通のプロジェクトがまだ分からない・ないときは null で入れない）、その下にプロジェクトを渡した順で
 * （サイドバーと同じ並び。共通・アーカイブしたものは置く側が外して渡す。共通は上の欄で出すので二重に出さない）
 */
export function allDbSections(common: { id: number } | null, projects: readonly { id: number; name: string }[]): AllDbSection[] {
  const top: AllDbSection[] = common ? [{ foldKey: "common", projectId: common.id, title: COMMON_CONNECTIONS_TITLE, common: true, defaultOpen: true }] : [];
  return [...top, ...projects.map((p) => ({ foldKey: `p${p.id}`, projectId: p.id, title: p.name, common: false, defaultOpen: false }))];
}

/** 行に乗せたときの説明（「名前（PostgreSQL · 本番）を…」。種類と環境は行に印と札でも出す） */
export const connectionRowTip = (c: Pick<DbConnection, "name" | "engine" | "environment">): string => `${c.name}（${DB_ENGINE_LABELS[c.engine]} · ${DB_ENVIRONMENT_LABELS[c.environment]}）を右の DB クライアントで開く`;
