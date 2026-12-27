import ExpoModulesCore
import StoreKit

internal final class PurchaseHistoryUnavailableException: Exception, @unchecked Sendable {
  override var reason: String {
    "Finished consumable purchases cannot be listed on this device"
  }
}

public final class VeyrnoxStoreTransactionsModule: Module {
  // Without this Info.plist key, and before iOS 18, the App Store leaves finished consumables out of its list.
  private static let consumableHistoryKey = "SKIncludeConsumableInAppPurchaseHistory"

  public func definition() -> ModuleDefinition {
    Name("VeyrnoxStoreTransactions")

    // Read only: nothing is finished here. An entry whose signature did not verify is listed too, because it is still a
    // payment the App Store recorded. Unfinished ones are read first, so one finished in between is in the full list.
    AsyncFunction("purchases") { (productId: String) async throws -> [String: [String]] in
      guard #available(iOS 18.0, *),
        Bundle.main.object(forInfoDictionaryKey: Self.consumableHistoryKey) as? Bool == true
      else { throw PurchaseHistoryUnavailableException() }

      var unfinished: [String] = []
      for await result in StoreKit.Transaction.unfinished where result.unsafePayloadValue.productID == productId {
        unfinished.append(String(result.unsafePayloadValue.id))
      }
      var ids = unfinished
      for await result in StoreKit.Transaction.all where result.unsafePayloadValue.productID == productId {
        ids.append(String(result.unsafePayloadValue.id))
      }
      return ["ids": ids, "unfinished": unfinished]
    }
  }
}
