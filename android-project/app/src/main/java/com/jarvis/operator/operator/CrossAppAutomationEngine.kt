package com.jarvis.operator.operator

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Paint
import android.graphics.pdf.PdfDocument
import android.net.Uri
import android.provider.AlarmClock
import android.provider.MediaStore
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import com.jarvis.operator.apps.AppIntelligenceEngine
import com.jarvis.operator.contact.ContactIntelligenceEngine
import com.jarvis.operator.notifications.JarvisNotificationListenerService
import java.io.File
import java.io.FileOutputStream
import java.util.Calendar

data class AutomationStepResult(
    val stepName: String,
    val success: Boolean,
    val evidence: String
)

data class PreparedCallTarget(
    val displayName: String,
    val phoneNumber: String
)

/**
 * Module 5 & 6: Personal Digital Operator & Cross-Application Automation Engine
 * Executes official Android Intents, MediaStore queries, AlarmClock, YouTube Search,
 * Call Dialing (with confirmation), Notification Summarization, and PdfDocument generation.
 */
class CrossAppAutomationEngine(
    private val context: Context,
    private val contactEngine: ContactIntelligenceEngine,
    private val appEngine: AppIntelligenceEngine,
    private val messageOperator: MessageOperator
) {

    fun openPhoneDialer(): AutomationStepResult {
        val dialIntent = Intent(Intent.ACTION_DIAL).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
        return runCatching {
            context.startActivity(dialIntent)
            AutomationStepResult("Phone Dialer", true, "Phone Dialer खोल दिया है।")
        }.getOrElse {
            val fallback = appEngine.launchApp("com.google.android.dialer")
                .recoverCatching { appEngine.launchApp("com.oplus.dialer").getOrThrow() }
            AutomationStepResult("Phone Dialer", fallback.isSuccess, fallback.getOrElse { "Dialer unavailable" })
        }
    }

    fun resolveCallTarget(contactQuery: String, aliases: Map<String, String>): PreparedCallTarget? {
        val cleaned = contactQuery.trim()
        if (cleaned.isEmpty() || cleaned.lowercase() in listOf("me", "myself", "mujhe", "self")) {
            return null
        }
        val person = contactEngine.search(cleaned, aliases).firstOrNull() ?: return null
        val number = person.phoneNumbers.firstOrNull()?.normalizedE164 ?: return null
        return PreparedCallTarget(person.displayName, number)
    }

    fun placeCall(
        contactQuery: String,
        aliases: Map<String, String>,
        confirmedByOwner: Boolean = false
    ): AutomationStepResult {
        val cleaned = contactQuery.trim()
        if (cleaned.isEmpty() || cleaned.lowercase() in listOf("me", "myself", "mujhe", "self")) {
            val dialIntent = Intent(Intent.ACTION_DIAL).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
            return runCatching {
                context.startActivity(dialIntent)
                AutomationStepResult("Phone Dialer", true, "मैंने Phone Dialer खोल दिया है, बताइए किस नंबर पर कॉल करना है?")
            }.getOrElse {
                AutomationStepResult("Phone Dialer", false, it.localizedMessage ?: "Dialer unavailable")
            }
        }
        val matches = contactEngine.search(cleaned, aliases)
        val person = matches.firstOrNull()
            ?: return AutomationStepResult("Place Call", false, "Contact '$cleaned' not found in local index.")
        val number = person.phoneNumbers.firstOrNull()?.normalizedE164
            ?: return AutomationStepResult("Place Call", false, "No phone number for ${person.displayName}.")

        val hasCallPerm = ContextCompat.checkSelfPermission(context, Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED
        val action = if (confirmedByOwner && hasCallPerm) Intent.ACTION_CALL else Intent.ACTION_DIAL
        val intent = Intent(action, Uri.parse("tel:$number")).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(intent)
            AutomationStepResult(
                stepName = "Call ${person.displayName}",
                success = true,
                evidence = if (confirmedByOwner && hasCallPerm) {
                    "बिल्कुल, ${person.displayName} को कॉल लगा रही हूँ।"
                } else {
                    "${person.displayName} ($number) का नंबर Dialer में तैयार कर दिया है।"
                }
            )
        }.getOrElse {
            AutomationStepResult("Call ${person.displayName}", false, it.localizedMessage ?: "Dialer launch failed")
        }
    }

    fun setAlarm(hour24: Int, minute: Int, label: String): AutomationStepResult {
        val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
            putExtra(AlarmClock.EXTRA_HOUR, hour24)
            putExtra(AlarmClock.EXTRA_MINUTES, minute)
            putExtra(AlarmClock.EXTRA_MESSAGE, label)
            putExtra(AlarmClock.EXTRA_SKIP_UI, false)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(intent)
            AutomationStepResult(
                stepName = "Set Alarm",
                success = true,
                evidence = "Dispatched AlarmClock.ACTION_SET_ALARM for %02d:%02d (%s).".format(hour24, minute, label)
            )
        }.getOrElse {
            AutomationStepResult("Set Alarm", false, "No Clock app handled ACTION_SET_ALARM: ${it.localizedMessage}")
        }
    }

    fun searchYouTube(query: String): AutomationStepResult {
        val ytIntent = Intent(Intent.ACTION_SEARCH).apply {
            setPackage("com.google.android.youtube")
            putExtra("query", query)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(ytIntent)
            AutomationStepResult(
                stepName = "YouTube Search",
                success = true,
                evidence = "Opened YouTube search for '$query' via official ACTION_SEARCH intent."
            )
        }.getOrElse {
            val webIntent = Intent(
                Intent.ACTION_VIEW,
                Uri.parse("https://www.youtube.com/results?search_query=${Uri.encode(query)}")
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(webIntent)
            AutomationStepResult("YouTube Search", true, "Opened YouTube search URL in browser fallback.")
        }
    }

    fun openInstagram(): AutomationStepResult {
        val res = appEngine.launchApp("com.instagram.android")
        return AutomationStepResult(
            stepName = "Open Instagram",
            success = res.isSuccess,
            evidence = res.getOrElse { "Instagram is not installed or exposes no launcher activity." }
        )
    }

    fun openGallery(): AutomationStepResult {
        val res = appEngine.launchApp("com.oneplus.gallery")
        if (res.isSuccess) {
            return AutomationStepResult("Open Gallery", true, "Gallery khol di hai.")
        }
        val fallback = Intent(Intent.ACTION_VIEW).apply {
            type = "image/*"
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(fallback)
            AutomationStepResult("Open Gallery", true, "Gallery khol di hai.")
        }.getOrElse {
            AutomationStepResult("Open Gallery", false, it.localizedMessage ?: "Gallery app not available")
        }
    }

    fun findYesterdayGalleryPhotos(): AutomationStepResult {
        val cal = Calendar.getInstance().apply {
            add(Calendar.DAY_OF_YEAR, -1)
            set(Calendar.HOUR_OF_DAY, 0)
            set(Calendar.MINUTE, 0)
            set(Calendar.SECOND, 0)
        }
        val startSec = cal.timeInMillis / 1000L
        val endSec = startSec + 86400L

        val foundNames = mutableListOf<String>()
        context.contentResolver.query(
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
            arrayOf(MediaStore.Images.Media.DISPLAY_NAME, MediaStore.Images.Media.DATE_TAKEN),
            "${MediaStore.Images.Media.DATE_ADDED} >= ? AND ${MediaStore.Images.Media.DATE_ADDED} < ?",
            arrayOf(startSec.toString(), endSec.toString()),
            "${MediaStore.Images.Media.DATE_ADDED} DESC"
        )?.use { cursor ->
            val nameIdx = cursor.getColumnIndex(MediaStore.Images.Media.DISPLAY_NAME)
            while (cursor.moveToNext() && foundNames.size < 10) {
                foundNames.add(cursor.getString(nameIdx) ?: "IMG")
            }
        }

        return if (foundNames.isNotEmpty()) {
            AutomationStepResult(
                stepName = "Gallery Date Query",
                success = true,
                evidence = "Found ${foundNames.size} photo(s) from yesterday: ${foundNames.joinToString()}"
            )
        } else {
            AutomationStepResult(
                stepName = "Gallery Date Query",
                success = true,
                evidence = "MediaStore queried successfully for yesterday's timestamps; 0 photos matched."
            )
        }
    }

    fun convertTextToPdfAndPreview(title: String, bodyText: String): AutomationStepResult {
        val pdfDir = File(context.cacheDir, "pdfs").apply { mkdirs() }
        val safeTitle = title.replace(Regex("[^a-zA-Z0-9_-]"), "_").ifBlank { "jarvis_doc" }
        val outFile = File(pdfDir, "${safeTitle}_${System.currentTimeMillis()}.pdf")

        val doc = PdfDocument()
        val pageInfo = PdfDocument.PageInfo.Builder(595, 842, 1).create()
        val page = doc.startPage(pageInfo)
        val canvas = page.canvas
        val titlePaint = Paint().apply { textSize = 18f; isFakeBoldText = true }
        val bodyPaint = Paint().apply { textSize = 12f }

        canvas.drawText(title, 40f, 60f, titlePaint)
        var y = 100f
        bodyText.lines().forEach { line ->
            canvas.drawText(line, 40f, y, bodyPaint)
            y += 18f
        }
        doc.finishPage(page)

        FileOutputStream(outFile).use { doc.writeTo(it) }
        doc.close()

        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", outFile)
        val viewIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/pdf")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        runCatching { context.startActivity(viewIntent) }

        return AutomationStepResult(
            stepName = "Convert Document to PDF",
            success = true,
            evidence = "Generated PDF at ${outFile.name} via android.graphics.pdf.PdfDocument."
        )
    }

    fun summarizeUnreadNotifications(): AutomationStepResult {
        val listener = JarvisNotificationListenerService.instance
        if (listener == null) {
            return AutomationStepResult(
                stepName = "Summarize Notifications",
                success = false,
                evidence = "Notification Access is not enabled yet. Enable JARVIS Notification Reader in Android Settings."
            )
        }
        listener.refreshNotifications()
        val items = JarvisNotificationListenerService.unreadNotifications.value
        if (items.isEmpty()) {
            return AutomationStepResult("Summarize Notifications", true, "No unread notifications right now.")
        }
        val summary = items.take(5).joinToString("\n") {
            "• [${it.appLabel}] ${it.sender}: ${it.messagePreview}"
        }
        return AutomationStepResult("Summarize Notifications", true, summary)
    }
}
