// 1 件の画面の欄の開閉の、保存の形と解析（storage.ts は同じフォルダの純粋なファイルしか読めないので、計算の sectionFoldModel.ts と分ける）
/** 1 件の画面の欄の、覚えた開閉（at = 覚えたときの状態になった時刻。使い方は detail/sections/sectionFoldModel.ts） */
export interface SectionFolds {
  at: string;
  work: Readonly<Record<string, boolean>>;
  rest: Readonly<Record<string, boolean>>;
}

const isRecordOfFlags = (value: unknown): value is Record<string, boolean> =>
  typeof value === "object" && value !== null && !Array.isArray(value) && Object.values(value).every((v) => typeof v === "boolean");

export function parseSectionFolds(value: unknown): SectionFolds | undefined {
  if (!value || typeof value !== "object" || !("at" in value) || !("work" in value) || !("rest" in value)) return undefined;
  const { at, work, rest } = value;
  return typeof at === "string" && isRecordOfFlags(work) && isRecordOfFlags(rest) ? { at, work, rest } : undefined;
}
