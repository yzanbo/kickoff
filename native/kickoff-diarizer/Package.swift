// swift-tools-version: 6.2
// 会議の録音の話者分離（コアが停止のあとに流す。src/features/meetingRecording/CLAUDE.md）。
// FluidAudio は trait で話者分離だけを入れる（TTS などの重い部品を入れない）。バージョンは Package.resolved で固定する
import PackageDescription

let package = Package(
  name: "kickoff-diarizer",
  // Sortformer・pyannote の Core ML のモデルが要る最小（録音のコマンドは 14.2 からなので、それより狭めない）
  platforms: [.macOS(.v14)],
  dependencies: [
    .package(url: "https://github.com/FluidInference/FluidAudio.git", revision: "e2097ea7cca9e1457c927d16e3aea97053f0e3b0", traits: ["Diarizer"]),
  ],
  targets: [
    .executableTarget(
      name: "kickoff-diarizer",
      dependencies: [.product(name: "FluidAudio", package: "FluidAudio")],
      path: "Sources/kickoff-diarizer",
    ),
  ],
  // 1 回流して終わるコマンドで、並行の厳しい確かめは要らない（kickoff-recorder の swiftc と同じ言語のモード）
  swiftLanguageModes: [.v5],
)
