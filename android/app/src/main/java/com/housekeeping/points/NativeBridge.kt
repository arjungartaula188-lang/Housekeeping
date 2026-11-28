package com.housekeeping.points

import android.webkit.JavascriptInterface
import org.json.JSONObject
import java.util.concurrent.Executors

class NativeBridge(private val activity: MainActivity) {
    private val executor = Executors.newSingleThreadExecutor()

    @JavascriptInterface
    fun getPlatformInfo(): String {
        return JSONObject().apply {
            put("platform", "android")
            put("appVersion", "1.0.0")
        }.toString()
    }

    @JavascriptInterface
    fun hasOpenRouterApiKey(): Boolean {
        return OpenRouterClient.hasApiKey(activity.applicationContext)
    }

    @JavascriptInterface
    fun setOpenRouterApiKey(apiKey: String): Boolean {
        return OpenRouterClient.setApiKey(activity.applicationContext, apiKey)
    }

    @JavascriptInterface
    fun clearOpenRouterApiKey() {
        OpenRouterClient.clearApiKey(activity.applicationContext)
    }

    @JavascriptInterface
    fun pickWorksheetPhoto(requestId: String) {
        activity.launchWorksheetPhotoPicker(requestId)
    }

    @JavascriptInterface
    fun analyzeWorksheetPhoto(requestId: String, payloadJson: String) {
        executor.execute {
            val responseJson = try {
                val data = OpenRouterClient.analyzeWorksheetPhoto(activity.applicationContext, payloadJson)
                JSONObject().apply {
                    put("ok", true)
                    put("data", data)
                }.toString()
            } catch (err: Exception) {
                JSONObject().apply {
                    put("ok", false)
                    put("error", err.message ?: "Worksheet photo analysis failed.")
                }.toString()
            }
            activity.deliverNativeCallback("__hkOnNativePhotoResult", requestId, responseJson)
        }
    }

    @JavascriptInterface
    fun syncShiftSettings(shiftsJson: String): String {
        return try {
            ShiftScheduler.saveShiftConfigJson(activity.applicationContext, shiftsJson)
            ShiftScheduler.scheduleNextShift(activity.applicationContext)
            JSONObject().put("ok", true).toString()
        } catch (err: Exception) {
            JSONObject().apply {
                put("ok", false)
                put("error", err.message ?: "Failed to schedule shift alarm.")
            }.toString()
        }
    }

    @JavascriptInterface
    fun getNotificationStatus(): String {
        return ShiftScheduler.getStatusJson(activity.applicationContext)
    }

    @JavascriptInterface
    fun requestNotificationPermission() {
        activity.requestPostNotificationsPermission()
    }

    @JavascriptInterface
    fun openExactAlarmSettings() {
        activity.openExactAlarmSettingsScreen()
    }

    @JavascriptInterface
    fun exportCsvFile(requestId: String, filename: String, csvContent: String) {
        activity.launchCsvExportSaver(requestId, filename, csvContent)
    }

    @JavascriptInterface
    fun exportBinaryFile(requestId: String, filename: String, mimeType: String, base64Content: String) {
        activity.launchBinaryExportSaver(requestId, filename, base64Content)
    }

    @JavascriptInterface
    fun pickImportFile(requestId: String) {
        activity.launchSpreadsheetFilePicker(requestId)
    }
}
