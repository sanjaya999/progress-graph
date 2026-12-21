package expo.modules.vaultocr

fun main() {
  for (chip in listOf(
    "SM8735", "QTI SM8735", "SM8735-AB", "Qualcomm Snapdragon 8s Gen 4",
    "SM8550-AC", "SM7475", "Snapdragon 7+ Gen 3", "Snapdragon 8 Elite",
    "mt6897", "MT6989", "MediaTek Dimensity 8400-Ultra", "Samsung Exynos 2400",
    "Google Tensor G4", "Kirin 9010", "SM8650", "S5E9945", "Xiaomi XRING O1",
  )) check(ScanChip.supported(chip)) { "Expected OCR support for $chip" }

  for (chip in listOf("", "unknown", "SM6225", "SM6375", "MT6765", "SM87350", "Snapdragon 480", "qcom")) {
    check(!ScanChip.supported(chip)) { "Unexpected OCR support for $chip" }
  }
}
