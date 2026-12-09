import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { SettingCheckField } from "@/foundation/ui/kit/Field";
import { storage } from "@/features/notes/ui/storage";
import { saveSettings, useAppSettings } from "@/foundation/ui/settings/appSettings";
import { useNoteDefaults } from "@/features/notes/ui/commonNotes";
import { NoteFolderField } from "./NoteFolderField";

/** 設定: ノートの保存先（親フォルダ。この下にプロジェクトごとのフォルダを作る）と、共通のノートのフォルダ */
export function NoteSettings() {
  const settings = useAppSettings().data;
  // 既定の場所と共通のノートの様子（設定を保存すると知らせで読み直すので、使えない理由もそろう）
  const defaults = useNoteDefaults();
  if (!settings) return null;
  const commonDefault = defaults?.common_default_dir ?? "";
  return (
    <section className="section">
      <h2>ノート</h2>
      <p className="muted small">
        プロジェクトのノート（ツールパネルの「ノート」）は、プロジェクトの外のこのフォルダに Markdown で保存します。この下に、プロジェクトごとのフォルダを自動で作ります（初めてノートを使ったときのプロジェクト名。あとでプロジェクト名を変えてもフォルダは同じ）。Finder やほかのアプリ（Obsidian など）でも開けます。
      </p>
      <div className="form">
        <NoteFolderField
          label="ノートの保存先"
          help="変えても、いまあるノートは動かしません（必要なら Finder で新しい場所へ移してください）。iCloud Drive の中にすると、ほかの Mac・iPhone と同期できます。この下に、共通のチャットの AI が作業する隠しフォルダ .common-work もできます（ノートの保存先を変えると、一緒に移ります）。"
          value={settings.notes_dir}
          fallback={defaults?.default_dir ?? ""}
          onSave={(next) => saveSettings({ notes_dir: next })}
        />
        <NoteFolderField
          label="共通のノートのフォルダ"
          help={`どのプロジェクトにも属さないノート（全ノートの画面の「共通のノート」）を置くフォルダです。空のときは既定の場所（${commonDefault || "ノートの保存先の下の _common"}）を使います。変えても、いまある共通のノートは動かしません（必要なら Finder で新しい場所へ移してください）。共通のチャットの AI が作業するフォルダ（ノートの保存先の下の .common-work）は動きません。`}
          value={settings.common_notes_dir}
          fallback={commonDefault}
          onSave={(next) => saveSettings({ common_notes_dir: next })}
        />
        {/* 使えない理由（ほかのプロジェクトのフォルダと重なったなど）は、ここで場所を選び直せば直せるので、この節にも出す */}
        <ErrorText message={defaults?.common_unavailable?.message} />
        <SettingCheckField
          setting={storage.settings.confirmTrash}
          label="ノートをゴミ箱に入れる前に確かめる"
          help={`切ると、確かめずに Kickoff のゴミ箱へ入れます（「元に戻す」の知らせを出し、${TRASH_KEEP_DAYS} 日はゴミ箱からも戻せます）。確かめのダイアログの「次からは確かめずにゴミ箱に入れる」でも切れます。`}
        />
      </div>
    </section>
  );
}
