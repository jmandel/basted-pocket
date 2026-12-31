package com.snarked.bastedpocket

import com.google.gson.JsonParser
import com.snarked.bastedpocket.data.CapturedPage
import com.snarked.bastedpocket.data.holdsCookie
import com.snarked.bastedpocket.data.siteOf
import org.junit.Assert.*
import org.junit.Test

class SavedPageTest {
    private val link = "https://cooking.nytimes.com/recipes/797622091-pear-pancake-cake?art=100000011262864"
    private val page = CapturedPage(JsonParser.parseString("""{"link":"$link","at":"$link","title":"Pear","image":"https://x/y.jpg",
        "data":[{"@type":"Recipe","name":"Pear <b>","comment":[{"text":"Good & quick"}]}],"recipe":{"name":"Pear","ingredients":3},"text":["Salt < pepper & more","Second"]}""").asJsonObject)

    @Test fun `the id is the one the build looks for`() = assertEquals("65d8c784a31bebbc", page.id)

    @Test fun `files are laid out as the scraper writes them`() {
        val files = page.files(link, byteArrayOf(1), null)
        assertEquals(setOf("archive/65d8c784a31bebbc/data.json", "archive/65d8c784a31bebbc/image.jpg"), files.keys)
        val data = JsonParser.parseString(String(files.values.first())).asJsonObject
        assertEquals("scraped", data["scraping_status"].asString)
        assertEquals("archive/65d8c784a31bebbc/image.jpg", data["local_image_path"].asString)
        assertEquals("<p>Salt &lt; pepper &amp; more</p>\n<p>Second</p>\n", data["main_html_content"].asString)
        assertEquals("Good & quick", data.getAsJsonArray("json_ld_objects")[0].asJsonObject.getAsJsonArray("comment")[0].asJsonObject["text"].asString)
        assertFalse(data.has("author"))
    }

    @Test fun `subdomains are one site`() {
        assertEquals("nytimes.com", siteOf("cooking.nytimes.com"))
        assertEquals("ottolenghi.co.uk", siteOf("www.ottolenghi.co.uk"))
        assertEquals("maangchi.com", siteOf("maangchi.com"))
    }

    @Test fun `a login in a full copy is found across wrapped lines`() {
        val copy = "<a href=3D\"/x?s=3Dabcdefghij=\r\nklmnopqrst\">".toByteArray()
        assertTrue(holdsCookie(copy, "a=1; S=abcdefghijklmnopqrst"))
        assertFalse(holdsCookie(copy, "a=1; S=zzzzzzzzzzzzzzzzzzzz"))
        assertFalse(holdsCookie(copy, null))
    }
}
