import { WindowPinButton } from "@/features/panel/ui";
import { storage } from "./storage";

/** サイドバーの別ウィンドウの「最前面に固定」（popoutKinds の sidebar の BarTools） */
export const SidebarWindowPin = () => <WindowPinButton setting={storage.settings.windowOnTop} />;
