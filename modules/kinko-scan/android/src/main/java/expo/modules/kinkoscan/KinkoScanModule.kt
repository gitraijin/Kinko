package expo.modules.kinkoscan

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class KinkoScanModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("KinkoScan")

    View(KinkoScanView::class) {
      Events("onScan")

      Prop("torch") { view: KinkoScanView, on: Boolean? ->
        view.setTorch(on == true)
      }

      OnViewDestroys { view -> view.stop() }
    }
  }
}
