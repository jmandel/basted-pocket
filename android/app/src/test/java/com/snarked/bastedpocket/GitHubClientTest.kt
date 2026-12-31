package com.snarked.bastedpocket

import com.google.gson.JsonObject
import com.google.gson.JsonParser
import com.snarked.bastedpocket.data.GitHubClient
import com.snarked.bastedpocket.data.GitHubException
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.Assert.*
import org.junit.Test
import java.util.Base64

class GitHubClientTest {
    /** Just enough of GitHub: a branch whose links.md someone else changes just before the first push arrives. */
    private class FakeGitHub(var links: String, var race: String?) : Dispatcher() {
        var head = 1
        var tree: JsonObject? = null
        var parent = ""
        override fun dispatch(request: RecordedRequest): MockResponse {
            val path = request.path!!.removePrefix("/repos/me/pocket/")
            val body = request.body.readUtf8().ifBlank { "{}" }.let { JsonParser.parseString(it).asJsonObject }
            fun ok(json: String) = MockResponse().setBody(json)
            return when {
                request.getHeader("Authorization") != "Bearer good" -> MockResponse().setResponseCode(401)
                path.startsWith("contents/archive/new") -> MockResponse().setResponseCode(404)
                path.startsWith("contents/archive/") && "data.json" in path -> ok("""{"scraping_status":"${if ("failed" in path) "error_scraping" else "scraped"}"}""")
                path.startsWith("contents/archive/") -> path.substringAfter("contents/").substringBefore("?").let { ok("""{"entries":[{"path":"$it/data.json"}${if ("whole" in it) ",{\"path\":\"$it/snapshot.mht\"}" else ""}]}""") }
                path.startsWith("contents/links.md") -> ok("""{"content":"${Base64.getMimeEncoder().encodeToString(links.toByteArray()).replace("\r\n", "\\n")}"}""")
                path == "git/ref/heads/main" -> ok("""{"object":{"sha":"c$head"}}""")
                path.startsWith("git/commits/") -> ok("""{"tree":{"sha":"t$head"}}""")
                path == "git/blobs" -> ok("""{"sha":"blob"}""")
                path == "git/trees" -> { tree = body; ok("""{"sha":"new"}""") }
                path == "git/commits" -> { parent = body.getAsJsonArray("parents")[0].asString; ok("""{"sha":"mine"}""") }
                request.method == "PATCH" && race != null -> { links = race!!; race = null; head++; MockResponse().setResponseCode(422) }
                request.method == "PATCH" -> { assertFalse(body["force"].asBoolean); ok("{}") }
                else -> MockResponse().setResponseCode(500)
            }
        }
    }

    private fun with(github: FakeGitHub, token: String = "good", block: suspend (GitHubClient) -> Unit) = MockWebServer().use { server ->
        server.dispatcher = github
        server.start()
        runBlocking { block(GitHubClient(token, "me/pocket", baseUrl = server.url("").toString().trimEnd('/'), retryDelayMs = 1)) }
    }

    @Test fun `a link added elsewhere at the same moment is kept`() {
        val github = FakeGitHub("- old", race = "- theirs\n- old")
        with(github) { it.commit("Add", mapOf("archive/1/data.json" to byteArrayOf(1))) { links -> "- mine\n$links" } }
        assertEquals("c2", github.parent)
        val entries = github.tree!!.getAsJsonArray("tree").map { it.asJsonObject }
        assertEquals(listOf("archive/1/data.json", "links.md"), entries.map { it["path"].asString })
        assertEquals("- mine\n- theirs\n- old", entries.last()["content"].asString)
    }

    @Test fun `a page saved before is never replaced`() = with(FakeGitHub("", null)) {
        suspend fun left(id: String) = it.withoutSaved(listOf("data.json", "image.jpg", "snapshot.mht").associate { "archive/$id/$it" to byteArrayOf(1) }).keys.map { it.substringAfterLast("/") }
        assertEquals(listOf("data.json", "image.jpg", "snapshot.mht"), left("new"))
        assertEquals(listOf("data.json", "image.jpg", "snapshot.mht"), left("failed"))
        assertEquals(listOf("snapshot.mht"), left("saved"))
        assertEquals(emptyList<String>(), left("whole"))
    }

    @Test fun `long files and accents survive`() {
        val links = "- crème brûlée\n".repeat(50)
        with(FakeGitHub(links, null)) { assertEquals(links, it.readLinks()) }
    }

    @Test fun `a refused token is named as such`() = with(FakeGitHub("", null), token = "bad") {
        try { it.readLinks(); fail() } catch (e: GitHubException) { assertEquals(401, e.code) }
    }
}
