package com.snarked.bastedpocket.data

import android.content.Context
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import com.snarked.bastedpocket.BuildConfig
import java.io.File
import java.util.zip.ZipFile

/** Which repository to save to, and the GitHub key for it. Kept on this phone only: never in the app file, the log or a backup. */
class Settings(private val context: Context) {
    private val prefs = context.getSharedPreferences("github", Context.MODE_PRIVATE)

    var key: String
        get() = prefs.getString("token", "").orEmpty()
        set(value) = prefs.edit().putString("token", value.trim()).apply()
    var repo: String
        get() = prefs.getString("repo", null) ?: "${BuildConfig.BASTED_REPO_OWNER}/${BuildConfig.BASTED_REPO_NAME}"
        private set(value) = prefs.edit().putString("repo", value).apply()

    /** What another phone needs, for the code on the screen. */
    fun code(): String = JsonObject().apply { addProperty("basted", 1); addProperty("repo", repo); addProperty("key", key) }.toString()

    /** Takes over the setup from a scanned code. False when it is some other code. */
    fun use(code: String): Boolean {
        val setup = readCode(code) ?: return false
        repo = setup.first
        key = setup.second
        return true
    }

    /** Version 1 had the key built into the app. While that is still installed, take it from there. */
    fun takeFromOldApp(): Boolean {
        if (key.isNotEmpty() || context.packageName == OLD_APP) return false
        val app = runCatching { context.packageManager.getApplicationInfo(OLD_APP, 0).sourceDir }.getOrNull() ?: return false
        key = runCatching { keyIn(File(app)) }.getOrNull() ?: return false
        return true
    }

    companion object {
        private const val OLD_APP = "com.snarked.bastedpocket"
        private val KEY = Regex("github_pat_[A-Za-z0-9_]{40,}|ghp_[A-Za-z0-9]{36,}")

        fun keyIn(app: File): String? = ZipFile(app).use { zip ->
            zip.entries().asSequence().filter { it.name.endsWith(".dex") }.firstNotNullOfOrNull { dex ->
                KEY.find(String(zip.getInputStream(dex).readBytes(), Charsets.ISO_8859_1))?.value
            }
        }

        fun readCode(code: String): Pair<String, String>? = runCatching {
            val setup = JsonParser.parseString(code).asJsonObject
            val repo = setup["repo"].asString
            val key = setup["key"].asString
            if (setup["basted"].asInt == 1 && repo.matches(Regex("[\\w.-]+/[\\w.-]+")) && key.isNotBlank()) repo to key else null
        }.getOrNull()
    }
}
