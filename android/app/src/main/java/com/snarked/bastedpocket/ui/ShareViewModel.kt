package com.snarked.bastedpocket.ui

import android.app.Application
import android.content.Context
import android.os.SystemClock
import android.util.Log
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.snarked.bastedpocket.BuildConfig
import com.snarked.bastedpocket.data.GitHubClient
import com.snarked.bastedpocket.data.GitHubException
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
    
    // Kept on the phone only: never in the app file, the log or a backup
    private val prefs = app.getSharedPreferences("github", Context.MODE_PRIVATE)
    private var token = prefs.getString("token", "").orEmpty()
    
    /** What was ticked (true) and unticked (false) on this phone since the link was shared */
    private val changed = mutableMapOf<String, Boolean>()
    private var loadedAt = 0L
    
    private val _uiState = MutableStateFlow(ShareUiState(needsToken = token.isBlank()))
    val uiState: StateFlow<ShareUiState> = _uiState.asStateFlow()
    
    /**
     * Initialize the ViewModel with a URL from the share intent
     */
    fun initializeWithUrl(url: String) {
        Log.d(TAG, "Initializing with URL: $url")
        changed.clear()
        _uiState.value = ShareUiState(url = url, needsToken = token.isBlank())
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
        val filteredTags = tagParser.filterTags(_uiState.value.allTags, _uiState.value.searchQuery)
        _uiState.value = _uiState.value.copy(filteredTags = filteredTags)
    }
    
    private fun client() = GitHubClient(token, "${BuildConfig.BASTED_REPO_OWNER}/${BuildConfig.BASTED_REPO_NAME}", BuildConfig.LINK_PATH)
    
    private fun setToken(value: String) {
        token = value.trim()
        prefs.edit().putString("token", token).apply()
        _uiState.value = _uiState.value.copy(needsToken = token.isBlank())
        if (token.isNotBlank()) loadTags()
    }
    
    /**
     * The screen came back. Another phone may have saved something meanwhile.
     */
    fun refresh() {
        val state = _uiState.value
        if (loadedAt > 0 && SystemClock.elapsedRealtime() - loadedAt > 30_000 && !state.isLoading && !state.isSaving) loadTags()
    }
    
    private fun loadTags() {
        if (token.isBlank()) return
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(isLoading = true, errorMessage = null)
            try {
                val links = client().readLinks()
                // A link saved before starts with the tags it has, and then with what was changed here
                val existing = tagParser.findExistingBookmark(links, _uiState.value.url)?.tags.orEmpty()
                val names = (tagParser.extractTags(links).map { it.name } + changed.keys).distinct().sortedBy { it.lowercase() }
                val tags = names.map { Tag(it, isSelected = changed[it] ?: (it in existing)) }
                loadedAt = SystemClock.elapsedRealtime()
                _uiState.value = _uiState.value.copy(isLoading = false, allTags = tags)
                updateFilteredTags()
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