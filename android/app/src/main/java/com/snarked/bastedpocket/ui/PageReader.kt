package com.snarked.bastedpocket.ui

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import android.webkit.CookieManager
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.google.gson.Gson
import com.google.gson.JsonParser
import com.snarked.bastedpocket.BuildConfig
import com.snarked.bastedpocket.data.CapturedPage
import com.snarked.bastedpocket.data.Suggestion
import com.snarked.bastedpocket.data.holdsCookie
import com.snarked.bastedpocket.data.siteOf
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.Cache
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume

/**
 * The shared page in the phone's own browser engine. It keeps its cookies between shares, so a site needs signing in to once.
 */
@SuppressLint("SetJavaScriptEnabled")
class PageReader(private val context: Context, private val scope: CoroutineScope) {
    enum class Status { Reading, Recipe, Text, Nothing }

    var status by mutableStateOf(Status.Reading); private set
    var page by mutableStateOf<CapturedPage?>(null); private set
    /** Tags for the recipe, learned by the site from the tags already in links.md. */
    var suggested by mutableStateOf<List<Suggestion>>(emptyList()); private set
    /** Whether to save the whole page too. Off where you may be signed in, because the copy is public. */
    var fullCopy by mutableStateOf(true)
    var mayBeSignedIn by mutableStateOf(false); private set
    /** Whether the page itself is on the screen, instead of the tags. */
    var showing by mutableStateOf(false); private set
    /** Why the last save left the full copy out, if it did. */
    var leftOut: String? = null; private set

    private val prefs = context.getSharedPreferences("sites", Context.MODE_PRIVATE)
    private val script = context.assets.open("capture.js").bufferedReader().readText()
    private val suggest = context.assets.open("suggest.js").bufferedReader().readText()
    private val http = OkHttpClient.Builder().cache(Cache(File(context.cacheDir, "http"), 5_000_000)).callTimeout(20, TimeUnit.SECONDS).build()
    private var shared = ""
    private var landed: String? = null
    private var refused = false
    private var watching: Job? = null

    val webView = WebView(context).apply {
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
        webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) { refused = false }
            override fun onPageFinished(view: WebView, url: String) {
                if (landed == null && !refused) landed = url
                CookieManager.getInstance().flush()
            }
            override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) { if (request.isForMainFrame) refused = true }
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) { if (request.isForMainFrame) refused = true }
            // Links into other apps, such as intent:, would leave the page.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = request.url.scheme !in setOf("http", "https")
        }
    }

    fun open(url: String) {
        shared = url; landed = null; page = null; suggested = emptyList(); status = Status.Reading; leftOut = null; showing = false
        mayBeSignedIn = site(url) in prefs.getStringSet("opened", emptySet())!!
        fullCopy = !mayBeSignedIn
        webView.loadUrl(url)
        watching?.cancel()
        watching = scope.launch {
            var seconds = 0
            var asked = false
            while (true) {
                delay(1000); seconds++
                val now = read()
                if (now != null) page = now
                if (now?.hasRecipe == true && !asked) { asked = true; scope.launch { suggested = suggestTags(now) } }
                status = when {
                    now?.hasRecipe == true -> Status.Recipe
                    seconds < 8 || webView.progress < 100 && seconds < 25 -> if (status == Status.Nothing) Status.Nothing else Status.Reading
                    now != null && now.paragraphs.sumOf { it.length } > 1000 -> Status.Text
                    else -> { page = null; Status.Nothing }
                }
            }
        }
    }

    /** From here on you may have signed in, so the site is remembered as one whose pages are not copied whole. */
    fun show() {
        showing = true
        prefs.edit().putStringSet("opened", prefs.getStringSet("opened", emptySet())!! + site(shared)).apply()
        if (!mayBeSignedIn) { mayBeSignedIn = true; fullCopy = false }
    }

    /** Signing in often ends on another page. */
    fun hide() {
        showing = false
        if (!onSharedPage(webView.url)) webView.loadUrl(shared)
    }

    private fun site(url: String) = siteOf(Uri.parse(url).host.orEmpty())
    private fun path(url: String?) = url?.let { Uri.parse(it).path?.trimEnd('/') }
    private fun onSharedPage(url: String?) = path(url) == path(shared) || landed != null && path(url) == path(landed)

    private suspend fun read(): CapturedPage? {
        if (refused || !onSharedPage(webView.url)) return null
        val quoted = Gson().toJson(shared)
        val json = evaluate(script.replaceFirst("new URL(SHARED_URL)", "new URL($quoted)")) ?: return null
        return runCatching { CapturedPage(JsonParser.parseString(json).asJsonObject) }.getOrNull()
    }

    /** Without a connection to the site there are simply no suggestions. */
    private suspend fun suggestTags(page: CapturedPage): List<Suggestion> {
        val model = withContext(Dispatchers.IO) {
            runCatching { http.newCall(Request.Builder().url("${BuildConfig.SITE}/new/tag-model.json").build()).execute().use { r -> r.body?.string()?.takeIf { r.isSuccessful && JsonParser.parseString(it).isJsonObject } } }.getOrNull()
        } ?: return emptyList()
        val recipe = Gson().toJson(mapOf("title" to page.recipeName, "ingredients" to page.ingredientLines, "host" to Uri.parse(page.at).host))
        val answer = evaluate("(() => { $suggest; return suggestTags($model, $recipe); })()") ?: return emptyList()
        return runCatching { Gson().fromJson(answer, Array<Suggestion>::class.java)?.toList() }.getOrNull().orEmpty()
    }

    private suspend fun evaluate(js: String): String? = withTimeoutOrNull(8000) {
        suspendCancellableCoroutine { done -> webView.evaluateJavascript(js) { if (done.isActive) done.resume(it) } }
    }

    /** Everything to save for this page, or nothing when it could not be read. */
    suspend fun files(): Map<String, ByteArray> {
        withTimeoutOrNull(20_000) { while (status == Status.Reading) delay(200) }
        val now = page ?: return emptyMap()
        val photo = now.image?.let { photo(it) }
        val copy = if (fullCopy) copyWholePage() else null
        return withContext(Dispatchers.Default) { now.files(shared, photo, copy) }
    }

    private suspend fun photo(url: String): ByteArray? = withContext(Dispatchers.IO) {
        runCatching {
            http.newCall(Request.Builder().url(url).build()).execute().use { r ->
                r.body?.takeIf { r.isSuccessful && it.contentType()?.type == "image" }?.bytes()?.takeIf { it.size in 1..MOST }
            }
        }.getOrNull()
    }

    private suspend fun copyWholePage(): ByteArray? {
        leftOut = null
        // Many pages load a photo only when it is scrolled to.
        val height = evaluate("document.documentElement.scrollHeight")?.toFloatOrNull() ?: 0f
        val screen = evaluate("innerHeight")?.toFloatOrNull()?.coerceAtLeast(200f) ?: 800f
        val stops = (height / screen).toInt().coerceAtMost(40)
        for (n in 1..stops) { evaluate("scrollTo(0, ${n * screen})"); delay(150) }
        evaluate("scrollTo(0, 0)"); delay(500)
        // Mostly advertisements, and several times the size of the page itself.
        evaluate("document.querySelectorAll('iframe').forEach(f => f.remove())")
        val file = File(context.cacheDir, "snapshot.mht")
        val saved = withTimeoutOrNull(30_000) {
            suspendCancellableCoroutine<String?> { done -> webView.saveWebArchive(file.path, false) { if (done.isActive) done.resume(it) } }
        }
        val cookies = CookieManager.getInstance().getCookie(webView.url)
        return withContext(Dispatchers.IO) {
            val bytes = if (saved != null && file.exists()) file.readBytes() else null
            file.delete()
            when {
                bytes == null -> { leftOut = "The full copy could not be made."; null }
                bytes.size > MOST -> { leftOut = "The full copy was too big to save."; null }
                mayBeSignedIn && holdsCookie(bytes, cookies) -> { leftOut = "The full copy was left out because it held your login."; null }
                else -> bytes
            }
        }
    }

    fun close() { watching?.cancel(); webView.destroy() }

    private companion object { const val MOST = 20_000_000 }
}
