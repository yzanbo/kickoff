// terminal のキーの宣言（キーの登録の一覧に contributes.ts が入れる）。ターミナルの中のキーはシェルと xterm が決めるので、Kickoff の一覧には出さない。
// ターミナルの開閉（⌃` / ⌘J）は、どこでも効くキー（contributes.ts の terminal.toggleBottom）
import { fixedKey } from "@/foundation/ui/commands";

/** ターミナルの中（キーの効く場所。terminalSession.ts が xterm の要素をこの場所として登録する） */
export const TERMINAL_PLACE = "ターミナル";

export const terminalKeys = {
  /** ターミナルの中の URL を押すとき（xterm の WebLinksAddon。ふつうに押しても開かない）。クリックと一緒の操作で、見るだけ */
  openUrlByClick: fixedKey({ id: "terminal.openUrlByClick", title: "URL を開く", keys: "mod+click", where: TERMINAL_PLACE }),
};
