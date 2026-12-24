package app.healthdash

import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.DataInputStream
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.time.LocalDate
import java.util.Collections
import kotlin.concurrent.thread

private const val LOST = "9\r\n{"

/** How the app talks to the dashboard's door for it. The dashboard is made up. */
class OwnSheetTest {
    private val asked = Collections.synchronizedList(mutableListOf<Pair<String, JSONObject>>())
    private var headers = emptyMap<String, String>()

    /** The answers to give, one after the other: a status and a text. */
    private val answers = ArrayDeque<Pair<Int, String>>()

    private val server = ServerSocket(0, 5, InetAddress.getLoopbackAddress())
    private val serving = thread {
        while (true) (try { server.accept() } catch (e: IOException) { return@thread }).use(::answer)
    }

    private fun answer(line: Socket) {
        val input = DataInputStream(line.getInputStream().buffered())
        @Suppress("DEPRECATION")
        val top = generateSequence { input.readLine()?.ifEmpty { null } }.toList()
        headers = top.drop(1).associate { it.substringBefore(':').lowercase() to it.substringAfter(':').trim() }
        val body = ByteArray(headers.getValue("content-length").toInt()).also(input::readFully)
        asked += top[0].split(' ')[1] to JSONObject(String(body))
        val (status, text) = answers.removeFirst()
        // The end of an answer that gets lost never comes.
        val size = if (text == LOST) "Transfer-Encoding: chunked" else "Content-Length: ${text.length}"
        line.getOutputStream().write("HTTP/1.1 $status -\r\nLocation: /cdn-cgi/access/login\r\n$size\r\nConnection: close\r\n\r\n$text".toByteArray())
    }

    private val own = OwnSheet("http://127.0.0.1:${server.localPort}", OwnSheet.Key("made-up.access", "made-up-secret"))

    @After
    fun stop() {
        server.close()
        serving.join()
    }

    private fun <T> ask(vararg answer: Pair<Int, String>, what: suspend () -> T): T {
        answers.clear()
        answers += answer
        return runBlocking { what() }
    }

    /** The last thing that was asked, apart from the number of a save. */
    private fun same(path: String, body: String) {
        val (to, got) = asked.last()
        assertEquals(path, to)
        assertTrue("$got", JSONObject(body).similar(JSONObject(got.toString()).apply { remove("id") }))
    }

    private fun look(leads: String = "sheet") = ask(200 to """{"leads":"$leads","mark":"7 then","changed":true,"tabs":["Fasts"],"run":{"at":"then","how":"failed","notes":["no luck"]}}""") { own.look("6 then", "1.0.30", true) }

    @Test
    fun showsItsKeyEachTime() {
        assertEquals(Look(false, "7 then", true, Run("then", "failed", listOf("no luck"))), look())
        same("/api/phone/look", """{"mark":"6 then","app":"1.0.30","shows":true}""")
        assertEquals(listOf("made-up.access", "made-up-secret", "1"), listOf("cf-access-client-id", "cf-access-client-secret", "x-hd").map { headers[it] })
        assertEquals(listOf("Fasts"), runBlocking { own.titles() })
        assertNull(ask(200 to """{"leads":"database","mark":"","changed":false,"tabs":[],"run":null}""") { own.look("", "", false) }.run)
    }

    @Test
    fun readsRawValues() {
        val got = ask(200 to """{"values":[[["Started","Ended"],[],[46000.5,"",true]],[]]}""") { own.batchGet(listOf("'Fasts'!A:I", "'My Water'!A:H"), LocalDate.of(2026, 1, 5)) }
        assertEquals(listOf(listOf("Started", "Ended"), emptyList(), listOf(46000.5, "", true)), got[0].map { r -> r.map { (it as? Number)?.toDouble() ?: it } })
        assertEquals(emptyList<List<Any?>>(), got[1])
        same("/api/phone/read", """{"ranges":["'Fasts'!A:I","'My Water'!A:H"],"since":"2026-01-05"}""")
        ask(200 to """{"values":[[]]}""") { own.batchGet(listOf("'Plan'!A1:Z200")) }
        same("/api/phone/read", """{"ranges":["'Plan'!A1:Z200"],"since":null}""")
    }

    @Test
    fun savesByWhichLeads() {
        look("database")
        assertEquals("'Fasts'!A4:B4", ask(200 to """{"range":"'Fasts'!A4:B4"}""") { own.append("'Fasts'!A:I", listOf(listOf("2026-01-05 19:00", null))) })
        same("/api/phone/add", """{"leads":"database","range":"'Fasts'!A:I","values":[["2026-01-05 19:00",""]]}""")
        look()
        ask(200 to "{}") { own.update(listOf("'Fasts'!B4" to listOf(listOf<Any?>(5)))) }
        same("/api/phone/set", """{"leads":"sheet","data":[{"range":"'Fasts'!B4","values":[[5]]}]}""")
        ask(200 to "{}") { own.addTab("Sleep times") }
        same("/api/phone/tab", """{"leads":"sheet","name":"Sleep times"}""")
        assertEquals(listOf("Fasts", "Sleep times"), runBlocking { own.titles() })
        // Nothing to save.
        val before = asked.size
        ask { own.update(emptyList()) }
        assertEquals(before, asked.size)
    }

    @Test
    fun asksOnceMoreWhenAnAnswerIsLost() {
        look()
        ask(200 to LOST, 200 to """{"range":"'Fasts'!A4"}""") { own.append("'Fasts'!A:A", listOf(listOf<Any?>("x"))) }
        val ids = asked.drop(1).map { it.second.getString("id") }
        // With the same number, so it isn't saved twice. The next save has another one.
        assertEquals(1, ids.distinct().size)
        ask(200 to """{"range":"'Fasts'!A5"}""") { own.append("'Fasts'!A:A", listOf(listOf<Any?>("x"))) }
        assertNotEquals(ids[0], asked.last().second.getString("id"))
    }

    @Test
    fun tellsApartWhatGoesWrong() {
        val save: suspend () -> Unit = { own.addTab("Sleep times") }
        // Cloudflare sends a key that it doesn't know to its login page.
        for (status in listOf(302, 401, 403)) assertThrows(OwnSheet.NotLetIn::class.java) { ask(status to "<html>", what = save) }
        assertThrows(OwnSheet.ChangedPlaces::class.java) { ask(409 to """{"error":"leads","leads":"database"}""", what = save) }
        val no = assertThrows(HttpError::class.java) { ask(400 to """{"error":"bad_request","message":"Not there."}""", what = save) }
        assertEquals(listOf<Any?>(400, "Not there."), listOf(no.code, no.message))
        assertEquals(503, assertThrows(HttpError::class.java) { ask(503 to "busy", what = save) }.code)
        // Something else answers than the dashboard.
        assertEquals(502, assertThrows(HttpError::class.java) { ask(200 to "<html>", what = save) }.code)
        // None of these is asked again.
        assertEquals(7, asked.size)
    }
}
