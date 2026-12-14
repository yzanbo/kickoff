// 会議の録音の話者分離。コアが停止のあとに、側（左 = マイク・右 = アプリの音）ごとに流す（src/features/meetingRecording/core/helpers.ts）。
//   kickoff-diarizer diarize --audio <.m4a> --channel 0|1 --models <フォルダ> [--speakers N] [--mute 始め-終わり]…
//       人数を渡さなければ Sortformer（人数も決める）、渡せば pyannote（その人数に分ける）。--mute の ms は無音にしてから分ける。
//       最後の行に {"turns":[{"start_ms","end_ms","speaker"}]} を書く（speaker は 0 からの番号）
//   kickoff-diarizer bench --audio <.m4a> --minutes 分 --models <フォルダ> [--channel 0|1] [--speakers N]
//       音を繰り返して指定の長さにし、分けるのにかかった秒と最大のメモリを JSON で書く（Neural Engine での速さを測る）
//   どちらも --compute cpu で CPU だけを使う（Neural Engine を使えない砂場の中での確かめと、速さの比べ用。既定は Core ML に任せる）
// モデルは --models のフォルダに、初めて使うときに Hugging Face から落とす（コアがデータのフォルダの models/diarizer を渡す）
import CoreML
import FluidAudio
import Foundation

setvbuf(stdout, nil, _IOLBF, 0)

let usage = "使い方: kickoff-diarizer diarize --audio <ファイル> --channel 0|1 --models <フォルダ> [--speakers N] [--mute 始め-終わり]… [--compute cpu] | bench --audio <ファイル> --minutes 分 --models <フォルダ> [--channel 0|1] [--speakers N] [--compute cpu]"

struct Options {
  var audio: URL?
  var channel = 0
  var models: URL?
  var speakers: Int?
  var mute: [(Int, Int)] = []
  var minutes: Double?
  /// nil は Core ML に任せる（Neural Engine を使う）
  var computeUnits: MLComputeUnits?
}

func fail(_ message: String) -> Never {
  FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
  exit(1)
}

func parseOptions(_ args: ArraySlice<String>) -> Options {
  var options = Options()
  var rest = args
  while let flag = rest.popFirst() {
    guard let value = rest.popFirst() else { fail(usage) }
    switch flag {
    case "--audio": options.audio = URL(fileURLWithPath: value)
    case "--channel": options.channel = Int(value) ?? -1
    case "--models": options.models = URL(fileURLWithPath: value, isDirectory: true)
    case "--speakers": options.speakers = Int(value)
    case "--minutes": options.minutes = Double(value)
    case "--compute":
      guard value == "cpu" else { fail(usage) }
      options.computeUnits = .cpuOnly
    case "--mute":
      let parts = value.split(separator: "-").compactMap { Int($0) }
      guard parts.count == 2 else { fail(usage) }
      options.mute.append((parts[0], parts[1]))
    default: fail(usage)
    }
  }
  guard options.audio != nil, options.models != nil, options.channel >= 0 else { fail(usage) }
  if let speakers = options.speakers, speakers < 1 { fail(usage) }
  return options
}

struct Turn {
  let start: Float
  let end: Float
  let speaker: Int
}

/// 話者の番号を、初めに話した順に 0 から振り直す（モデルの番号は飛ぶことがあるため）
func renumber(_ rows: [(start: Float, end: Float, key: String)]) -> [Turn] {
  var order: [String: Int] = [:]
  return rows.sorted { $0.start < $1.start }.map { row in
    let speaker = order[row.key] ?? order.count
    order[row.key] = speaker
    return Turn(start: row.start, end: row.end, speaker: speaker)
  }
}

/// samples は 16kHz の 1 チャンネル。返り値の load はモデルの準備（初めては落とす分も）にかかった秒
func diarize(_ samples: [Float], models: URL, speakers: Int?, computeUnits: MLComputeUnits?) async throws -> (turns: [Turn], load: Double) {
  let started = Date()
  if let speakers {
    var config = OfflineDiarizerConfig()
    config.clustering.numSpeakers = speakers
    let manager = OfflineDiarizerManager(config: config)
    let configuration = computeUnits.map { units -> MLModelConfiguration in
      let configuration = MLModelConfiguration()
      configuration.computeUnits = units
      return configuration
    }
    try await manager.prepareModels(directory: models, configuration: configuration)
    let load = Date().timeIntervalSince(started)
    let result = try await manager.process(audio: samples)
    return (renumber(result.segments.map { ($0.startTimeSeconds, $0.endTimeSeconds, $0.speakerId) }), load)
  }
  let config = SortformerConfig.balancedV2_1
  let loaded = try await SortformerModels.loadFromHuggingFace(config: config, cacheDirectory: models, computeUnits: computeUnits)
  let load = Date().timeIntervalSince(started)
  let diarizer = SortformerDiarizer(config: config)
  diarizer.initialize(models: loaded)
  let timeline = try diarizer.processComplete(samples)
  var rows: [(start: Float, end: Float, key: String)] = []
  for (index, speaker) in timeline.speakers {
    for segment in speaker.finalizedSegments { rows.append((segment.startTime, segment.endTime, String(index))) }
  }
  return (renumber(rows), load)
}

func turnsJson(_ turns: [Turn]) -> [[String: Int]] {
  turns.map { ["start_ms": Int(($0.start * 1000).rounded()), "end_ms": Int(($0.end * 1000).rounded()), "speaker": $0.speaker] }
}

func printJson(_ value: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: value, options: [.sortedKeys]) else { fail("答えを JSON にできません") }
  FileHandle.standardOutput.write(data)
  FileHandle.standardOutput.write("\n".data(using: .utf8)!)
}

/// いままでの最大の常駐メモリ（MB。macOS の ru_maxrss はバイト）
func maxResidentMegabytes() -> Double {
  var usage = rusage()
  getrusage(RUSAGE_SELF, &usage)
  return Double(usage.ru_maxrss) / 1_048_576
}

func run() async {
  let args = CommandLine.arguments
  guard args.count > 1 else { fail(usage) }
  let command = args[1]
  let options = parseOptions(args.dropFirst(2))
  do {
    var samples = try readChannel(options.audio!, channel: options.channel)
    switch command {
    case "diarize":
      mute(&samples, options.mute)
      let result = try await diarize(samples, models: options.models!, speakers: options.speakers, computeUnits: options.computeUnits)
      printJson(["turns": turnsJson(result.turns)])
    case "bench":
      guard let minutes = options.minutes, minutes > 0, !samples.isEmpty else { fail(usage) }
      let wanted = Int(minutes * 60 * modelRate)
      let base = samples
      samples.reserveCapacity(wanted)
      while samples.count < wanted { samples.append(contentsOf: base.prefix(wanted - samples.count)) }
      let started = Date()
      let result = try await diarize(samples, models: options.models!, speakers: options.speakers, computeUnits: options.computeUnits)
      printJson([
        "audio_minutes": Double(samples.count) / modelRate / 60,
        "load_seconds": result.load,
        "diarize_seconds": Date().timeIntervalSince(started) - result.load,
        "max_rss_mb": maxResidentMegabytes(),
        "speakers": Set(result.turns.map(\.speaker)).count,
        "turns": result.turns.count,
      ])
    default:
      fail(usage)
    }
  } catch {
    fail("\(error)")
  }
  exit(0)
}

await run()
