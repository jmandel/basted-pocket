package com.snarked.bastedpocket.ui

import android.app.Application
import android.os.SystemClock
import android.util.Log
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.snarked.bastedpocket.BuildConfig
import com.snarked.bastedpocket.data.GitHubClient
import com.snarked.bastedpocket.data.GitHubException
import com.snarked.bastedpocket.data.Settings
import com.snarked.bastedpocket.data.Suggestion
import com.snarked.bastedpocket.data.Tag
import com.snarked.bastedpocket.data.TagParser
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.io.IOException

class ShareViewModel(app: Application) : AndroidViewModel(app) {
    
    companion object {
        private const val TAG = "ShareViewModel"
    }
    
    private val tagParser = TagParser()
    
    private val settings = Settings(app).also { it.takeFromOldApp() }
    
    /** What was ticked (true) and unticked (false) on this phone since the link was shared */
    private val changed = mutableMapOf<String, Boolean>()
    /** The tags the link has on GitHub, or none for a new one */
    private var existing = emptyList<String>()
    private var suggested = emptyList<Suggestion>()
    private var loadedAt = 0L
    
    private val _uiState = MutableStateFlow(ShareUiState(needsToken = settings.key.isEmpty()))
    val uiState: StateFlow<ShareUiState> = _uiState.asStateFlow()
    
    /**
     * Initialize the ViewModel with a URL from the share intent
     */
    fun initializeWithUrl(url: String) {
        Log.d(TAG, "Initializing with URL: $url")
        changed.clear()
        existing = emptyList()
        suggested = emptyList()
        _uiState.value = ShareUiState(url = url, needsToken = settings.key.isEmpty())
        loadTags()
    }
    
    /**
     * Handle UI events
     */
    fun onEvent(event: ShareUiEvent) {
        when (event) {
            is ShareUiEvent.UpdateSearchQuery -> updateSearchQuery(event.query)
            is ShareUiEvent.ToggleTag -> toggleTag(event.tagName)
            is ShareUiEvent.AddNewTag -> addNewTag(event.tagName)
            is ShareUiEvent.SetToken -> setToken(event.token)
            ShareUiEvent.DismissError -> dismissError()
            ShareUiEvent.DismissSuccess -> dismissSuccess()
            ShareUiEvent.LoadTags -> loadTags()
        }
    }
    
    private fun updateSearchQuery(query: String) {
        _uiState.value = _uiState.value.copy(searchQuery = query)
        updateFilteredTags()
    }
    
    private fun toggleTag(tagName: String) {
        val updatedTags = tagParser.toggleTag(_uiState.value.allTags, tagName)
        updatedTags.find { it.name.equals(tagName, ignoreCase = true) }?.let { changed[it.name] = it.isSelected }
        _uiState.value = _uiState.value.copy(allTags = updatedTags)
        updateFilteredTags()
    }
    
    private fun addNewTag(tagName: String) {
        if (tagName.isBlank()) return
        
        val updatedTags = tagParser.addNewTag(_uiState.value.allTags, tagName)
        updatedTags.find { it.name.equals(tagName.trim().removePrefix("#"), ignoreCase = true) }?.let { changed[it.name] = true }
        _uiState.value = _uiState.value.copy(
            allTags = updatedTags,
            searchQuery = "" // Clear search after adding
        )
        updateFilteredTags()
    }
    
    private fun updateFilteredTags() {
        val all = _uiState.value.allTags
        val filteredTags = tagParser.filterTags(all, _uiState.value.searchQuery)
        val likely = suggested.filter { it.sure || it.likely >= 0.15 }.take(6).mapNotNull { s -> all.find { it.name == s.tag } }
        _uiState.value = _uiState.value.copy(filteredTags = filteredTags, suggestedTags = likely)
    }
    
    /**
     * Tags the recipe looks like it should have. The likeliest are ticked, unless you have already tagged this link.
     */
    fun suggest(suggestions: List<Suggestion>) {
        suggested = suggestions
        showTags(_uiState.value.allTags.map { it.name })
    }
    
    /** Your own changes count most, then the tags the link has, then the suggestions */
    private fun showTags(names: List<String>) {
        val sure = if (existing.isEmpty()) suggested.filter { it.sure }.map { it.tag } else emptyList()
        _uiState.value = _uiState.value.copy(allTags = names.map { Tag(it, isSelected = changed[it] ?: (it in existing || it in sure)) })
        updateFilteredTags()
    }
    
    private fun client() = GitHubClient(settings.key, settings.repo, BuildConfig.LINK_PATH)
    
    private fun setToken(value: String) {
        settings.key = value
        _uiState.value = _uiState.value.copy(needsToken = settings.key.isEmpty())
        if (settings.key.isNotEmpty()) loadTags()
    }
    
    /**
     * The screen came back. Another phone may have saved something meanwhile.
     */
    fun refresh() {
        val state = _uiState.value
        if (loadedAt > 0 && SystemClock.elapsedRealtime() - loadedAt > 30_000 && !state.isLoading && !state.isSaving) loadTags()
    }
    
    private fun loadTags() {
        if (settings.key.isEmpty()) return
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(isLoading = true, errorMessage = null)
            try {
                val links = client().readLinks()
                // A link saved before starts with the tags it has, and then with what was changed here
                existing = tagParser.findExistingBookmark(links, _uiState.value.url)?.tags.orEmpty()
                val names = (tagParser.extractTags(links).map { it.name } + changed.keys).distinct().sortedBy { it.lowercase() }
                loadedAt = SystemClock.elapsedRealtime()
                _uiState.value = _uiState.value.copy(isLoading = false)
                showTags(names)
            } catch (e: IOException) {
                failed(e)
            }
        }
    }
    
    /**
     * Commit the link, with whatever could be read from its page
     */
    fun save(files: suspend () -> Map<String, ByteArray>, leftOut: () -> String?) {
        val state = _uiState.value
        if (state.selectedTags.isEmpty() || state.isSaving) return
        val changes = changed.toMap()
        
        viewModelScope.launch {
            _uiState.value = state.copy(isSaving = true, errorMessage = null)
            try {
                val saved = files()
                client().commit("Add ${state.url} via Basted Pocket", saved) { links ->
                    tagParser.saveLink(links, state.url, state.allTags, changes)
                }
                val message = if (saved.isEmpty()) "Saved the link, but not its page" else "Saved to Basted Pocket"
                _uiState.value = _uiState.value.copy(isSaving = false, successMessage = listOfNotNull(message, leftOut()).joinToString(". "))
            } catch (e: IOException) {
                failed(e)
            }
        }
    }
    
    private fun failed(e: IOException) {
        Log.e(TAG, "GitHub request failed", e)
        val message = if (e is GitHubException) e.message else "GitHub could not be reached. Check the connection and try again."
        _uiState.value = _uiState.value.copy(isLoading = false, isSaving = false, errorMessage = message, needsToken = e is GitHubException && e.code in setOf(401, 403, 404))
    }
    
    private fun dismissError() {
        _uiState.value = _uiState.value.copy(errorMessage = null)
    }
    
    private fun dismissSuccess() {
        _uiState.value = _uiState.value.copy(successMessage = null)
    }
} 