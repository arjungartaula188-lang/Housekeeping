package com.housekeeping.points

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Base64
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private var pendingPhotoRequestId: String? = null
    private var pendingCsvRequestId: String? = null
    private var pendingCsvContent: String? = null
    private var pendingBinaryRequestId: String? = null
    private var pendingBinaryBase64: String? = null
    private var pendingImportRequestId: String? = null
    private var pendingOpenTab: String? = null
    private val ioExecutor = Executors.newSingleThreadExecutor()

    private val photoPickerLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val reqId = pendingPhotoRequestId ?: return@registerForActivityResult
            pendingPhotoRequestId = null

            if (result.resultCode != Activity.RESULT_OK || result.data?.data == null) {
                val cancelledJson = JSONObject().put("cancelled", true).toString()
                deliverNativeCallback("__hkOnNativePhotoPicked", reqId, cancelledJson)
                return@registerForActivityResult
            }

            val uri = result.data!!.data!!
            ioExecutor.execute {
                val responseJson = try {
                    val dataUrl = readAndCompressImageUri(uri)
                    JSONObject().apply {
                        put("ok", true)
                        put("dataUrl", dataUrl)
                        put("mimeType", "image/jpeg")
                    }.toString()
                } catch (err: Exception) {
                    JSONObject().apply {
                        put("ok", false)
                        put("error", err.message ?: "Failed to read selected photo.")
                    }.toString()
                }
                deliverNativeCallback("__hkOnNativePhotoPicked", reqId, responseJson)
            }
        }

    private val csvCreateDocumentLauncher =
        registerForActivityResult(ActivityResultContracts.CreateDocument("text/csv")) { uri ->
            val reqId = pendingCsvRequestId ?: return@registerForActivityResult
            val content = pendingCsvContent ?: ""
            pendingCsvRequestId = null
            pendingCsvContent = null

            if (uri == null) {
                val cancelledJson = JSONObject().put("cancelled", true).toString()
                deliverNativeCallback("__hkOnNativeCsvExported", reqId, cancelledJson)
                return@registerForActivityResult
            }

            ioExecutor.execute {
                val responseJson = try {
                    contentResolver.openOutputStream(uri)?.use { stream ->
                        stream.write(content.toByteArray(Charsets.UTF_8))
                        stream.flush()
                    } ?: throw IllegalStateException("Could not open destination file for writing.")
                    JSONObject().put("ok", true).toString()
                } catch (err: Exception) {
                    JSONObject().apply {
                        put("ok", false)
                        put("error", err.message ?: "Failed to write CSV file.")
                    }.toString()
                }
                deliverNativeCallback("__hkOnNativeCsvExported", reqId, responseJson)
            }
        }

    private val binaryCreateDocumentLauncher =
        registerForActivityResult(
            ActivityResultContracts.CreateDocument("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
        ) { uri ->
            val reqId = pendingBinaryRequestId ?: return@registerForActivityResult
            val base64Content = pendingBinaryBase64 ?: ""
            pendingBinaryRequestId = null
            pendingBinaryBase64 = null

            if (uri == null) {
                val cancelledJson = JSONObject().put("cancelled", true).toString()
                deliverNativeCallback("__hkOnNativeBinaryExported", reqId, cancelledJson)
                return@registerForActivityResult
            }

            ioExecutor.execute {
                val responseJson = try {
                    val bytes = Base64.decode(base64Content, Base64.DEFAULT)
                    contentResolver.openOutputStream(uri)?.use { stream ->
                        stream.write(bytes)
                        stream.flush()
                    } ?: throw IllegalStateException("Could not open destination file for writing.")
                    JSONObject().put("ok", true).toString()
                } catch (err: Exception) {
                    JSONObject().apply {
                        put("ok", false)
                        put("error", err.message ?: "Failed to write Excel file.")
                    }.toString()
                }
                deliverNativeCallback("__hkOnNativeBinaryExported", reqId, responseJson)
            }
        }

    private val spreadsheetPickerLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val reqId = pendingImportRequestId ?: return@registerForActivityResult
            pendingImportRequestId = null

            if (result.resultCode != Activity.RESULT_OK || result.data?.data == null) {
                val cancelledJson = JSONObject().put("cancelled", true).toString()
                deliverNativeCallback("__hkOnNativeImportFilePicked", reqId, cancelledJson)
                return@registerForActivityResult
            }

            val uri = result.data!!.data!!
            ioExecutor.execute {
                val responseJson = try {
                    var fileName = "import.xlsx"
                    contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                        if (cursor.moveToFirst()) {
                            val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                            if (nameIdx >= 0) {
                                val candidate = cursor.getString(nameIdx)
                                if (!candidate.isNullOrBlank()) {
                                    fileName = candidate
                                }
                            }
                        }
                    }
                    val mimeType = contentResolver.getType(uri) ?: ""
                    val maxBytes = 5 * 1024 * 1024
                    val bytes = contentResolver.openInputStream(uri)?.use { stream ->
                        val buffer = ByteArrayOutputStream()
                        val chunk = ByteArray(8192)
                        var total = 0
                        while (true) {
                            val read = stream.read(chunk)
                            if (read <= 0) break
                            total += read
                            if (total > maxBytes) {
                                throw IllegalStateException("Selected file exceeds 5 MB limit.")
                            }
                            buffer.write(chunk, 0, read)
                        }
                        buffer.toByteArray()
                    } ?: throw IllegalStateException("Could not open selected file.")

                    val encoded = Base64.encodeToString(bytes, Base64.NO_WRAP)
                    JSONObject().apply {
                        put("ok", true)
                        put("fileName", fileName)
                        put("mimeType", mimeType)
                        put("base64", encoded)
                    }.toString()
                } catch (err: Exception) {
                    JSONObject().apply {
                        put("ok", false)
                        put("error", err.message ?: "Failed to read spreadsheet file.")
                    }.toString()
                }
                deliverNativeCallback("__hkOnNativeImportFilePicked", reqId, responseJson)
            }
        }

    private val notificationPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) {
            notifyResumeToWeb()
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        NotificationHelper.ensureChannel(applicationContext)
        pendingOpenTab = intent?.getStringExtra(NotificationHelper.EXTRA_OPEN_TAB)

        webView = WebView(this)
        setContentView(webView)

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            cacheMode = WebSettings.LOAD_DEFAULT
        }

        webView.addJavascriptInterface(NativeBridge(this), "HousekeepingNative")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest
            ): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                if (pendingOpenTab == "daily") {
                    pendingOpenTab = null
                    runOnUiThread {
                        webView.evaluateJavascript("window.__hkOpenDailyEntry && window.__hkOpenDailyEntry();", null)
                    }
                }
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })

        val initialTabQuery = if (pendingOpenTab == "daily") "?tab=daily" else ""
        webView.loadUrl("https://appassets.androidplatform.net/assets/www/index.html$initialTabQuery")
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (intent.getStringExtra(NotificationHelper.EXTRA_OPEN_TAB) == "daily") {
            webView.evaluateJavascript("window.__hkOpenDailyEntry && window.__hkOpenDailyEntry();", null)
        }
    }

    override fun onResume() {
        super.onResume()
        notifyResumeToWeb()
    }

    private fun notifyResumeToWeb() {
        if (::webView.isInitialized) {
            runOnUiThread {
                webView.evaluateJavascript("window.__hkOnAndroidResume && window.__hkOnAndroidResume();", null)
            }
        }
    }

    fun launchWorksheetPhotoPicker(requestId: String) {
        runOnUiThread {
            pendingPhotoRequestId = requestId
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "image/*"
            }
            photoPickerLauncher.launch(intent)
        }
    }

    fun requestPostNotificationsPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            runOnUiThread {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }

    fun openExactAlarmSettingsScreen() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            runOnUiThread {
                val intent = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM).apply {
                    data = Uri.parse("package:$packageName")
                }
                startActivity(intent)
            }
        }
    }

    fun launchCsvExportSaver(requestId: String, filename: String, csvContent: String) {
        runOnUiThread {
            pendingCsvRequestId = requestId
            pendingCsvContent = csvContent
            val safeName = filename.trim().ifEmpty { "housekeeping-points.csv" }
            csvCreateDocumentLauncher.launch(safeName)
        }
    }

    fun launchBinaryExportSaver(requestId: String, filename: String, base64Content: String) {
        runOnUiThread {
            pendingBinaryRequestId = requestId
            pendingBinaryBase64 = base64Content
            val safeName = filename.trim().ifEmpty { "housekeeping-sample-template.xlsx" }
            binaryCreateDocumentLauncher.launch(safeName)
        }
    }

    fun launchSpreadsheetFilePicker(requestId: String) {
        runOnUiThread {
            pendingImportRequestId = requestId
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "*/*"
                putExtra(
                    Intent.EXTRA_MIME_TYPES,
                    arrayOf(
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        "text/csv",
                        "text/comma-separated-values",
                        "application/csv"
                    )
                )
            }
            spreadsheetPickerLauncher.launch(intent)
        }
    }

    fun deliverNativeCallback(fnName: String, requestId: String, jsonPayload: String) {
        val quotedReqId = JSONObject.quote(requestId)
        val quotedJson = JSONObject.quote(jsonPayload)
        runOnUiThread {
            if (::webView.isInitialized) {
                webView.evaluateJavascript(
                    "window.$fnName && window.$fnName($quotedReqId, $quotedJson);",
                    null
                )
            }
        }
    }

    private fun readAndCompressImageUri(uri: Uri): String {
        val boundsOpts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        contentResolver.openInputStream(uri)?.use { stream ->
            BitmapFactory.decodeStream(stream, null, boundsOpts)
        } ?: throw IllegalStateException("Could not open selected image.")

        val maxDim = 1600
        var sampleSize = 1
        while (boundsOpts.outWidth / sampleSize > maxDim * 2 || boundsOpts.outHeight / sampleSize > maxDim * 2) {
            sampleSize *= 2
        }

        val decodeOpts = BitmapFactory.Options().apply { inSampleSize = sampleSize }
        val decoded = contentResolver.openInputStream(uri)?.use { stream ->
            BitmapFactory.decodeStream(stream, null, decodeOpts)
        } ?: throw IllegalStateException("Could not decode selected image.")

        val scale = minOf(
            1.0f,
            maxDim.toFloat() / maxOf(1, decoded.width),
            maxDim.toFloat() / maxOf(1, decoded.height)
        )

        val finalBitmap = if (scale < 1.0f) {
            val targetW = maxOf(1, (decoded.width * scale).toInt())
            val targetH = maxOf(1, (decoded.height * scale).toInt())
            Bitmap.createScaledBitmap(decoded, targetW, targetH, true).also {
                if (it != decoded) decoded.recycle()
            }
        } else {
            decoded
        }

        val output = ByteArrayOutputStream()
        finalBitmap.compress(Bitmap.CompressFormat.JPEG, 85, output)
        finalBitmap.recycle()

        val base64 = Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP)
        return "data:image/jpeg;base64,$base64"
    }
}
