// macOS: ファイルを開いているプロセスがあるか（lsof）
import { runCommand } from "@/foundation/core/system/exec";
import { LSOF } from "./listening";

/** そのファイルを開いているプロセスがあるか（自分のユーザーのものだけ。なければ終了コード 1）。調べられなければ投げる */
export const isFileOpen = async (file: string): Promise<boolean> => (await runCommand(LSOF, ["-t", "--", file], { okCodes: [1], timeout: 5_000 })).trim() !== "";
