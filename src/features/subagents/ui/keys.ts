// subagents のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf・useCommandKeys で読む）。
// 流れのカードの見出しを開くキーは、一覧の物と同じ itemKeys を読む（名前を変えられない物なので、名前を変えるキーでも開く）
import { localKey } from "@/foundation/ui/commands";

export const subagentsKeys = {
  /** 流れの中のカードの「伝える」で開いた入力欄で（書きかけの文は残る。入力欄の中で先に使ったキーは見ない。パネルを閉じるキーには渡さない） */
  closeTell: localKey({ id: "subagents.closeTell", title: "伝える・聞く欄を閉じる", keys: "Escape", where: "伝える・聞く欄", required: true }),
};
