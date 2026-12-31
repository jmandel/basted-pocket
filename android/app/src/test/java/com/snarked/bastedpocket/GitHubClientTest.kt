package com.snarked.bastedpocket

import com.google.gson.JsonObject
import com.google.gson.JsonParser
import com.snarked.bastedpocket.data.GitHubClient
import com.snarked.bastedpocket.data.GitHubException
import com.snarked.bastedpocket.data.Tag
import com.snarked.bastedpocket.data.TagParser
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.Assert.*
import org.junit.Test
import java.util.Base64

class GitHubClientTest {
    /** Just enough of GitHub: commits, each with its files, and a branch that only moves forward. */
    private class FakeGitHub(links: String, vararg files: Pair<String, String>) : Dispatcher() {
        val commits = mutableListOf(mapOf("links.md" to links) + files)
        private val trees = mutableListOf<Map<String, String>>()
        private val made = mutableListOf<Pair<Int, Map<String, String>>>()
        private val blobs = mutableListOf<String>()
        /** What another phone pushes just before the next push arrives. */
        var meanwhile: ((Map<String, String>) -> Map<String, String>)? = null
        var loseNextAnswer = false
        val newest get() = commits.last()

        override fun dispatch(request: RecordedRequest): MockResponse {
            if (request.getHeader("Authorization") != "Bearer good") return MockResponse().setResponseCode(401)
            val path = request.path!!.removePrefix("/repos/me/pocket/")
            val body = request.body.readUtf8().ifBlank { "{}" }.let { JsonParser.parseString(it).asJsonObject }
            fun ok(json: String) = MockResponse().setBody(json)
            fun sha(name: String) = ok("""{"sha":"$name"}""")
            return when {
                path.startsWith("contents/") -> {
                    val (file, ref) = path.removePrefix("contents/").split("?ref=")
                    val at = if (ref == "main") newest else commits[ref.removePrefix("c").toInt()]
                    val inside = at.keys.filter { it.startsWith("$file/") }
                    when {
                        file in at && "raw" in request.getHeader("Accept")!! -> ok(at.getValue(file))
                        file in at -> ok("""{"content":"${Base64.getMimeEncoder().encodeToString(at.getValue(file).toByteArray()).replace("\r\n", "\\n")}"}""")
                        inside.isNotEmpty() -> ok("""{"entries":[${inside.joinToString { """{"path":"$it"}""" }}]}""")
                        else -> MockResponse().setResponseCode(404)
                    }
                }
                path == "git/ref/heads/main" -> ok("""{"object":{"sha":"c${commits.lastIndex}"}}""")
                path.startsWith("git/commits/") -> ok("""{"tree":{"sha":"base${path.substringAfterLast("/c")}"}}""")
                path == "git/blobs" -> { blobs += String(Base64.getDecoder().decode(body["content"].asString)); sha("b${blobs.lastIndex}") }
                path == "git/trees" -> {
                    val base = commits[body["base_tree"].asString.removePrefix("base").toInt()]
                    val tree = base + body.getAsJsonArray("tree").map { it.asJsonObject }.associate { it["path"].asString to (it["content"]?.asString ?: blobs[it["sha"].asString.drop(1).toInt()]) }
                    if (tree == base) return sha(body["base_tree"].asString)
                    trees += tree
                    sha("t${trees.lastIndex}")
                }
                path == "git/commits" -> { made += body.getAsJsonArray("parents")[0].asString.drop(1).toInt() to trees[body["tree"].asString.drop(1).toInt()]; sha("m${made.lastIndex}") }
                request.method == "PATCH" -> {
                    assertFalse(body["force"].asBoolean)
                    meanwhile?.let { commits += it(newest); meanwhile = null }
                    val (parent, tree) = made[body["sha"].asString.drop(1).toInt()]
                    if (parent != commits.lastIndex) return MockResponse().setResponseCode(422)
                    commits += tree
                    if (loseNextAnswer) { loseNextAnswer = false; MockResponse().setResponseCode(502) } else ok("{}")
                }
                else -> MockResponse().setResponseCode(500)
            }
        }
    }

    private val parser = TagParser()
    private val pie = "https://example.com/pie"
    private val page = listOf("data.json", "image.jpg", "snapshot.mht").associate { "archive/pie/$it" to "mine".toByteArray() }

    private fun with(github: FakeGitHub, token: String = "good", block: suspend (GitHubClient) -> Unit) = MockWebServer().use { server ->
        server.dispatcher = github
        server.start()
        runBlocking { block(GitHubClient(token, "me/pocket", baseUrl = server.url("").toString().trimEnd('/'), retryDelayMs = 1)) }
    }

    private suspend fun GitHubClient.save(shown: List<Tag>, changed: Map<String, Boolean>, files: Map<String, ByteArray> = page) =
        commit("Add", files) { parser.saveLink(it, pie, shown, changed, year = 2026) }

    private fun FakeGitHub.pieLines() = newest.getValue("links.md").lines().filter { pie in it }

    @Test fun `a link another phone adds at the same moment is kept`() {
        val github = FakeGitHub("## 2026\n\n- https://example.com/old #cake")
        github.meanwhile = { it + ("links.md" to parser.appendBookmark(it.getValue("links.md"), "https://example.com/theirs", null, listOf(Tag("soup", true)), 2026)) }
        with(github) { it.save(listOf(Tag("cake", true)), mapOf("cake" to true)) }
        assertEquals(listOf("- $pie #cake", "- https://example.com/theirs #soup", "- https://example.com/old #cake"), github.newest.getValue("links.md").lines().filter { it.startsWith("- ") })
        assertEquals("mine", github.newest["archive/pie/data.json"])
    }

    @Test fun `both phones' tags are kept when they save the same link at once`() {
        val github = FakeGitHub("## 2026\n\n- $pie #cake #old")
        github.meanwhile = { it + ("links.md" to "## 2026\n\n- $pie #cake #old #summer") }
        with(github) { it.save(listOf(Tag("cake", true), Tag("old", false), Tag("nuts", true)), mapOf("old" to false, "nuts" to true)) }
        assertEquals(listOf("- $pie #cake #summer #nuts"), github.pieLines())
    }

    @Test fun `a link another phone removed is saved with the tags shown here`() {
        val github = FakeGitHub("## 2026\n\n- $pie #cake")
        github.meanwhile = { it + ("links.md" to "## 2026\n\n- https://example.com/old #soup") }
        with(github) { it.save(listOf(Tag("cake", true), Tag("nuts", true)), mapOf("nuts" to true)) }
        assertEquals(listOf("- $pie #cake #nuts"), github.pieLines())
    }

    @Test fun `a page another phone saves at the same moment is not replaced`() {
        val github = FakeGitHub("## 2026\n")
        github.meanwhile = { it + ("archive/pie/data.json" to """{"scraping_status":"scraped"}""") }
        with(github) { it.save(listOf(Tag("cake", true)), mapOf("cake" to true)) }
        assertEquals("""{"scraping_status":"scraped"}""", github.newest["archive/pie/data.json"])
        assertNull(github.newest["archive/pie/image.jpg"])
        assertEquals("mine", github.newest["archive/pie/snapshot.mht"])
    }

    @Test fun `a full copy is not replaced, and a failed page is`() {
        val whole = FakeGitHub("## 2026\n", "archive/pie/data.json" to """{"scraping_status":"scraped"}""", "archive/pie/snapshot.mht" to "theirs")
        with(whole) { it.save(listOf(Tag("cake", true)), mapOf("cake" to true)) }
        assertEquals("theirs", whole.newest["archive/pie/snapshot.mht"])
        val failed = FakeGitHub("## 2026\n", "archive/pie/data.json" to """{"scraping_status":"error_scraping"}""")
        with(failed) { it.save(listOf(Tag("cake", true)), mapOf("cake" to true)) }
        assertEquals("mine", failed.newest["archive/pie/data.json"])
    }

    @Test fun `saving again after a lost answer adds nothing twice`() {
        val github = FakeGitHub("## 2026\n")
        github.loseNextAnswer = true
        val files = page + ("archive/pie/data.json" to """{"scraping_status":"scraped"}""".toByteArray())
        with(github) {
            try { it.save(listOf(Tag("cake", true)), mapOf("cake" to true), files); fail() } catch (e: GitHubException) { assertEquals(502, e.code) }
            it.save(listOf(Tag("cake", true)), mapOf("cake" to true), files)
        }
        assertEquals(listOf("- $pie #cake"), github.pieLines())
        assertEquals(2, github.commits.size)
    }

    @Test fun `long files and accents survive`() {
        val links = "- crème brûlée\n".repeat(50)
        with(FakeGitHub(links)) { assertEquals(links, it.readLinks()) }
    }

    @Test fun `a refused token is named as such`() = with(FakeGitHub(""), token = "bad") {
        try { it.readLinks(); fail() } catch (e: GitHubException) { assertEquals(401, e.code) }
    }
}
