import { baseName } from "@/foundation/ui/lib/format";
import { FileIcon } from "@/foundation/ui/code/FileIcon";

/** ファイルのタブの名前の前のアイコン（エディタと同じ、ファイルの種類のアイコン） */
export function FileTabLead({ tab }: { tab: { path: string } }) {
  return <FileIcon name={baseName(tab.path)} />;
}
