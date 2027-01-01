import Foundation

/// The words of one recording. Apple's on-device recogniser sends a result for each stretch of speech between
/// pauses, and the one marked final can hold the last stretch alone.
struct EditorSpeechStretches {
  struct Word: Equatable { let text: String, startMs: Int, durationMs: Int }
  private var stretches: [(words: [Word], text: String)] = []
  var words: [Word] { stretches.flatMap(\.words) }
  var text: String { stretches.map(\.text).joined(separator: " ") }

  /// Only a finished stretch has metadata; until then its words have no times. A result takes the place of the
  /// stretches it covers: the last one comes twice when the recording ends in silence, and a result may hold the
  /// whole speech. A stretch is covered when the result begins before the middle of its last word, because
  /// that word can run on through the pause.
  mutating func add(_ words: [Word], text: String, isFinal: Bool, hasMetadata: Bool) {
    guard isFinal || hasMetadata, let start = words.first?.startMs else { return }
    let earlier = stretches.filter { stretch in
      stretch.words.last.map { $0.startMs + $0.durationMs / 2 < start } ?? false
    }
    stretches = earlier + [(words, text)]
  }
}
