import UIKit
import XCTest
@testable import EditorMedia

/// Every font the Editor ships is in the app, and an exported title is drawn with it.
final class FontTests: EditorMediaTestCase {
  private func title(_ style: [String: Any]) throws -> Data {
    let item: [String: Any] = ["id": "title", "x": 0.5, "y": 0.5, "size": 16, "style": ["color": "#ffffff", "strokeWidth": 0].merging(style) { $1 }]
    return try render([], texts: [["item": item, "presentation": ["text": "Rag 28", "ranges": []], "transform": transform()]],
                      sources: [:], width: 240, height: 240).data
  }

  func testEachFaceIsTheOneAskedFor() throws {
    XCTAssertTrue(EditorFonts.areReady)
    for (family, faces) in EditorFonts.shipped {
      for (bold, italic, wanted) in [(false, false, faces.regular), (true, false, faces.bold),
                                     (false, true, faces.italic ?? faces.regular), (true, true, faces.boldItalic ?? faces.bold)] {
        let font = try XCTUnwrap(EditorFonts.font(family, size: 20, bold: bold, italic: italic), "\(family) \(wanted)")
        XCTAssertEqual(font.fontName, wanted); XCTAssertEqual(font.familyName, family)
        XCTAssertEqual(font.fontDescriptor.symbolicTraits.contains(.traitItalic), italic && faces.italic != nil, wanted)
      }
    }
    XCTAssertNil(EditorFonts.font("Arial", size: 20, bold: false, italic: false))
  }

  func testTitlesAreDrawnWithTheirOwnLetters() throws {
    var seen: [Data: String] = [try title(["weight": "normal"]): "system"]
    for family in EditorFonts.shipped.keys.sorted() + ["rounded", "serif", "monospace"] {
      let picture = try title(["font": family, "weight": "normal"])
      XCTAssertNil(seen[picture], "\(family) looks like \(seen[picture] ?? "")"); seen[picture] = family
    }
  }

  func testBoldAndItalicChangeTheLetters() throws {
    for (family, faces) in EditorFonts.shipped {
      let plain = try title(["font": family, "weight": "normal"])
      XCTAssertEqual(try title(["font": family, "weight": "bold"]) != plain, faces.bold != faces.regular, family)
      XCTAssertEqual(try title(["font": family, "weight": "normal", "italic": true]) != plain, faces.italic != nil, family)
      // Without slanted letters a bold title stays bold.
      XCTAssertEqual(try title(["font": family, "weight": "bold", "italic": true]) == title(["font": family, "weight": "bold"]), faces.italic == nil, family)
    }
    // The website has no slanted rounded letters, so the export keeps them upright as well.
    for weight in ["normal", "bold"] {
      XCTAssertEqual(try title(["font": "rounded", "weight": weight, "italic": true]), try title(["font": "rounded", "weight": weight]), weight)
    }
  }
}
