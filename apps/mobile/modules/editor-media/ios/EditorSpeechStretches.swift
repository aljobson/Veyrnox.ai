import Foundation

/// The words of one recording. Apple's on-device recogniser sends a result for each stretch of speech between
/// pauses, and the one marked final can hold the last stretch alone.
struct EditorSpeechStretches {
  struct Word: Equatable { let text: String, startMs: Int, durationMs: Int }
  /// Two stretches have a pause between them, so they never begin this close together.
  private static let sameStartMs = 250
  private var stretches: [(words: [Word], text: String)] = []
  var words: [Word] { stretches.flatMap(\.words) }
  var text: String { stretches.map(\.text).joined(separator: " ") }

  /// Only a finished stretch has metadata; until then its words have no times. A result takes the place of the
  /// stretches it covers: the last one comes twice when the recording ends in silence, and a result may hold the
  /// whole speech. A stretch is covered when the result begins before the middle of its last word, because
  /// that word can run on through the pause. A short word has its middle almost at its start, so a result that
  /// begins where the stretch began covers it too.
  mutating func add(_ words: [Word], text: String, isFinal: Bool, hasMetadata: Bool) {
    guard isFinal || hasMetadata, let start = words.first?.startMs else { return }
    let earlier = stretches.filter { stretch in
      guard let first = stretch.words.first, let last = stretch.words.last else { return false }
      return max(first.startMs + Self.sameStartMs, last.startMs + last.durationMs / 2) < start
    }
    stretches = earlier + [(words, text)]
  }
}
