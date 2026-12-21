package expo.modules.vaultocr

/** Android vendors report either a part number, a marketing name or a silicon codename. */
internal object ScanChip {
  private val families = listOf(
    // Snapdragon 845 onward, 8s and Elite, 780G/782G and upper 7 series.
    "SDM845|SM(8150|8250|8350|8450|8475|8550|8635|8650|8735|8750|8845|8850|8875|8950|7325|7350|7450|7475|7550|7575|7635|7675|7750|7775)[A-Z]*",
    "SNAPDRAGON(845|855|860|865|870|888|778G|780G|782G|7[+]?GEN[1-9]|8S?GEN[1-9]|8ELITE(GEN[1-9])?)(PLUS|FORGALAXY|[+])?",
    "KONA|LAHAINA|TARO|KALAMA|PINEAPPLE|SUN|MSMNILE",
    // Dimensity 1000/1100/1200/1300 and 8000/9000 families.
    "MT(6885|6889|689[135679]|699[1357]|698[359]|879[678])[A-Z]*",
    "DIMENSITY(1[0123]00|[89][0-9]{3})(ULTRA|MAX|PRO|PLUS|[+]|E|S|X)?",
    "EXYNOS(9810|982[05]|990|1080|1480|1580|1680|2100|2200|2400E?|2500|2600)|S5E(9840|9855|9925|9945|9955|9965|8845|8855|8865)",
    "TENSOR(G[2-9])?|GS101|GS201|ZUMA(PRO)?|LAGUNA",
    "KIRIN(980|985|990|9000|9010|9020|9030)[A-Z]*|XRINGO1",
  ).map { Regex(it) }

  fun supported(value: String): Boolean {
    val chip = value.uppercase().substringBefore('-').substringBefore('/').trim()
      .replace(Regex("^(QUALCOMM|QTI|MEDIATEK|SAMSUNG|GOOGLE|HISILICON|HUAWEI|XIAOMI)\\s*"), "")
      .replace(Regex("[\\s_™®]"), "")
    return families.any { it.matches(chip) }
  }
}
