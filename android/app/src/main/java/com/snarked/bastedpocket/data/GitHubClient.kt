package com.snarked.bastedpocket.data

import com.google.gson.Gson
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.Base64
import java.util.concurrent.TimeUnit

class GitHubException(val code: Int, message: String) : IOException(message)

/** Reads links.md and commits a link together with its saved page. */
class GitHubClient(
    private val token: String,
    private val repo: String,
    private val linksPath: String = "links.md",
    private val branch: String = "main",
    private val baseUrl: String = "https://api.github.com",
    private val retryDelayMs: Long = 1000
) {
    private val http = OkHttpClient.Builder().callTimeout(90, TimeUnit.SECONDS).writeTimeout(60, TimeUnit.SECONDS).readTimeout(60, TimeUnit.SECONDS).build()
    private val gson = Gson()

    suspend fun readLinks(): String = withContext(Dispatchers.IO) { linksAt(branch) }

    /**
     * One commit, so the site is built once and never sees a link without its page.
     * Other phones and the site build push too, so each try starts from the newest commit: [editLinks] is given links.md
     * as it is there, and a page that is already saved there is not replaced.
     */
    suspend fun commit(message: String, files: Map<String, ByteArray>, editLinks: (String) -> String) = withContext(Dispatchers.IO) {
        val blobs = mutableMapOf<String, String>()
        for (attempt in 0 until ATTEMPTS) {
            val head = get("git/ref/heads/$branch").getAsJsonObject("object")["sha"].asString
            val baseTree = get("git/commits/$head").getAsJsonObject("tree")["sha"].asString
            val entries = withoutSaved(files, head).map { (path, bytes) ->
                val sha = blobs.getOrPut(path) { post("git/blobs", mapOf("content" to Base64.getEncoder().encodeToString(bytes), "encoding" to "base64"))["sha"].asString }
                mapOf("path" to path, "mode" to "100644", "type" to "blob", "sha" to sha)
            } + mapOf("path" to linksPath, "mode" to "100644", "type" to "blob", "content" to editLinks(linksAt(head)))
            val tree = post("git/trees", mapOf("base_tree" to baseTree, "tree" to entries))["sha"].asString
            // Everything is there already, for example from a try whose answer was lost.
            if (tree == baseTree) return@withContext
            val commit = post("git/commits", mapOf("message" to message, "tree" to tree, "parents" to listOf(head)))["sha"].asString
            try {
                call("PATCH", "git/refs/heads/$branch", mapOf("sha" to commit, "force" to false))
                return@withContext
            } catch (e: GitHubException) {
                // Someone else pushed first.
                if (e.code != 422 && e.code != 409 || attempt == ATTEMPTS - 1) throw e
                delay(retryDelayMs shl attempt)
            }
        }
    }

    /**
     * The files that can be added without replacing a page saved before. Recipe files cite its paragraphs by number,
     * so it stays as it is and only gains a full copy if it has none.
     */
    private fun withoutSaved(files: Map<String, ByteArray>, ref: String): Map<String, ByteArray> {
        val data = files.keys.find { it.endsWith("/data.json") } ?: return files
        val folder = data.removeSuffix("/data.json")
        val there = try {
            get("contents/$folder?ref=$ref", "application/vnd.github.object+json").getAsJsonArray("entries").map { it.asJsonObject["path"].asString }
        } catch (e: GitHubException) {
            if (e.code == 404) return files else throw e
        }
        val saved = data in there && JsonParser.parseString(raw("contents/$data?ref=$ref")).asJsonObject["scraping_status"]?.asString == "scraped"
        return if (saved) files.filterKeys { it.endsWith("/snapshot.mht") && it !in there } else files
    }

    private fun linksAt(ref: String): String =
        String(Base64.getMimeDecoder().decode(get("contents/$linksPath?ref=$ref")["content"].asString), Charsets.UTF_8)

    private fun get(path: String, accept: String = JSON) = JsonParser.parseString(send("GET", path, null, accept)).asJsonObject
    private fun raw(path: String) = send("GET", path, null, "application/vnd.github.raw+json")
    private fun post(path: String, body: Any) = call("POST", path, body)
    private fun call(method: String, path: String, body: Any) = JsonParser.parseString(send(method, path, body, JSON)).asJsonObject

    private fun send(method: String, path: String, body: Any?, accept: String): String {
        val request = Request.Builder().url("$baseUrl/repos/$repo/$path")
            .header("Authorization", "Bearer $token").header("Accept", accept)
            .method(method, body?.let { gson.toJson(it).toRequestBody("application/json".toMediaType()) }).build()
        http.newCall(request).execute().use { response ->
            val text = response.body?.string().orEmpty()
            if (!response.isSuccessful) throw GitHubException(response.code, when (response.code) {
                401 -> "GitHub did not accept the token."
                403, 404 -> "The token cannot write to $repo."
                else -> "GitHub answered with error ${response.code}."
            })
            return text
        }
    }

    private companion object { const val ATTEMPTS = 6; const val JSON = "application/vnd.github+json" }
}
