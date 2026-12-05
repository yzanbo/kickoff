// settings がアプリの根に置く物: 設定のダイアログ（開いていれば、頼まれるたびに頼まれた節で開き直す）
import { createElement } from "react";
import type { AppHost } from "@/foundation/ui/shell/points";
import { SettingsDialog } from "./SettingsDialog";
import type { SettingsRequest } from "./openSettings";

export const settingsHost: AppHost = {
  id: "settings",
  windows: "main",
  order: 90,
  dialog: {
    id: "settings",
    Dialog: ({ detail, onClose }) => {
      const { section, request } = detail as SettingsRequest;
      return createElement(SettingsDialog, { key: request, initial: section, onClose });
    },
  },
};
