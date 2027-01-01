// swift-tools-version:5.9
import PackageDescription

// Native tests of the video export. They compile the real files of ../ios (through the link `sources`)
// with a small stand-in for ExpoModulesCore, so no pods are needed. The app never builds this folder.
// Run on a Mac: ./run.sh
let package = Package(
  name: "EditorMediaTests",
  platforms: [.iOS("16.4"), .macCatalyst("16.4")],
  products: [.library(name: "EditorMedia", targets: ["EditorMedia"])],
  targets: [
    .target(name: "ExpoModulesCore", path: "ExpoModulesCore"),
    .target(name: "EditorMedia", dependencies: ["ExpoModulesCore"], path: "sources", sources: [
      "EditorCompositor.swift", "EditorCompositorLayers.swift", "EditorCompositorImages.swift",
      "EditorCompositorPixels.swift", "EditorCompositorText.swift", "EditorLiveLook.swift",
      "EditorMediaPaths.swift", "EditorMediaProtocol.swift", "EditorMp4Encoder.swift",
      "EditorAdvancedAudioMix.swift", "EditorPcmDecoder.swift", "EditorAudioOutputContract.swift",
      "EditorAudioClipStream.swift", "EditorExportLimits.swift", "EditorFrameStore.swift", "EditorVideoCursor.swift",
      "EditorSemanticMaskContract.swift", "EditorFonts.swift", "EditorSpeechStretches.swift"
    ], resources: [.copy("Fonts")]),
    .testTarget(name: "EditorMediaTests", dependencies: ["EditorMedia", "ExpoModulesCore"], path: "EditorMediaTests")
  ]
)
