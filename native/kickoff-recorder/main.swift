// 会議の録音のコマンド（macOS 14.2 以上。Core Audio のプロセスのタップを使うため）。
// Kickoff のメインのプロセスが切り離して起こし、メインとコアが UNIX ソケットでつなぐ。
// 地図と決まりは src/features/meetingRecording/CLAUDE.md、やり取りの形は src/shared/meetingRecording/recorderProtocol.ts。
//
//   kickoff-recorder record --dir <会議の録音のフォルダ> --id <録音の id> --source none|all|app:<バンドル ID>
//                           [--watch <パス>]… [--dev] [--timings 名前=秒,…]
//       録る。合言葉は受け継いだ fd 3 から 1 回だけ読んで閉じる（引数・環境変数は ps で読めるため）。
//       ソケットは <会議の録音のフォルダ>/recorder.sock、区切り・状態・ログは <会議の録音のフォルダ>/<id>/
//   kickoff-recorder merge <id のフォルダ>
//       区切りを 1 つの audio.m4a にまとめる（Mac の終了などで、まとめずに止めた録音を次に開いたときに）。結果を JSON で書く
//   kickoff-recorder extract <まとめた .m4a> --from <ms> --to <ms> --out <.caf>
//       まとめた音声の一部を区切りと同じ形の CAF に書き出す（起こせなかった区切りを起こし直すとき）。結果を JSON で書く
//   kickoff-recorder version
//       話せるやり取りの形と状態のファイルの形を JSON で書く（Kickoff が起こす前に、話せる相手かを確かめる）
//   kickoff-recorder apps
//       録る音に選べるアプリ（いま動いている、Dock に出るアプリ）を JSON で書く（音を選ぶ画面の一覧）
import AppKit
import AVFoundation
import Foundation

let usage = "使い方: kickoff-recorder record --dir <フォルダ> --id <id> --source none|all|app:<バンドル ID> [--watch <パス>]… [--dev] [--timings 名前=秒,…] | merge <id のフォルダ> | extract <音声> --from <ms> --to <ms> --out <CAF> | version | apps"

func printJson(_ value: [String: Any]) {
  if let line = jsonLine(value) { FileHandle.standardOutput.write(line) }
}

func fail(_ code: String, _ folder: URL?) -> Never {
  log("始められない: \(code)")
  // 起こした側は標準出力を見ないので、状態のファイルに理由を残す
  if let folder {
    let value: [String: Any] = ["format": stateFormat, "protocol": protocolVersion, "pid": Int(getpid()), "state": "failed", "error": code]
    if let data = try? JSONSerialization.data(withJSONObject: value, options: [.sortedKeys]) {
      try? data.write(to: folder.appendingPathComponent("recorder.json"), options: .atomic)
    }
  }
  FileHandle.standardError.write((code + "\n").data(using: .utf8)!)
  exit(1)
}

/// 合言葉を fd 3 から読み切って閉じる（起こした側は書いたらすぐ閉じる）
func readSecret() -> String? {
  var data = Data()
  var chunk = [UInt8](repeating: 0, count: 256)
  while data.count <= 4096 {
    let count = read(3, &chunk, chunk.count)
    if count < 0 && errno == EINTR { continue }
    if count <= 0 { break }
    data.append(contentsOf: chunk[0..<count])
  }
  close(3)
  guard data.count <= 4096, let text = String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines), text.count >= 16 else { return nil }
  return text
}

/// マイクの許可（まだ決めていなければ、ここで聞く。録り始める前に取り終える: 待つ間に左右の時計がずれるため）
func microphoneAllowed() -> Bool {
  switch AVCaptureDevice.authorizationStatus(for: .audio) {
  case .authorized: return true
  case .notDetermined:
    let done = DispatchSemaphore(value: 0)
    var granted = false
    AVCaptureDevice.requestAccess(for: .audio) { granted = $0; done.signal() }
    done.wait()
    return granted
  default: return false
  }
}

/// Mac の終了・ログアウト（AppKit の終わり方）でも保存して止める
final class AppDelegate: NSObject, NSApplicationDelegate {
  let recorder: Recorder
  init(recorder: Recorder) { self.recorder = recorder }

  func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
    recorder.queue.async { [recorder] in recorder.stop("terminated", merge: false) }
    // 止める処理が終わると自分で exit する
    return .terminateLater
  }
}

let arguments = CommandLine.arguments
switch arguments.count > 1 ? arguments[1] : "" {
case "version":
  printJson(["protocol": protocolVersion, "state_format": stateFormat])
  exit(0)
case "apps":
  // Dock に出るアプリだけ（ブラウザなどが音を出す裏の補助のプロセスは、選んだアプリのタップが一緒に録るので並べない）
  let apps = NSWorkspace.shared.runningApplications
    .filter { $0.activationPolicy == .regular }
    .compactMap { app -> [String: Any]? in
      guard let id = app.bundleIdentifier, let name = app.localizedName else { return nil }
      return ["bundle_id": id, "name": name]
    }
  printJson(["apps": apps])
  exit(0)
case "merge":
  guard arguments.count == 3 else { fail(usage, nil) }
  let folder = URL(fileURLWithPath: arguments[2], isDirectory: true)
  openLog(folder.appendingPathComponent("recorder.log"))
  let files = ((try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? [])
    .filter { $0.hasPrefix("seg-") && $0.hasSuffix(".caf") }.sorted().map { folder.appendingPathComponent($0) }
  let channels = files.first.flatMap { try? AVAudioFile(forReading: $0) }.map { Int($0.fileFormat.channelCount) } ?? 2
  do {
    let frames = try mergeSegments(files, to: folder.appendingPathComponent("audio.m4a"), channels: channels)
    printJson(["audio": "audio.m4a", "duration_ms": Int(Double(frames) / recordingRate * 1000), "segments": files.count])
    exit(0)
  } catch {
    fail("merge_failed: \(error)", nil)
  }
case "extract":
  // 引数は extract <音声> --from <ms> --to <ms> --out <CAF> の並びだけ
  guard arguments.count == 9, arguments[3] == "--from", arguments[5] == "--to", arguments[7] == "--out",
    let from = Int(arguments[4]), let to = Int(arguments[6])
  else { fail(usage, nil) }
  do {
    let frames = try extractRange(URL(fileURLWithPath: arguments[2]), fromMs: from, toMs: to, to: URL(fileURLWithPath: arguments[8]))
    printJson(["frames": frames])
    exit(0)
  } catch {
    fail("extract_failed: \(error)", nil)
  }
case "record":
  break
default:
  fail(usage, nil)
}

// 読み手がいなくなったソケットに書いても落ちない（書けなければその相手を切る）
signal(SIGPIPE, SIG_IGN)
// 区切り・状態・ログ・ソケットは自分だけが読み書きできる形で作る（会議の音声なので、フォルダの 0700 に加えて）
umask(0o077)
guard let options = Options.parse(arguments.dropFirst(2)) else { fail(usage, nil) }
do {
  try prepareFolder(options.base)
  try prepareFolder(options.folder)
} catch {
  fail("folder: \(error)", nil)
}
openLog(options.folder.appendingPathComponent("recorder.log"))
log("起動: pid \(getpid()) id \(options.id)")
guard let secret = readSecret() else { fail("no_secret", options.folder) }
// 同じデータのフォルダでは同時に 1 つだけ録る
if SocketServer.isLive(options.socketPath) { fail("already_running", options.folder) }
guard microphoneAllowed() else { fail("microphone_denied", options.folder) }

let recorder: Recorder
do {
  recorder = try Recorder(options: options, secret: secret)
  try recorder.queue.sync { try recorder.start() }
} catch {
  fail("start_failed: \(error)", options.folder)
}

// SIGTERM・SIGINT は保存して止める（ログアウト・アクティビティモニタ・開発中の Ctrl+C）。SIGHUP は切り離したので受けない
var signalSources: [DispatchSourceSignal] = []
signal(SIGHUP, SIG_IGN)
for number in [SIGTERM, SIGINT] {
  signal(number, SIG_IGN)
  let source = DispatchSource.makeSignalSource(signal: number, queue: recorder.queue)
  source.setEventHandler { recorder.stop("terminated", merge: false) }
  source.resume()
  signalSources.append(source)
}

let app = NSApplication.shared
// Dock・⌘Tab に出さない
app.setActivationPolicy(.accessory)
let delegate = AppDelegate(recorder: recorder)
app.delegate = delegate
let workspace = NSWorkspace.shared.notificationCenter
// ふたを閉じた・眠らせたときは、眠る前にそこまでを保存して止める（起きたら Kickoff が「続きを録る」を出す）
workspace.addObserver(forName: NSWorkspace.willSleepNotification, object: nil, queue: nil) { _ in
  recorder.queue.sync { recorder.stop("sleep", merge: false) }
}
workspace.addObserver(forName: NSWorkspace.willPowerOffNotification, object: nil, queue: nil) { _ in
  recorder.queue.sync { recorder.stop("terminated", merge: false) }
}
recorder.queue.async { recorder.updateStatus(force: true) }
app.run()
