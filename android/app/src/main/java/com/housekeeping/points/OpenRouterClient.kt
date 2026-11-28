package com.housekeeping.points

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import kotlin.math.abs
import kotlin.math.roundToInt

object OpenRouterClient {
    private const val PREFS_NAME = "housekeeping_ai_prefs"
    private const val KEY_API_KEY = "openrouter_api_key"
    private const val ENDPOINT = "https://openrouter.ai/api/v1/chat/completions"

    private val ROOM_SPEC = listOf(
        "king_out" to "King-OUT",
        "king_linen" to "King-Linen Change",
        "twin_out" to "Twin-OUT",
        "twin_linen" to "Twin-Linen Change",
        "king_twin_eco" to "King/Twin Eco",
        "st_out" to "ST-Out",
        "st_linen" to "ST-Linen Change",
        "st_eco" to "ST-Eco",
        "exb" to "EXB"
    )

    fun hasApiKey(context: Context): Boolean {
        val key = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_API_KEY, "") ?: ""
        return key.trim().isNotEmpty()
    }

    fun setApiKey(context: Context, apiKey: String): Boolean {
        val trimmed = apiKey.trim()
        if (trimmed.isEmpty()) return false
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_API_KEY, trimmed)
            .apply()
        return true
    }

    fun clearApiKey(context: Context) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .remove(KEY_API_KEY)
            .apply()
    }

    private fun getApiKey(context: Context): String {
        return (context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_API_KEY, "") ?: "").trim()
    }

    private fun buildPrompt(fixNo: String): String {
        val roomLines = ROOM_SPEC.joinToString("\n") { (id, label) -> "- \"$id\": $label" }
        return """
            You are reading a photograph of a hotel housekeeping worksheet in Japan.
            The user's staff identifier is FIX No.: "$fixNo".

            Instructions:
            1. Locate the rows, section, or columns assigned to FIX No. "$fixNo" (if the sheet is solely for one worker or no FIX column exists, read all listed room counts on the sheet and mention that in notes).
            2. Count the rooms cleaned for each of the following 9 stable room IDs:
            $roomLines
            3. Pay special attention to half-room sharing markings such as "0.5", "1/2", "½", or two FIX numbers sharing one room (which equals 0.5 for this worker).
            4. Every room count MUST be a non-negative multiple of 0.5 (e.g., 0, 0.5, 1, 1.5, 2).
            5. Return ONLY a single valid JSON object matching this structure:
            {
              "fixNoFound": true,
              "counts": {
                "king_out": 0,
                "king_linen": 0,
                "twin_out": 0,
                "twin_linen": 0,
                "king_twin_eco": 0,
                "st_out": 0,
                "st_linen": 0,
                "st_eco": 0,
                "exb": 0
              },
              "notes": "Brief summary of what was detected or any uncertainty."
            }
        """.trimIndent()
    }

    private fun stripCodeFences(raw: String): String {
        val trimmed = raw.trim()
        val firstBrace = trimmed.indexOf('{')
        val lastBrace = trimmed.lastIndexOf('}')
        if (firstBrace != -1 && lastBrace > firstBrace) {
            return trimmed.substring(firstBrace, lastBrace + 1)
        }
        return trimmed
    }

    fun analyzeWorksheetPhoto(context: Context, payloadJson: String): JSONObject {
        val apiKey = getApiKey(context)
        if (apiKey.isEmpty()) {
            throw IllegalStateException("OpenRouter API key is not configured. Add it in Settings.")
        }

        val input = JSONObject(payloadJson)
        val imageBase64 = input.optString("imageBase64", "").trim()
        val mimeType = input.optString("mimeType", "image/jpeg").trim()
        val fixNo = input.optString("fixNo", "76").trim().ifEmpty { "76" }
        val model = input.optString("model", "openai/gpt-4o-mini").trim().ifEmpty { "openai/gpt-4o-mini" }

        if (imageBase64.isEmpty()) {
            throw IllegalArgumentException("Worksheet image data is required.")
        }

        val requestBody = JSONObject().apply {
            put("model", model)
            put("temperature", 0)
            put("response_format", JSONObject().put("type", "json_object"))
            val contentArray = JSONArray().apply {
                put(JSONObject().put("type", "text").put("text", buildPrompt(fixNo)))
                put(
                    JSONObject()
                        .put("type", "image_url")
                        .put("image_url", JSONObject().put("url", "data:$mimeType;base64,$imageBase64"))
                )
            }
            put(
                "messages",
                JSONArray().put(
                    JSONObject()
                        .put("role", "user")
                        .put("content", contentArray)
                )
            )
        }

        val conn = (URL(ENDPOINT).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 20000
            readTimeout = 35000
            doOutput = true
            setRequestProperty("Authorization", "Bearer $apiKey")
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("X-Title", "Housekeeping Points")
        }

        return try {
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                writer.write(requestBody.toString())
            }

            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val bodyText = stream?.let {
                BufferedReader(InputStreamReader(it, Charsets.UTF_8)).use { reader -> reader.readText() }
            } ?: ""

            if (code !in 200..299) {
                val msg = when (code) {
                    401, 403 -> "OpenRouter authentication failed. Check your API key in Settings."
                    429 -> "OpenRouter rate limit reached. Please try again shortly."
                    else -> "OpenRouter request failed with status $code."
                }
                throw IllegalStateException(msg)
            }

            val responseJson = JSONObject(bodyText)
            val choices = responseJson.optJSONArray("choices")
            val messageContent = choices
                ?.optJSONObject(0)
                ?.optJSONObject("message")
                ?.optString("content", "")
                ?: ""

            if (messageContent.isBlank()) {
                throw IllegalStateException("OpenRouter returned an empty response.")
            }

            val parsed = JSONObject(stripCodeFences(messageContent))
            val rawCounts = parsed.optJSONObject("counts")
                ?: throw IllegalStateException("AI response missing room counts.")

            val validatedCounts = JSONObject()
            for ((id, label) in ROOM_SPEC) {
                val num = if (rawCounts.has(id)) rawCounts.optDouble(id, Double.NaN) else 0.0
                if (num.isNaN() || num.isInfinite() || num < 0.0 || num > 999.0) {
                    throw IllegalStateException("AI returned an invalid count for $label.")
                }
                val doubled = num * 2.0
                val rounded = doubled.roundToInt()
                if (abs(doubled - rounded.toDouble()) > 1e-6) {
                    throw IllegalStateException("AI returned a non-0.5 multiple count for $label.")
                }
                if (rounded % 2 == 0) {
                    validatedCounts.put(id, rounded / 2)
                } else {
                    validatedCounts.put(id, rounded / 2.0)
                }
            }

            JSONObject().apply {
                put("model", model)
                put("fixNo", fixNo)
                put("fixNoFound", parsed.optBoolean("fixNoFound", false))
                put("counts", validatedCounts)
                put("notes", parsed.optString("notes", "").trim().take(400))
            }
        } finally {
            conn.disconnect()
        }
    }
}
