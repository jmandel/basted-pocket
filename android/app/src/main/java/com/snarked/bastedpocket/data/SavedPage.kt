package com.snarked.bastedpocket.data

import com.google.gson.GsonBuilder
import com.google.gson.JsonArray
import com.google.gson.JsonObject
import java.security.MessageDigest
import java.time.Instant

/** What capture.js read from the page. */
class CapturedPage(private val json: JsonObject) {
    val link: String get() = text("link")!!
    val at: String get() = text("at")!!
    val image: String? get() = text("image")
    val recipeName: String? get() = json.getAsJsonObject("recipe")?.get("name")?.asString
    val ingredients: Int get() = json.getAsJsonObject("recipe")?.get("ingredients")?.asInt ?: 0
    val ingredientLines: List<String> get() = json.getAsJsonObject("recipe")?.getAsJsonArray("lines")?.map { it.asString }.orEmpty()
    val hasRecipe: Boolean get() = json.has("recipe")
    val paragraphs: List<String> get() = json.getAsJsonArray("text").map { it.asString }
    /** The first 16 characters of the hash, as generateId in scripts/parseLinks.ts makes it. */
    val id: String get() = MessageDigest.getInstance("SHA-256").digest(link.toByteArray()).joinToString("") { "%02x".format(it) }.take(16)

    private fun text(key: String): String? = json.get(key)?.takeUnless { it.isJsonNull }?.asString

    /** The files for archive/<id>, in the form scripts/scrapeContent.ts writes them. */
    fun files(sharedUrl: String, photo: ByteArray?, fullCopy: ByteArray?, now: Instant = Instant.now()): Map<String, ByteArray> {
        val folder = "archive/$id"
        val data = JsonObject().apply {
            addProperty("id", id)
            addProperty("original_url", sharedUrl)
            addProperty("canonical_url", link)
            addProperty("fetched_title", text("title"))
            addProperty("main_text_content", paragraphs.joinToString(" ").ifBlank { text("description").orEmpty() }.take(5_000))
            addProperty("main_html_content", html())
            addProperty("publication_date", text("published"))
            addProperty("author", text("author"))
            addProperty("key_image_url", image)
            if (photo != null) addProperty("local_image_path", "$folder/image.jpg")
            json.getAsJsonArray("data").takeIf { it.size() > 0 }?.let { add("json_ld_objects", it) }
            addProperty("scraping_timestamp", now.toString())
            addProperty("scraping_status", "scraped")
            addProperty("failure_count", 0)
            addProperty("saved_from", "phone")
        }
        return buildMap {
            put("$folder/data.json", GSON.toJson(data).toByteArray())
            photo?.let { put("$folder/image.jpg", it) }
            fullCopy?.let { put("$folder/snapshot.mht", it) }
        }
    }

    private fun html(): String {
        val out = StringBuilder()
        for (p in paragraphs) {
            val line = "<p>${p.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")}</p>\n"
            if (out.length + line.length > LONGEST) break
            out.append(line)
        }
        return out.toString()
    }

    private companion object {
        const val LONGEST = 200_000
        val GSON = GsonBuilder().setPrettyPrinting().disableHtmlEscaping().create()!!
    }
}

/** "cooking.nytimes.com" and "www.nytimes.com" are one site: signing in to one signs you in to the other. */
fun siteOf(host: String): String {
    val parts = host.lowercase().removeSuffix(".").split(".")
    val short = parts.size > 2 && parts.last().length == 2 && parts[parts.size - 2].length <= 3
    return parts.takeLast(if (short) 3 else 2).joinToString(".")
}

/** Whether a saved copy holds one of the cookies that keep you signed in. Copies wrap long lines with "=" at the end. */
fun holdsCookie(copy: ByteArray, cookies: String?): Boolean {
    val values = cookies.orEmpty().split("; ").map { it.substringAfter("=") }.filter { it.length >= 16 }
    if (values.isEmpty()) return false
    val text = String(copy, Charsets.ISO_8859_1).replace(Regex("=\r?\n"), "").replace("=3D", "=")
    return values.any { it in text }
}
