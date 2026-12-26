import "./QuestionOtherField.css";
import { useEffect, useEffectEvent } from "react";
import { keyHints, useCommandKeys } from "@/foundation/ui/commands";
import type { OtherFiles } from "./questionAnswers";
import { composerKeys, useDraftFiles, useMessageField, type ComposerDraft } from "@/features/composer/ui";
import { conversationKeys } from "@/features/conversation/ui/keys";
import { ReplyField } from "./ReplyField";

/** 「その他」の欄のキー（決める。やめるキーはなく、パネルを閉じるキーに任せる） */
const OTHER_FIELD_KEYS = { submit: conversationKeys.answerOther };

/**
 * AI からの質問の「その他」の欄: チャット欄と同じく、書いた分だけ伸びる複数行の欄（決めるキー conversation.answerOther で回答・⇧Enter で改行）と、
 * 画像などの添付（📎・貼り付け・ドラッグ＆ドロップ）。添付はコアが回答の文にパスを書き添えて渡し、AI はファイルを読むツールで読む。
 * 音声入力もチャット欄と同じマイク（useDictation。1 回押して話し、もう一度押すとキャレットの位置に入れる。録音中の決めるキーは入れてそのまま回答・
 * 録音の開始・停止とやめるは音声のキー）。入れたら「その他」を選ぶ。
 * 添付は承認の書きかけの店（filesDraft）に残し、欄が外れても戻す（アップロードの途中で外れても、終わった分は店に入る）
 */
export function QuestionOtherField({
  value,
  filesDraft,
  onChange,
  onFocus,
  onFiles,
  onSubmit,
}: {
  value: string;
  filesDraft: ComposerDraft;
  onChange: (text: string) => void;
  /** 欄に入ったら「その他」を選ぶ */
  onFocus: () => void;
  onFiles: (files: OtherFiles) => void;
  /** 決めるキーで回答する（回答できないときは何もしない） */
  onSubmit: () => void;
}) {
  const files = useDraftFiles(filesDraft);
  // 添付が変わったら知らせる（ID の並びとアップロードの途中かで比べ、描き直しのたびには知らせない）
  const key = `${files.attachments.map((a) => a.id).join(",")}|${files.uploading}`;
  const reportFiles = useEffectEvent(() => onFiles({ attachments: files.attachments, uploading: files.uploading }));
  // 残す: 渡した先が、書きかけの答えとして保存する。アップロードは操作の関数のあとで終わるので、そろった一覧は描いたあとにしか分からない
  useEffect(() => reportFiles(), [key]);

  // 決めるキーで回答する（変換中のキーは確定に使い、送らない）・⇧Enter で改行。
  // 音声入力: 起こした文をキャレットの位置に入れ、「その他」を選ぶ（録音中の決めるキーは入れてそのまま回答）
  // 離れる前に書いていたら、戻ったときにピントとキャレットを戻す（鍵は承認と問いの位置ごとの残す先）
  const field = useMessageField({ value, onChange, onSubmit: () => onSubmit(), keys: OTHER_FIELD_KEYS, onVoiceInsert: onFocus, memoryKey: filesDraft.id });
  const answerKey = useCommandKeys(conversationKeys.answerOther);
  const newlineKey = useCommandKeys(composerKeys.newline);
  return (
    <div className="question-other-field">
      <ReplyField
        field={field}
        files={files}
        // 貼り付け・📎 でも「その他」を選ぶ（選ばないと添付が回答に入らない）
        onAttach={onFocus}
        rows={1}
        placeholder="その他の回答"
        aria-label="その他の回答"
        keyHints={keyHints([[answerKey, "回答"], [newlineKey, "改行"]])}
        onFocus={onFocus}
      />
    </div>
  );
}
