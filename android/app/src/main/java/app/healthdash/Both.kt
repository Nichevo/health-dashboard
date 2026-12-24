package app.healthdash

import java.io.IOException

/**
 * Your sheet while that still leads, with your own database behind it: what goes
 * into cells of the sheet goes into the same cells there. When that doesn't work,
 * nothing is lost. The dashboard brings across whatever is missing, once a day.
 */
class Both(private val sheet: Cells, private val database: Cells) : Cells by sheet {
    private suspend fun behind(save: suspend () -> Unit) {
        try {
            save()
        } catch (e: OwnSheet.ChangedPlaces) {
            throw e
        } catch (e: IOException) {
            // Your sheet has it, and that's what counts.
        }
    }

    override suspend fun append(range: String, values: List<List<Any?>>): String {
        val at = sheet.append(range, values)
        val row = Sheets.rowOf(at)
        // Google leaves out the quotes around a tab's name when it can.
        if (row != null) behind { database.update(listOf(range.substringBeforeLast(':') + row to values)) }
        return at
    }

    override suspend fun update(updates: List<Pair<String, List<List<Any?>>>>) {
        sheet.update(updates)
        behind { database.update(updates) }
    }

    override suspend fun addTab(name: String) {
        sheet.addTab(name)
        behind { database.addTab(name) }
    }
}
