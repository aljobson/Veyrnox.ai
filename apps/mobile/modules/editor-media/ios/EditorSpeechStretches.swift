import Foundation

/// The words of one recording. Apple's on-device recogniser sends a result for each stretch of speech between
/// pauses, and each holds that stretch alone: the one marked final is only the last of them.
struct EditorSpeechStretches {
  struct Word: Equatable { let text: String, startMs: Int, durationMs: Int }
  private var stretches: [(words: [Word], text: String)] = []
  var words: [Word] { stretches.flatMap(\.words) }
  var text: String { stretches.map(\.text).joined(separator: " ") }

  /// A result takes the place of everything from its first word on. The last stretch comes twice when the
  /// recording ends in silence, and a result may hold the whole speech.
  mutating func add(_ words: [Word], text: String) {
    guard let start = words.first?.startMs else { return }
    stretches = stretches.filter { $0.words[0].startMs < start } + [(words, text)]
  }
}
