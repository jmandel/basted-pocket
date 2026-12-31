package com.snarked.bastedpocket

import com.snarked.bastedpocket.data.Settings
import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

class SettingsTest {
    private fun app(vararg files: Pair<String, String>) = File.createTempFile("old", ".apk").apply {
        deleteOnExit()
        ZipOutputStream(outputStream()).use { zip -> files.forEach { (name, text) -> zip.putNextEntry(ZipEntry(name)); zip.write(text.toByteArray(Charsets.ISO_8859_1)); zip.closeEntry() } }
    }

    @Test fun `the key is found in the old app`() {
        val key = "github_pat_" + "a1B2".repeat(20)
        assertEquals(key, Settings.keyIn(app("res/x.xml" to "github_pat_" + "z".repeat(80), "classes.dex" to "none", "classes2.dex" to "\u0000\u005d$key\u0000more")))
        assertNull(Settings.keyIn(app("classes.dex" to "github_pat_your_actual_token_here")))
    }

    @Test fun `only a setup code is taken`() {
        assertEquals("me/pocket" to "k", Settings.readCode("""{"basted":1,"repo":"me/pocket","key":"k"}"""))
        for (other in listOf("https://example.com", "{}", """{"basted":1,"repo":"me","key":"k"}""", """{"basted":1,"repo":"me/pocket","key":""}""")) assertNull(Settings.readCode(other))
    }
}
