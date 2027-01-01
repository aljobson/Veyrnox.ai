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
    var speech = EditorSpeechStretches()
    for (place, words) in results.enumerated() {
      speech.add(words, text: words.map(\.text).joined(separator: " "), isFinal: place == results.count - 1, hasMetadata: true)
    }
    return speech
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

  func testAStretchSentAgainALittleLaterIsNotRepeated() {
    let first = words("Welcome to my coffee test", from: 0), last = words("First warm the mug", from: 13_260)
    let again = words("First warm the mug", from: 13_290)
    XCTAssertEqual(gathered([first, last, again]).words, first + again)
  }

  func testAShortWordSentAgainALittleLaterIsNotRepeated() {
    let first = words("Welcome to my coffee test", from: 0)
    let word = [Word(text: "a", startMs: 3_000, durationMs: 40)], again = [Word(text: "A.", startMs: 3_030, durationMs: 40)]
    XCTAssertEqual(gathered([first, word, again]).words, first + again)
  }

  func testTheSameWordSaidAgainAfterAPauseIsKept() {
    let once = [Word(text: "No.", startMs: 0, durationMs: 1_000)], twice = [Word(text: "No.", startMs: 950, durationMs: 300)]
    XCTAssertEqual(gathered([once, twice]).words, once + twice)
  }

  func testAStretchThatBeginsWhileTheLastWordRunsOnKeepsBoth() {
    let first = words("Welcome to", from: 0) + [Word(text: "home.", startMs: 9_840, durationMs: 2_160)]
    let next = words("First warm the mug", from: 11_900)
    XCTAssertEqual(gathered([first, next]).words, first + next)
  }

  func testAResultStillBeingWorkedOutIsIgnored() {
    var speech = EditorSpeechStretches()
    speech.add(words("Welcome to", from: 0, each: 0), text: "Welcome to", isFinal: false, hasMetadata: false)
    XCTAssertTrue(speech.words.isEmpty)
  }

  func testTheFinalResultCountsWithoutMetadata() {
    var speech = EditorSpeechStretches(); let all = words("Welcome to my coffee test", from: 0)
    speech.add(all, text: "Welcome to my coffee test", isFinal: true, hasMetadata: false)
    XCTAssertEqual(speech.words, all)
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
