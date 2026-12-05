// いま動いている OS の API を 1 か所で選ぶ（いまは macOS だけ。ほかの OS を足すときは、ここで選び分ける。
// DB ワーカーのシェルの API だけは、別のプロセスなので src/features/database/worker/main.ts で選ぶ）
import { macosPlatform } from "@/foundation/core/platform/macos/index";
import { macosDesktopPlatform } from "@/foundation/desktop/platform/macos/index";

/** コアと共通の OS の API（メインではプロセスの表・子の Electron に使う。コアのプロセスは自分で作る） */
export const hostPlatform = macosPlatform();

/** メインプロセスだけで使う OS の API */
export const desktopPlatform = macosDesktopPlatform();
