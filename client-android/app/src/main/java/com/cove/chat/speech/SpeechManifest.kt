package com.cove.chat.speech

/** One data file: bytes as downloaded (gzip) and their SHA-256. */
data class ModelFile(val file: String, val size: Long, val sha256: String)

/** A recognition model; [langs] are the codes the engine takes. */
data class Model(val id: String, val data: ModelFile, val langs: List<String>)

/**
 * The data files of TinyASR (github.com/dkaraush/tinyasr, Apache-2.0) at one fixed commit: the Kotlin copy of web
 * `domains/speech/manifest.ts` (a test compares the two). A file is used only when its size and SHA-256 match.
 */
object SpeechManifest {
    const val COMMIT = "c2e03f26442ab2e4b9e14c3919a85eede2f86d84"
    const val MODELS_URL = "https://raw.githubusercontent.com/dkaraush/tinyasr/$COMMIT/models/"

    val LID = ModelFile("tinylid.bin.gz", 3878012, "3c5a84e8ef21c8245f07a9fe1f3ea2c0bf1366b2a2db7ecc26668d491ecf8e79")
    val VAD = ModelFile("silero_vad.onnx.gz", 1936861, "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13")
    val PARA = ModelFile("tinypar.tpar.gz", 714848, "e8b35212b43fd673de7fd86ced813fe44a2b126132a52b1c394d227e04917f4c")

    val HELPERS = listOf(LID, VAD, PARA)

    // Persian is covered by en-fa; the Persian-only file is left out.
    val MODELS: List<Model> = listOf(
        Model("am", ModelFile("am.tzf.gz", 36730123, "51a75b6df8bdc1b1d220015c5a9849499dfe63b8e1c59b7e9d4fa5777f6bb827"), listOf("am")),
        Model("ar", ModelFile("ar.tzf.gz", 31288207, "5fe1ead077de58c3ad899b9ca8f25bf64797872ca8f8a380d41a8ed927e8cbb4"), listOf("ar", "ar-EG", "ar-Levantine", "ar-Gulf", "ar-IQ", "ar-MA", "ar-DZ", "ar-TN", "ar-LY", "ar-SD", "ar-YE", "ar-MR")),
        Model("be", ModelFile("be.tzf.gz", 36771925, "550c75a2e67f7d9a8f9a294a30d174ea3d4e6823035ce7905581f034c406f744"), listOf("be")),
        Model("bg-sr-hr-bs-sl-mk", ModelFile("bg-sr-hr-bs-sl-mk.tzf.gz", 36792926, "633afa5ce0d5f8395bf340c40d74135e8c688e9039d7a29b2f3793ceb1fe55a9"), listOf("bg", "sr", "sr_latn", "hr", "bs", "sl", "mk")),
        Model("bn", ModelFile("bn.tzf.gz", 35834382, "acf676cdf33b97072f83224a5af7af105f1a4d86d7e448b6a4afc5d387cba791"), listOf("bn")),
        Model("el", ModelFile("el.tzf.gz", 35845004, "d3f8672c1908d2bcc34c92ee33b32ea89deea0c0e94559b923d5b4a7f3cc2361"), listOf("el")),
        Model("en-es-it-pt", ModelFile("en-es-it-pt.tzf.gz", 32201841, "7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20"), listOf("en", "es", "it", "pt")),
        Model("en-fa", ModelFile("en-fa.tzf.gz", 30111631, "026ec5da9f9eede7619f2c18e1fe2766a389dd6368f998572d2edc7cb9e36411"), listOf("en", "fa")),
        Model("en-km", ModelFile("en-km.tzf.gz", 30127841, "3c967ecf85208ef859f8610084df306b844f01a82f072aeda1413f960774d590"), listOf("en", "km")),
        Model("en-ru-uk", ModelFile("en-ru-uk.tzf.gz", 33400935, "5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53"), listOf("en", "ru", "uk")),
        Model("fr-de", ModelFile("fr-de.tzf.gz", 32274593, "bad824503ae2250abab9004e36e863746e540209e01200a2294314e185a6b226"), listOf("fr", "de")),
        Model("gu-bn-pa-si-or-as", ModelFile("gu-bn-pa-si-or-as.tzf.gz", 38290793, "5199fb8981ed019731d7baa1b078043607814b9c10ee76f0ef741a4583d9c83d"), listOf("gu", "bn", "pa", "si", "or", "as")),
        Model("he", ModelFile("he.tzf.gz", 37799563, "dcda824d137c690816796803af6dfccaab82beb3a1d9387e446803b12aa2d365"), listOf("he")),
        Model("hi-mr-ur", ModelFile("hi-mr-ur.tzf.gz", 31845599, "5f537351717b1770462a9d5b5c073e02a8f861b7610afcf517f7b7127cff3840"), listOf("hi", "hi-Deva", "mr", "mr-Deva", "ur")),
        Model("hu-fi-et", ModelFile("hu-fi-et.tzf.gz", 37774766, "1a9748a89206e1dd0d34111d36e9c26e6ce81118da9258287601adcaaebca353"), listOf("hu", "fi", "et")),
        Model("id-ms", ModelFile("id-ms.tzf.gz", 31307751, "6182c427226c7ac59e92690fb86cde8414eba8ecb41af1d048bfb19d0e552756"), listOf("id", "ms")),
        Model("ja", ModelFile("ja.tzf.gz", 38764152, "a45ae9ceefd835f445129186d305162ee40a2c7603b2c8bd762e4a51cbb303d7"), listOf("ja", "ja-Hira", "ja-Kana")),
        Model("ka-hy", ModelFile("ka-hy.tzf.gz", 36813389, "28977ea8f4dae34968e1bc8f717dc8c34773fdbad97e5991c4fa369e22e5d73b"), listOf("ka", "hy")),
        Model("kk-ky", ModelFile("kk-ky.tzf.gz", 37766871, "8cebf29c2f128fbbeed46a93681f47303dc80d0418a723671ba56fe2c2da1f06"), listOf("kk", "ky")),
        Model("ko", ModelFile("ko.tzf.gz", 37771646, "90628502ceb88b0d06f7d47a0d01f2a2c5be7ff5df940050c8a58837396a24f0"), listOf("ko")),
        Model("ku", ModelFile("ku.tzf.gz", 36787172, "9036cad19914bbdef6e57e75632c397bfea8a38fa2c247ac07098deb73e4b04a"), listOf("ku-Kurmanji", "ku-Sorani")),
        Model("lt-lv", ModelFile("lt-lv.tzf.gz", 36807639, "908d833e27a77289c20ff114b9567e45836d33eb7b79af037df649906b7d6991"), listOf("lt", "lv")),
        Model("mn", ModelFile("mn.tzf.gz", 36715471, "4ad0c074a4996f2e7de27a96504b5967fb53dc218b1c701c7c7b34d87f50f295"), listOf("mn")),
        Model("my", ModelFile("my.tzf.gz", 35838550, "d0deec7b8c745e5f66424c3b98e745d300b0c5f881372a040216dfcbdffda7ce"), listOf("my")),
        Model("nl-sv-no-da-is-af", ModelFile("nl-sv-no-da-is-af.tzf.gz", 38278216, "f3953e13b986071c11fc333ae6d9ca973fc0a67e9364fb5203e4ac7082e8d234"), listOf("nl", "sv", "no-Bokmål", "no-Nynorsk", "da", "is", "af")),
        Model("pl-cs-sk", ModelFile("pl-cs-sk.tzf.gz", 31813790, "571550b959e5214de3d8426db75cf108eda63bb532795200c32f0838fbb91849"), listOf("pl", "cs", "sk")),
        Model("ro-sq", ModelFile("ro-sq.tzf.gz", 36809390, "3ded1e7a2330cf38ebabbf1521d90f91ab6f3c32fbf01be009910fc190546d91"), listOf("ro", "sq")),
        Model("ta-te-kn-ml", ModelFile("ta-te-kn-ml.tzf.gz", 38749394, "650a602c38c3472f0edc7aed79419fa059dc1b8887dc2e49e2333503add04853"), listOf("ta", "te", "kn", "ml")),
        Model("tg", ModelFile("tg.tzf.gz", 36742404, "33eaf337b15c98673606e8865be06aa5847c329aed16fd623ac80cdf46592785"), listOf("tg")),
        Model("th-lo", ModelFile("th-lo.tzf.gz", 36804890, "eb8454822468b5d6b84846cd51ad92b1714278d435cefb818f8b43de68916e5c"), listOf("th", "lo")),
        Model("tk", ModelFile("tk.tzf.gz", 36778359, "17c8a03f92f6a80f3d20536fea81b685b8fe801f7b2226c767cf0f27fb27c967"), listOf("tk")),
        Model("tr-az", ModelFile("tr-az.tzf.gz", 31313514, "84120b4649fa4d0d44888ef149d03cac9e4cdfd895d3dd17739f07cc63c85f67"), listOf("tr", "az")),
        Model("tt-ba", ModelFile("tt-ba.tzf.gz", 37754690, "ef115fb5378a2dfed47504c39383fb64a57561fdc417044e1732a2959b7feb7c"), listOf("tt", "ba")),
        Model("uz", ModelFile("uz.tzf.gz", 34192850, "525696fb30a35ca5adb5615faec55553f451b9c2aa5401b33fa15bec2ae833b6"), listOf("en", "uz-Latn", "uz-Latin-Russian", "uz-Cyrl")),
        Model("vi", ModelFile("vi.tzf.gz", 36794081, "3181dd5e2382c447fb09e204b90dd43f5cf93d44dab32ee20bb2b162cee139bb"), listOf("vi")),
        Model("yue", ModelFile("yue.tzf.gz", 39728127, "8e7cce5aed5c546930259bb7f0eb5073b72194c2a403775b5b30e00c32fec29e"), listOf("yue")),
        Model("zh", ModelFile("zh.tzf.gz", 37248441, "5c381dab6ed388ac485c957835e3fe0d67edaebf00c98163b0666dabab478eea"), listOf("zh-Hans", "zh-Hant")),
    )

    fun model(id: String): Model? = MODELS.firstOrNull { it.id == id }

    /** "no-Bokm\u00e5l" and "sr_latn" are spellings of "no" and "sr". */
    fun baseLang(code: String): String = code.substringBefore('-').substringBefore('_')

    /** The languages of a model for showing: each once, English last. */
    fun modelLanguages(m: Model): List<String> {
        val all = m.langs.map(::baseLang).distinct()
        return all.filter { it != "en" } + all.filter { it == "en" }
    }

    /** Every code the language finder may answer with, those of [prefer] first (it picks the first of two spellings). */
    fun allLanguages(prefer: String): List<String> {
        val codes = MODELS.flatMap { it.langs }.distinct()
        return codes.filter { baseLang(it) == prefer } + codes.filter { baseLang(it) != prefer }
    }

    /** For English when nothing downloaded has it, and for languages several models share. */
    private val FIRST_CHOICE = mapOf("en" to "en-es-it-pt", "bn" to "bn")

    /** The model that reads [code]: one already on the device when it has the language. */
    fun modelFor(code: String, downloaded: Set<String>): Model? {
        val has = { m: Model -> code in m.langs }
        val first = model(FIRST_CHOICE[baseLang(code)].orEmpty())
        return first?.takeIf { has(it) && it.id in downloaded }
            ?: MODELS.firstOrNull { it.id in downloaded && has(it) }
            ?: if (first != null && has(first)) first else MODELS.firstOrNull(has)
    }

    /** With language finding off: the only model on the device, else the app language's; and the language to read in. */
    fun fixedChoice(appLang: String, downloaded: Set<String>): Pair<Model, String> {
        val mine = MODELS.filter { it.id in downloaded }
        val codeOf = { m: Model -> m.langs.firstOrNull { baseLang(it) == appLang } }
        val model = mine.singleOrNull() ?: modelFor(MODELS.firstNotNullOfOrNull(codeOf) ?: "en", downloaded)!!
        return model to (codeOf(model) ?: model.langs.first())
    }
}
