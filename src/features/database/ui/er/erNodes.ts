// ER 図の箱（@xyflow/react に渡す物）の組み立て（純粋な関数）
import type { DbErTable } from "@shared/database/types";
import { erColumnsOf, type ErDetail } from "./erLayout";
import type { ErNode } from "./ErTableNode";

export interface ErNodeSource {
  /** 見せるテーブル */
  shown: readonly DbErTable[];
  detail: ErDetail;
  /** 線をつなぐ列（テーブルごと） */
  keyColumns: ReadonlyMap<string, ReadonlySet<string>>;
  positionOf: (name: string) => { x: number; y: number } | null;
  /** 乗せているテーブルと、それにつながったテーブル（乗せていなければ null） */
  hovered: string | null;
  near: ReadonlySet<string> | null;
  /** まわりを見ている中心のテーブル（全体を見ているなら null） */
  focus: string | null;
}

/** 箱を作り直す（位置は positionOf が先で、なければ前の箱の位置。測った大きさなどは前の箱から引き継ぐ） */
export function buildErNodes(prev: readonly ErNode[], { shown, detail, keyColumns, positionOf, hovered, near, focus }: ErNodeSource): ErNode[] {
  const old = new Map(prev.map((n) => [n.id, n]));
  return shown.map((t) => {
    const keys = keyColumns.get(t.name) ?? new Set<string>();
    const data = {
      table: t,
      columns: erColumnsOf(t, detail, keys),
      fkColumns: new Set(t.foreign_keys.flatMap((f) => f.columns)),
      keyColumns: keys,
      tone: near ? (t.name === hovered ? "focus" : near.has(t.name) ? "near" : "dim") : null,
      center: t.name === focus,
    } as const;
    const before = old.get(t.name);
    const position = positionOf(t.name) ?? before?.position ?? { x: 0, y: 0 };
    return { ...(before ?? {}), id: t.name, type: "erTable" as const, position, data };
  });
}
