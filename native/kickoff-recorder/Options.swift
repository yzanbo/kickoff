// 引数・待ち時間・ログ
import Foundation

/// 録る音（マイクのほかに録るもの）
enum Source {
  case none
  case all
  /// 選んだアプリ（バンドル ID。補助のプロセスも含めて追う）
  case app(String)

  init?(_ text: String) {
    switch text {
    case "none": self = .none
    case "all": self = .all
    default:
      guard text.hasPrefix("app:"), text.count > 4 else { return nil }
      self = .app(String(text.dropFirst(4)))
    }
  }

  var json: [String: Any] {
    switch self {
    case .none: return ["kind": "none"]
    case .all: return ["kind": "all"]
    case .app(let id): return ["kind": "app", "bundle_id": id]
    }
  }
}

/// 待ち時間（秒）。既定は製品で使う値で、試しのときだけ --timings 名前=秒,… で縮める（本物の長さを待たずに見張りを確かめるため）
struct Timings {
  /// Kickoff のメインとつながらないまま、保存して止めるまで（Kickoff が閉じたら録音も止める。起こされてからつなぐまでの間だけ待つ）
  var disconnect = 5.0
  /// 相手から何も届かなければ切る（10 秒ごとの生存の知らせを 3 回落とした）
  var clientSilence = 30.0
  /// 生存の知らせの間
  var heartbeat = 10.0
  /// 話し声がないまま聞くまで
  var idleAsk = 600.0
  /// 聞いてから、答えがなければ止めるまで
  var answerWait = 300.0
  /// 会議のアプリがマイクを放したまま続いたら聞く
  var micRelease = 10.0
  /// アプリの音に話し声があるのにマイクを使ったと見えないまま、代わりの判定に切り替えるまで
  var fallbackAfter = 300.0
  /// 代わりの判定: アプリの音とマイクの声の両方が途切れたら聞く
  var fallbackSilence = 180.0
  /// 録るプロセスが音を出しているのにタップが全くの 0 のまま続いたら、許可がない見込みと知らせる
  var silentTap = 10.0
  /// まとめの装置を動かして（作り直して）から初めの音を待つ。ふつうは 0.1 秒ほどで届く。
  /// タップを入れて届かなければまとめの装置が動いていないので、マイクだけに切り替える（待った間は 0 で埋まるので長くしない）
  var firstAudio = 5.0
  /// 区切りの短い側・長さの上限・上限のときにいちばん小さい所を探す最後の秒数
  var segmentMin = 15.0
  var segmentMax = 30.0
  var quietSearch = 5.0

  mutating func apply(_ text: String) -> Bool {
    for pair in text.split(separator: ",") {
      let parts = pair.split(separator: "=", maxSplits: 1).map(String.init)
      guard parts.count == 2, let value = Double(parts[1]), value > 0 else { return false }
      switch parts[0] {
      case "disconnect": disconnect = value
      case "clientSilence": clientSilence = value
      case "heartbeat": heartbeat = value
      case "idleAsk": idleAsk = value
      case "answerWait": answerWait = value
      case "micRelease": micRelease = value
      case "fallbackAfter": fallbackAfter = value
      case "fallbackSilence": fallbackSilence = value
      case "silentTap": silentTap = value
      case "firstAudio": firstAudio = value
      case "segmentMin": segmentMin = value
      case "segmentMax": segmentMax = value
      case "quietSearch": quietSearch = value
      default: return false
      }
    }
    return segmentMin < segmentMax && quietSearch <= segmentMax
  }
}

struct Options {
  /// データのフォルダの中の会議の録音のフォルダ（--dir。ソケットを置く。ほかの利用者が入れない 0700）
  var recordingsFolder: URL
  /// 録音の id（Kickoff が決める。区切りと状態は <recordingsFolder>/<id>/ に置く）
  var id: String
  var source: Source
  /// ディスクの空きを見るほかの場所（ノートの置き場）
  var watch: [String] = []
  /// 開発版から起こされた（起動のログに残す）
  var dev = false
  var timings = Timings()

  var folder: URL { recordingsFolder.appendingPathComponent(id, isDirectory: true) }
  var socketPath: String { recordingsFolder.appendingPathComponent("recorder.sock").path }

  static func parse(_ arguments: ArraySlice<String>) -> Options? {
    var dir: String?
    var id: String?
    var source: Source?
    var options = Options(recordingsFolder: URL(fileURLWithPath: "/"), id: "", source: .none)
    var rest = arguments.makeIterator()
    while let key = rest.next() {
      switch key {
      case "--dev": options.dev = true
      case "--dir": dir = rest.next()
      case "--id": id = rest.next()
      case "--source": source = rest.next().flatMap(Source.init)
      case "--watch": if let path = rest.next() { options.watch.append(path) }
      case "--timings": guard let text = rest.next(), options.timings.apply(text) else { return nil }
      default: return nil
      }
    }
    // id はフォルダの名前になるので、区切りの文字を許さない
    guard let dir, let id, let source, !id.isEmpty, id.allSatisfy({ $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" }) else { return nil }
    options.recordingsFolder = URL(fileURLWithPath: dir, isDirectory: true)
    options.id = id
    options.source = source
    return options
  }
}

// MARK: - ログ（標準出力・標準エラーはつながないので、録音のフォルダのファイルに書く）

private var logHandle: FileHandle?
private let logFormatter = ISO8601DateFormatter()
/// 音の分類の列・録音の作業の列・AppKit のスレッドから書くので、行が混ざらないよう 1 つずつ書く
private let logLock = NSLock()

func openLog(_ url: URL) {
  if !FileManager.default.fileExists(atPath: url.path) { FileManager.default.createFile(atPath: url.path, contents: nil, attributes: [.posixPermissions: 0o600]) }
  logHandle = try? FileHandle(forWritingTo: url)
  _ = try? logHandle?.seekToEnd()
}

func log(_ message: String) {
  let line = "\(logFormatter.string(from: Date())) \(message)\n"
  guard let data = line.data(using: .utf8) else { return }
  logLock.lock()
  defer { logLock.unlock() }
  try? logHandle?.write(contentsOf: data)
  try? FileHandle.standardError.write(contentsOf: data)
}
