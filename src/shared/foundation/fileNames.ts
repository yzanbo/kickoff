/** 文に並べるファイルの数の上限（残りは数だけ） */
const FILE_LIST_MAX = 10;

/** 文に並べるファイルの名前（多ければ先頭だけと、残りの数） */
export function fileNames(files: readonly string[], max = FILE_LIST_MAX): string {
  const rest = files.length - max;
  return `${files.slice(0, max).join("、")}${rest > 0 ? `（ほか ${rest} 件）` : ""}`;
}
