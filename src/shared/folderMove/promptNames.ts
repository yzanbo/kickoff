// AI への頼み方の文にある、設計書とレビューのファイルの前の名前（「設計/設計.md」「仕様レビュー N.md」）を、いまの名前にする。
// これから AI が従う指示なので、パスでない名前だけの文字も直す（ノートの文の名前だけの文字は、履歴やコードの引用もあるので直さない）
import { OLD_FILE_NAMES } from "@shared/tasks/prompts";
import { movedInTask } from "@shared/tasks/relocate";

const NAMES = new RegExp(OLD_FILE_NAMES, "gu");
/** 番号の代わりの「N」を、名前の決まりに当てる間だけ替えておく数 */
const STAND_IN = "987654321";

/** もう直した文に当てても変わらない */
export const movedPromptFileNames = (text: string): string =>
  text.replace(NAMES, (name) => {
    const [to] = movedInTask(name.replace(/ N(?= 回目\.md$|\.md$)/, ` ${STAND_IN}`), "", "");
    return to?.replace(STAND_IN, "N") ?? name;
  });
