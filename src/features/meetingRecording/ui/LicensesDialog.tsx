// 話者分離のライセンスの一覧のダイアログ（録る音のメニュー・「人数を入れて分け直す」の案内から開く。設定の欄は一覧をそのまま描く）
import { MEETING_RECORDING_LICENSES } from "@shared/meetingRecording/licenses";
import { Dialog } from "@/foundation/ui/kit/Dialog";
import { DialogActions } from "@/foundation/ui/kit/DialogActions";
import { openDialog } from "@/foundation/ui/kit/openDialog";
import { LICENSE_LIST_HELP, LicenseList } from "./LicenseList";

export function openLicenses(): void {
  openDialog((close) => (
    <Dialog title="話者分離のライセンス" size={520} onClose={close} actions={<DialogActions cancelLabel="閉じる" onCancel={close} />}>
      <p className="field-help">{LICENSE_LIST_HELP}</p>
      <LicenseList licenses={MEETING_RECORDING_LICENSES} />
    </Dialog>
  ));
}
