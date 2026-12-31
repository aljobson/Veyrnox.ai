import XCTest
@testable import EditorMedia

/// A title being typed: the letters on screen stay where the finished title has them.
final class UncoverTests: EditorMediaTestCase {
  private let size = 240
  private func title(_ text: String, shown: Int?, style: [String: Any] = [:]) throws -> Picture {
    var presentation: [String: Any] = ["text": text, "ranges": []]
    if let shown { presentation["shown"] = shown }
    let item: [String: Any] = ["id": "title", "x": 0.5, "y": 0.5, "size": 20, "style": ["color": "#ffffff"].merging(style) { $1 }]
    return try render([], texts: [["item": item, "presentation": presentation, "transform": transform()]], sources: [:], width: size, height: size)
  }
  private func lit(_ picture: Picture, _ column: Int, _ row: Int) -> Int {
    let pixel = picture.pixel((Double(column) + 0.5) / Double(size), (Double(row) + 0.5) / Double(size))
    return max(pixel.red, pixel.green, pixel.blue)
  }
  /// The lit part of a picture, as columns and rows.
  private func bounds(_ picture: Picture) -> (left: Int, right: Int, top: Int, bottom: Int, count: Int) {
    var found = (left: size, right: -1, top: size, bottom: -1, count: 0)
    for row in 0..<size { for column in 0..<size where lit(picture, column, row) > 60 {
      found = (min(found.left, column), max(found.right, column), min(found.top, row), max(found.bottom, row), found.count + 1)
    } }
    return found
  }

  func testTypedLettersDoNotMove() throws {
    let whole = try title("HHHH\nHHHH", shown: nil), half = try title("HHHH\nHHHH", shown: 2)
    let all = bounds(whole), some = bounds(half)
    XCTAssertEqual(some.left, all.left); XCTAssertEqual(some.top, all.top)
    XCTAssertLessThan(some.right, size / 2 + 2); XCTAssertLessThan(some.bottom, size / 2)
    XCTAssertGreaterThan(some.count, 0)
    for row in 0..<size { for column in 0..<size where lit(half, column, row) > 60 {
      XCTAssertEqual(lit(half, column, row), lit(whole, column, row), accuracy: 40, "\(column),\(row)")
    } }
  }

  func testCoveredPartLeavesNoTrace() throws {
    let styles: [[String: Any]] = [[:], ["underline": true], ["strokeWidth": 8, "stroke": "#ff0000"],
      ["shadowOpacity": 1, "shadowColor": "#00ff00", "shadowBlur": 0, "shadowX": 6, "shadowY": 6]]
    for style in styles {
      XCTAssertLessThan(bounds(try title("HHHH", shown: 2, style: style)).right, size / 2 + 10, "\(style)")
      XCTAssertEqual(bounds(try title("HHHH", shown: 0, style: style)).count, 0, "\(style)")
    }
    let emoji = bounds(try title("😀😀", shown: 2)), both = bounds(try title("😀😀", shown: nil))
    XCTAssertGreaterThan(emoji.count, 0); XCTAssertLessThan(emoji.right, size / 2 + 2); XCTAssertGreaterThan(both.right, size / 2 + 10)
  }

  func testBackgroundBoxKeepsItsSize() throws {
    let box: [String: Any] = ["background": "#0000ff", "backgroundOpacity": 1]
    let all = bounds(try title("HHHH\nHH", shown: nil, style: box)), some = bounds(try title("HHHH\nHH", shown: 1, style: box))
    XCTAssertEqual([some.left, some.right, some.top, some.bottom], [all.left, all.right, all.top, all.bottom])
  }
}
