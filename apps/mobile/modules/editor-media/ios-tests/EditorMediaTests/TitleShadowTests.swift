import XCTest
@testable import EditorMedia

/// An exported title is stacked as on the website: the shadow lies behind the outline, and the outline behind the letters.
final class TitleShadowTests: EditorMediaTestCase {
  private let size = 240
  private typealias Dot = (red: Int, green: Int, blue: Int)
  private func dots(_ text: String, _ style: [String: Any], ranges: [[String: Any]] = []) throws -> [Dot] {
    let item: [String: Any] = ["id": "title", "x": 0.5, "y": 0.5, "size": 40,
      "style": ["color": "#ffffff", "stroke": "#ff0000", "strokeWidth": 0, "shadowColor": "#00ff00", "shadowBlur": 0].merging(style) { $1 }]
    let picture = try render([], texts: [["item": item, "presentation": ["text": text, "ranges": ranges], "transform": transform()]],
                             sources: [:], width: size, height: size)
    return (0..<size * size).map { index in
      let pixel = picture.pixel((Double(index % size) + 0.5) / Double(size), (Double(index / size) + 0.5) / Double(size))
      return (Int(pixel.red), Int(pixel.green), Int(pixel.blue))
    }
  }
  private func isLetter(_ dot: Dot) -> Bool { min(dot.red, dot.green, dot.blue) > 240 }
  private func isShadow(_ dot: Dot) -> Bool { dot.green > 200 && dot.red < 60 && dot.blue < 60 }
  private func isOutline(_ dot: Dot) -> Bool { dot.red > 200 && dot.green < 60 && dot.blue < 60 }
  /// The outer edges of the dots that match.
  private func edges(_ dots: [Dot], _ matches: (Dot) -> Bool) throws -> (left: Int, right: Int, top: Int, bottom: Int) {
    let found = dots.indices.filter { matches(dots[$0]) }, columns = found.map { $0 % size }, rows = found.map { $0 / size }
    return (try XCTUnwrap(columns.min()), try XCTUnwrap(columns.max()), try XCTUnwrap(rows.min()), try XCTUnwrap(rows.max()))
  }

  func testShadowFallsTheWayItIsSet() throws {
    for outline in [0, 6] {
      let style: [String: Any] = ["strokeWidth": outline, "shadowOpacity": 1]
      let below = try dots("H", style.merging(["shadowX": 30, "shadowY": 30]) { $1 })
      let letters = try edges(below, isLetter), shadow = try edges(below, isShadow)
      XCTAssertGreaterThan(shadow.bottom, letters.bottom + 5, "outline \(outline)"); XCTAssertGreaterThan(shadow.right, letters.right + 5)
      XCTAssertGreaterThan(shadow.top, letters.top); XCTAssertGreaterThan(shadow.left, letters.left)
      let above = try dots("H", style.merging(["shadowX": -30, "shadowY": -30]) { $1 })
      let raised = try edges(above, isShadow)
      XCTAssertLessThan(raised.top, letters.top - 5, "outline \(outline)"); XCTAssertLessThan(raised.left, letters.left - 5)
    }
  }

  func testOutlineAndShadowNeverCoverTheLetters() throws {
    let plain = try dots("Rate", [:]), letters = plain.indices.filter { isLetter(plain[$0]) }
    XCTAssertGreaterThan(letters.count, 500)
    for style in [["strokeWidth": 8], ["strokeWidth": 8, "shadowOpacity": 1, "shadowX": 20, "shadowY": 20], ["shadowOpacity": 1, "shadowX": 20, "shadowY": 20]] {
      let styled = try dots("Rate", style)
      XCTAssertEqual(letters.filter { !isLetter(styled[$0]) }.count, 0, "\(style)")
      XCTAssertEqual(styled.contains(where: isOutline), style["strokeWidth"] != nil, "\(style)")
      XCTAssertEqual(styled.contains(where: isShadow), style["shadowOpacity"] != nil, "\(style)")
    }
  }

  func testTheShadowOfAHighlightedWordStaysBehindTheWordBeforeIt() throws {
    let second = [["from": 1, "to": 2]], plain = try dots("HH", [:], ranges: second)
    let first = plain.indices.filter { isLetter(plain[$0]) }
    XCTAssertGreaterThan(first.count, 500)
    let shaded = try dots("HH", ["shadowOpacity": 1, "shadowX": -90, "shadowY": 0], ranges: second)
    XCTAssertEqual(first.filter { !isLetter(shaded[$0]) }.count, 0)
    XCTAssertTrue(shaded.contains(where: isShadow))
  }
}
