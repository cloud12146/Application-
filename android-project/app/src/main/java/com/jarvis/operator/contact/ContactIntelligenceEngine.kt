package com.jarvis.operator.contact

import android.Manifest
import android.content.ContentResolver
import android.content.Context
import android.content.pm.PackageManager
import android.database.ContentObserver
import android.os.Handler
import android.os.Looper
import android.provider.ContactsContract
import androidx.core.content.ContextCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext

data class PhoneNumberEntry(
    val rawNumber: String,
    val normalizedE164: String,
    val label: String,
    val hasWhatsApp: Boolean = false
)

data class ContactPerson(
    val id: String,
    val displayName: String,
    val normalizedSearchKey: String,
    val phoneNumbers: List<PhoneNumberEntry>,
    val hasWhatsApp: Boolean,
    val duplicateCount: Int
)

data class ContactScanStats(
    val totalRawRows: Int = 0,
    val uniquePeople: Int = 0,
    val duplicatesMerged: Int = 0,
    val multiNumberContacts: Int = 0,
    val whatsappMatched: Int = 0,
    val lastSyncedAtMs: Long = 0L
)

/**
 * Module 1: Contact Intelligence Engine
 * - Requests/checks READ_CONTACTS permission
 * - Scans local ContactsContract without uploading full list externally
 * - Merges duplicate contacts and groups multiple phone numbers per person
 * - Matches WhatsApp contacts via ContactsContract.Data MIME type
 * - Supports bilingual Hindi (Devanagari + Romanized Hinglish) & English search
 * - Auto-refreshes via ContentObserver when Android contacts change
 */
class ContactIntelligenceEngine(private val context: Context) {

    private val _contacts = MutableStateFlow<List<ContactPerson>>(emptyList())
    val contacts: StateFlow<List<ContactPerson>> = _contacts.asStateFlow()

    private val _stats = MutableStateFlow(ContactScanStats())
    val stats: StateFlow<ContactScanStats> = _stats.asStateFlow()

    private var observer: ContentObserver? = null

    fun hasContactsPermission(): Boolean {
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.READ_CONTACTS
        ) == PackageManager.PERMISSION_GRANTED
    }

    fun registerChangeObserver(onChanged: () -> Unit) {
        if (observer != null || !hasContactsPermission()) return
        val contentObserver = object : ContentObserver(Handler(Looper.getMainLooper())) {
            override fun onChange(selfChange: Boolean) {
                super.onChange(selfChange)
                onChanged()
            }
        }
        context.contentResolver.registerContentObserver(
            ContactsContract.Contacts.CONTENT_URI,
            true,
            contentObserver
        )
        observer = contentObserver
    }

    fun unregisterObserver() {
        observer?.let {
            context.contentResolver.unregisterContentObserver(it)
        }
        observer = null
    }

    suspend fun scanAndIndex(): List<ContactPerson> = withContext(Dispatchers.IO) {
        if (!hasContactsPermission()) return@withContext emptyList()

        val resolver = context.contentResolver
        val whatsappNumbers = fetchWhatsAppRegisteredNumbers(resolver)

        val projection = arrayOf(
            ContactsContract.CommonDataKinds.Phone.CONTACT_ID,
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME_PRIMARY,
            ContactsContract.CommonDataKinds.Phone.NUMBER,
            ContactsContract.CommonDataKinds.Phone.TYPE
        )

        var rawRowCount = 0
        val groupedByKey = linkedMapOf<String, MutableList<Pair<String, PhoneNumberEntry>>>()

        resolver.query(
            ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
            projection,
            null,
            null,
            "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME_PRIMARY} ASC"
        )?.use { cursor ->
            val idIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.CONTACT_ID)
            val nameIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME_PRIMARY)
            val numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)
            val typeIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.TYPE)

            while (cursor.moveToNext()) {
                rawRowCount++
                val contactId = cursor.getString(idIdx) ?: continue
                val displayName = cursor.getString(nameIdx)?.trim().orEmpty()
                val rawNum = cursor.getString(numIdx)?.trim().orEmpty()
                if (displayName.isEmpty() || rawNum.isEmpty()) continue

                val typeInt = if (typeIdx >= 0) cursor.getInt(typeIdx) else ContactsContract.CommonDataKinds.Phone.TYPE_MOBILE
                val typeLabel = ContactsContract.CommonDataKinds.Phone.getTypeLabel(
                    context.resources,
                    typeInt,
                    "Mobile"
                ).toString()

                val normalizedNum = normalizeIndianPhone(rawNum)
                val hasWa = whatsappNumbers.contains(normalizedNum) || whatsappNumbers.contains(rawNum.filter { it.isDigit() }.takeLast(10))

                // Cluster duplicates by normalized display name so duplicate phonebook entries merge cleanly
                val clusterKey = normalizeForSearch(displayName)
                val list = groupedByKey.getOrPut(clusterKey) { mutableListOf() }
                list.add(
                    contactId to PhoneNumberEntry(
                        rawNumber = rawNum,
                        normalizedE164 = normalizedNum,
                        label = typeLabel,
                        hasWhatsApp = hasWa
                    )
                )
            }
        }

        var duplicatesMerged = 0
        val indexed = groupedByKey.entries.map { (searchKey, entries) ->
            val distinctContactIds = entries.map { it.first }.distinct()
            if (distinctContactIds.size > 1) {
                duplicatesMerged += (distinctContactIds.size - 1)
            }

            // Deduplicate identical normalized numbers under the same person
            val mergedPhones = entries
                .map { it.second }
                .groupBy { it.normalizedE164 }
                .values
                .map { sameNumGroup ->
                    sameNumGroup.first().copy(hasWhatsApp = sameNumGroup.any { it.hasWhatsApp })
                }

            val firstName = resolverNameForCluster(context.contentResolver, distinctContactIds.first()) ?: searchKey
            ContactPerson(
                id = distinctContactIds.first(),
                displayName = firstName,
                normalizedSearchKey = searchKey,
                phoneNumbers = mergedPhones,
                hasWhatsApp = mergedPhones.any { it.hasWhatsApp },
                duplicateCount = distinctContactIds.size
            )
        }

        _contacts.value = indexed
        _stats.value = ContactScanStats(
            totalRawRows = rawRowCount,
            uniquePeople = indexed.size,
            duplicatesMerged = duplicatesMerged,
            multiNumberContacts = indexed.count { it.phoneNumbers.size > 1 },
            whatsappMatched = indexed.count { it.hasWhatsApp },
            lastSyncedAtMs = System.currentTimeMillis()
        )
        indexed
    }

    private fun resolverNameForCluster(resolver: ContentResolver, contactId: String): String? {
        resolver.query(
            ContactsContract.Contacts.CONTENT_URI,
            arrayOf(ContactsContract.Contacts.DISPLAY_NAME_PRIMARY),
            "${ContactsContract.Contacts._ID} = ?",
            arrayOf(contactId),
            null
        )?.use { c ->
            if (c.moveToFirst()) return c.getString(0)
        }
        return null
    }

    private fun fetchWhatsAppRegisteredNumbers(resolver: ContentResolver): Set<String> {
        val result = mutableSetOf<String>()
        resolver.query(
            ContactsContract.Data.CONTENT_URI,
            arrayOf(ContactsContract.Data.DATA1, ContactsContract.Data.DATA3),
            "${ContactsContract.Data.MIMETYPE} = ?",
            arrayOf("vnd.android.cursor.item/vnd.whatsapp.profile"),
            null
        )?.use { cursor ->
            val d1 = cursor.getColumnIndex(ContactsContract.Data.DATA1)
            while (cursor.moveToNext()) {
                val jid = cursor.getString(d1) ?: continue
                val digits = jid.substringBefore("@").filter { it.isDigit() }
                if (digits.length >= 10) {
                    result.add(digits.takeLast(10))
                    result.add(normalizeIndianPhone(digits))
                }
            }
        }
        return result
    }

    /**
     * Supports English, Hinglish, and Hindi Devanagari search (e.g., "राहुल" -> "rahul", "मम्मी" -> "mummy")
     */
    fun search(query: String, aliases: Map<String, String> = emptyMap()): List<ContactPerson> {
        val trimmed = query.trim()
        if (trimmed.isEmpty()) return _contacts.value

        val aliasResolved = aliases.entries.firstOrNull {
            it.key.equals(trimmed, ignoreCase = true) ||
                normalizeForSearch(it.key) == normalizeForSearch(trimmed)
        }?.value

        val effectiveQuery = normalizeForSearch(aliasResolved ?: trimmed)
        return _contacts.value
            .map { contact ->
                val score = similarityScore(effectiveQuery, contact)
                contact to score
            }
            .filter { it.second > 0.35 }
            .sortedByDescending { it.second }
            .map { it.first }
    }

    private fun similarityScore(normalizedQuery: String, person: ContactPerson): Double {
        val target = person.normalizedSearchKey
        if (target == normalizedQuery) return 1.0
        if (target.startsWith(normalizedQuery)) return 0.92
        if (target.contains(normalizedQuery)) return 0.85

        // Consonant-skeleton fallback for Hindi Devanagari schwa omission (e.g., "सोनम" -> "sonm" vs "sonam")
        val qSkel = normalizedQuery.filter { it !in setOf('a', 'e', 'i', 'o', 'u') }
        val tSkel = target.filter { it !in setOf('a', 'e', 'i', 'o', 'u') }
        if (qSkel.length >= 3 && (tSkel == qSkel || tSkel.startsWith(qSkel))) return 0.82

        val numberMatch = person.phoneNumbers.any {
            it.normalizedE164.contains(normalizedQuery) || it.rawNumber.contains(normalizedQuery)
        }
        if (numberMatch) return 0.90

        // Common Hindi kinship aliases
        val kinshipMap = mapOf(
            "mummy" to listOf("maa", "mom", "mother", "ammi", "ma"),
            "papa" to listOf("dad", "father", "pita", "abba"),
            "bhai" to listOf("brother", "bhaiya"),
            "didi" to listOf("sister", "behen")
        )
        kinshipMap[normalizedQuery]?.forEach { synonym ->
            if (target.contains(synonym)) return 0.78
        }
        return 0.0
    }

    companion object {
        fun normalizeIndianPhone(raw: String): String {
            val digits = raw.filter { it.isDigit() }
            return when {
                digits.length == 10 -> "+91$digits"
                digits.length == 12 && digits.startsWith("91") -> "+$digits"
                raw.startsWith("+") -> "+$digits"
                else -> digits
            }
        }

        /**
         * Transliterates common Devanagari characters to Latin phonetics so Hindi voice
         * transcripts ("सोनम", "राहुल", "मम्मी") match English-saved phone contacts.
         */
        fun normalizeForSearch(input: String): String {
            val sb = StringBuilder()
            for (ch in input.lowercase()) {
                when (ch) {
                    in 'a'..'z', in '0'..'9' -> sb.append(ch)
                    ' ' -> if (sb.isNotEmpty() && sb.last() != ' ') sb.append(' ')
                    else -> sb.append(devanagariToLatin(ch))
                }
            }
            return sb.toString().trim()
        }

        private fun devanagariToLatin(ch: Char): String = when (ch) {
            'अ' -> "a"; 'आ', 'ा' -> "a"; 'इ', 'ि' -> "i"; 'ई', 'ी' -> "ee"
            'उ', 'ु' -> "u"; 'ऊ', 'ू' -> "oo"; 'ए', 'े' -> "e"; 'ऐ', 'ै' -> "ai"
            'ओ', 'ो' -> "o"; 'औ', 'ौ' -> "au"; 'ं', 'ँ' -> "n"
            'क' -> "k"; 'ख' -> "kh"; 'ग' -> "g"; 'घ' -> "gh"
            'च' -> "ch"; 'छ' -> "chh"; 'ज' -> "j"; 'झ' -> "jh"
            'ट', 'त' -> "t"; 'ठ', 'थ' -> "th"; 'ड', 'द' -> "d"; 'ढ', 'ध' -> "dh"
            'ण', 'न' -> "n"; 'प' -> "p"; 'फ' -> "ph"; 'ब' -> "b"; 'भ' -> "bh"
            'म' -> "m"; 'य' -> "y"; 'र' -> "r"; 'ल' -> "l"; 'व' -> "v"
            'श', 'ष' -> "sh"; 'स' -> "s"; 'ह' -> "h"; '्' -> ""
            else -> ""
        }
    }
}
