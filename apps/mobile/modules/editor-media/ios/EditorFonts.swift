import CoreText
import Foundation
import UIKit

/// The fonts the Editor ships. The files are in `Fonts`; app/veyrnox/_lib/editorFonts.mjs has the same list for the website.
enum EditorFonts {
  /// The names iOS gives the faces, which are not always the file names.
  struct Faces { let regular: String, bold: String, italic: String?, boldItalic: String? }

  static let shipped: [String: Faces] = [
    "Figtree": four("Figtree"), "Montserrat": four("Montserrat"), "Inter": four("Inter"), "Ubuntu": four("Ubuntu"),
    "Merriweather": four("Merriweather"), "PT Serif": four("PTSerif"),
    "Nunito": Faces(regular: "Nunito-Regular", bold: "Nunito-Bold", italic: "NunitoItalic-Regular", boldItalic: "NunitoItalic-Bold"),
    "Alan Sans": Faces(regular: "AlanSans-Regular", bold: "AlanSans-Bold", italic: nil, boldItalic: nil),
    "Quicksand": Faces(regular: "Quicksand-Regular", bold: "Quicksand-Bold", italic: nil, boldItalic: nil),
    "Bangers": Faces(regular: "Bangers-Regular", bold: "Bangers-Regular", italic: nil, boldItalic: nil)
  ]
  private static func four(_ name: String) -> Faces {
    Faces(regular: "\(name)-Regular", bold: "\(name)-Bold", italic: "\(name)-Italic", boldItalic: "\(name)-BoldItalic")
  }

  /// Adds the files to this app the first time it is read. The preview on the screen then finds them by name too.
  static let areReady: Bool = {
    let files = folder.flatMap { try? FileManager.default.contentsOfDirectory(at: $0, includingPropertiesForKeys: nil) } ?? []
    // A face that the app's own look already added keeps that copy: the call then fails, and the name still works.
    for file in files where file.pathExtension == "ttf" { CTFontManagerRegisterFontsForURL(file as CFURL, .process, nil) }
    return !files.isEmpty
  }()

  static func font(_ family: String, size: CGFloat, bold: Bool, italic: Bool) -> UIFont? {
    guard let faces = shipped[family], areReady else { return nil }
    let name = bold ? (italic ? faces.boldItalic : nil) ?? faces.bold : (italic ? faces.italic : nil) ?? faces.regular
    return UIFont(name: name, size: size)
  }

  private static var folder: URL? {
    #if SWIFT_PACKAGE
    return Bundle.module.url(forResource: "Fonts", withExtension: nil)
    #else
    return [Bundle.main, Bundle(for: EditorFontsBundle.self)].lazy
      .compactMap { $0.url(forResource: "VeyrnoxEditorFonts", withExtension: "bundle") }.first
    #endif
  }
}
private final class EditorFontsBundle {}
