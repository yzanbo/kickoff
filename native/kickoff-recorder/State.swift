// 録音の状態（<id のフォルダ>/recorder.json）。つなぎ直した相手に返す形と同じ。どのノート宛てかなどはコアが DB に持ち、ここは録音のコマンドが知ることだけ。
// 形を変えたら stateFormat を上げ、src/shared/meetingRecording/recorderProtocol.ts の RecorderState も同じコミットで直す（新しい Kickoff は 1 つ前の形まで読む）
import Foundation

/// やり取りの形のバージョン。変えたら recorderProtocol.ts の RECORDER_PROTOCOL_VERSION も上げる
let protocolVersion = 1
/// 状態のファイルの形のバージョン
let stateFormat = 1
/// id のフォルダの中の、状態・まとめた音声・ログの名前（状態と音声は recorderProtocol.ts の RECORDER_STATE_FILE・RECORDER_AUDIO_FILE と同じ）
let stateFileName = "recorder.json"
let audioFileName = "audio.m4a"
let logFileName = "recorder.log"

enum RecorderError: Error, CustomStringConvertible {
  case socket(String)
  case folder(String)
  var description: String {
    switch self {
    case .socket(let s): return "socket: \(s)"
    case .folder(let s): return "folder: \(s)"
    }
  }
}

/// 区切り 1 つ（時刻は録音の頭からのミリ秒、話し声の範囲は区切りのファイルの頭からのミリ秒）
struct SegmentRecord {
  let index: Int
  let file: String
  let startMs: Int
  let endMs: Int
  let micSpeech: [[Int]]
  /// アプリの音の話し声の範囲（アプリを「なし」で始めたときは nil）
  let appSpeech: [[Int]]?

  var json: [String: Any] {
    ["index": index, "file": file, "start_ms": startMs, "end_ms": endMs, "speech": ["mic": micSpeech, "app": appSpeech as Any? ?? NSNull()]]
  }
}

/// 知らせ（答えを待たないもの。問いは Question）
struct NoticeRecord {
  let id: String
  let kind: String
  let atMs: Int
  let detail: String?
  var json: [String: Any] { ["id": id, "kind": kind, "at_ms": atMs, "detail": detail as Any? ?? NSNull()] }
}

struct RecordingState {
  let id: String
  let folder: URL
  let source: Source
  let channels: Int
  let startedAt = Date()
  /// recording・finishing（止めて、最後の区切りとまとめを書いている）・stopped
  var state = "recording"
  var elapsedMs = 0
  var segments: [SegmentRecord] = []
  var gaps: [[String: Any]] = []
  var notices: [NoticeRecord] = []
  var question: Question?
  /// 選んだアプリが動いているか（アプリを選んでいないときは nil。動くのを待つ間は false）
  var appRunning: Bool?
  var micName: String?
  /// user・unanswered・disk・disconnected・sleep・terminated・error（止まっていなければ nil）
  var stopReason: String?
  /// まとめた音声（id のフォルダの中の名前。まとめていなければ nil）
  var audio: String?
  var error: String?

  func json(clients: [String]) -> [String: Any] {
    [
      "format": stateFormat,
      "protocol": protocolVersion,
      "id": id,
      "pid": Int(getpid()),
      "dir": folder.path,
      "state": state,
      "started_at": ISO8601DateFormatter().string(from: startedAt),
      "source": source.json,
      "channels": channels,
      "sample_rate": Int(recordingRate),
      "elapsed_ms": elapsedMs,
      "segments": segments.map(\.json),
      "gaps": gaps,
      "notices": notices.map(\.json),
      "question": question.map(questionJson) ?? NSNull(),
      "app_running": appRunning as Any? ?? NSNull(),
      "mic": micName as Any? ?? NSNull(),
      "stop_reason": stopReason as Any? ?? NSNull(),
      "audio": audio as Any? ?? NSNull(),
      "error": error as Any? ?? NSNull(),
      "clients": clients,
    ]
  }

  func save(clients: [String]) { writeStateFile(json(clients: clients), in: folder) }
}

/// 状態のファイルを書く。別の名前に書いてから置き換える（書いている途中で落ちても、前の状態が読める）
func writeStateFile(_ value: [String: Any], in folder: URL) {
  guard let data = try? JSONSerialization.data(withJSONObject: value, options: [.sortedKeys, .prettyPrinted]) else { return }
  let temporary = folder.appendingPathComponent("tmp-" + stateFileName)
  do {
    try data.write(to: temporary)
    try replaceFile(temporary, folder.appendingPathComponent(stateFileName))
  } catch {
    log("状態を書けない: \(error)")
  }
}

func questionJson(_ q: Question) -> [String: Any] {
  ["id": q.id, "kind": q.kind, "asked_ms": Int(q.askedAt * 1000), "stop_ms": Int(q.stopAt * 1000)]
}

/// from を to に置き換える（rename は同じボリュームの中で 1 回で入れ替わる）
func replaceFile(_ from: URL, _ to: URL) throws {
  guard rename(from.path, to.path) == 0 else { throw RecorderError.folder("rename(\(errno)) \(to.lastPathComponent)") }
}

/// フォルダを自分だけが入れる形（0700）で用意する
func prepareFolder(_ url: URL) throws {
  try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
  guard chmod(url.path, 0o700) == 0 else { throw RecorderError.folder("chmod(\(errno)) \(url.path)") }
}
