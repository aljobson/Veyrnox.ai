import XCTest
@testable import EditorMedia

/// Apple's recogniser sends one result for each stretch of speech between pauses. Captions need all of them.
final class SpeechTests: XCTestCase {
  private typealias Word = EditorSpeechStretches.Word

  private func words(_ text: String, from start: Int, each length: Int = 300) -> [Word] {
    text.split(separator: " ").enumerated().map { place, word in
      Word(text: String(word), startMs: start + place * length, durationMs: length)
    }
  }
  private func gathered(_ results: [[Word]]) -> EditorSpeechStretches {
    results.reduce(into: EditorSpeechStretches()) { $0.add($1, text: $1.map(\.text).joined(separator: " ")) }
  }

  func testKeepsEveryStretchOfSpeechBetweenPauses() {
    let speech = gathered([words("Welcome to my coffee test", from: 0), words("First warm the mug", from: 13_260),
      words("Then pour slowly", from: 17_610), words("That is the whole trick", from: 23_010)])
    XCTAssertEqual(speech.text, "Welcome to my coffee test First warm the mug Then pour slowly That is the whole trick")
    XCTAssertEqual(speech.words.count, 17)
    XCTAssertEqual(speech.words.map(\.startMs), speech.words.map(\.startMs).sorted())
  }

  func testAStretchSentAgainIsNotRepeated() {
    let first = words("Welcome to my coffee test", from: 0), last = words("First warm the mug", from: 13_260)
    XCTAssertEqual(gathered([first, last, last]).words, first + last)
  }

  func testAResultWithTheWholeSpeechReplacesItsParts() {
    let first = words("Welcome to my coffee test", from: 0), last = words("First warm the mug", from: 13_260)
    XCTAssertEqual(gathered([first, last, first + last]).words, first + last)
  }

  func testAnEmptyLastResultKeepsWhatWasSaid() {
    let first = words("Welcome to my coffee test", from: 0)
    XCTAssertEqual(gathered([first, []]).words, first)
    XCTAssertTrue(gathered([[]]).words.isEmpty)
  }
}
