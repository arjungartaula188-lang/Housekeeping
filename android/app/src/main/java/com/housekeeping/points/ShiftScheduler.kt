package com.housekeeping.points

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter

data class ShiftConfig(
    val weekdays: Set<Int>,
    val extraDates: Set<LocalDate>,
    val notificationTime: LocalTime
)

data class ScheduledShiftInfo(
    val date: LocalDate,
    val time: LocalTime,
    val triggerAtMillis: Long
)

object ShiftScheduler {
    val TOKYO_ZONE: ZoneId = ZoneId.of("Asia/Tokyo")
    private const val PREFS_NAME = "housekeeping_shift_prefs"
    private const val KEY_SHIFTS_JSON = "shifts_json"
    private const val KEY_NEXT_DATE = "next_shift_date"
    private const val KEY_NEXT_TIME = "next_shift_time"
    private const val ALARM_REQUEST_CODE = 7610

    private val DATE_FORMAT: DateTimeFormatter = DateTimeFormatter.ISO_LOCAL_DATE
    private val TIME_FORMAT: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

    fun saveShiftConfigJson(context: Context, rawJson: String): ShiftConfig {
        val parsed = parseShiftConfigJson(rawJson)
        val normalizedJson = serializeShiftConfig(parsed)
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_SHIFTS_JSON, normalizedJson)
            .apply()
        return parsed
    }

    fun loadShiftConfig(context: Context): ShiftConfig {
        val raw = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_SHIFTS_JSON, null)
        if (raw.isNullOrBlank()) {
            return ShiftConfig(emptySet(), emptySet(), LocalTime.of(18, 0))
        }
        return try {
            parseShiftConfigJson(raw)
        } catch (_: Exception) {
            ShiftConfig(emptySet(), emptySet(), LocalTime.of(18, 0))
        }
    }

    fun parseShiftConfigJson(rawJson: String): ShiftConfig {
        val obj = JSONObject(rawJson)

        val weekdays = mutableSetOf<Int>()
        val rawWeekdays = obj.optJSONArray("weekdays") ?: JSONArray()
        for (i in 0 until rawWeekdays.length()) {
            val wd = rawWeekdays.optInt(i, -1)
            if (wd in 0..6) {
                weekdays.add(wd)
            }
        }

        val extraDates = mutableSetOf<LocalDate>()
        val rawExtras = obj.optJSONArray("extraDates") ?: JSONArray()
        for (i in 0 until rawExtras.length()) {
            val dateStr = rawExtras.optString(i, "").trim()
            if (dateStr.isNotEmpty()) {
                try {
                    extraDates.add(LocalDate.parse(dateStr, DATE_FORMAT))
                } catch (_: Exception) {
                    // Ignore malformed date entry
                }
            }
        }

        val timeStr = obj.optString("notificationTime", "18:00").trim()
        val time = try {
            LocalTime.parse(timeStr, TIME_FORMAT)
        } catch (_: Exception) {
            LocalTime.of(18, 0)
        }

        return ShiftConfig(weekdays = weekdays, extraDates = extraDates, notificationTime = time)
    }

    private fun serializeShiftConfig(config: ShiftConfig): String {
        val obj = JSONObject()
        val wdArray = JSONArray()
        config.weekdays.sorted().forEach { wdArray.put(it) }
        val extraArray = JSONArray()
        config.extraDates.sorted().forEach { extraArray.put(it.format(DATE_FORMAT)) }
        obj.put("weekdays", wdArray)
        obj.put("extraDates", extraArray)
        obj.put("notificationTime", config.notificationTime.format(TIME_FORMAT))
        obj.put("timezone", "Asia/Tokyo")
        return obj.toString()
    }

    fun isShiftDate(date: LocalDate, config: ShiftConfig): Boolean {
        val jsWeekday = date.dayOfWeek.value % 7
        return config.weekdays.contains(jsWeekday) || config.extraDates.contains(date)
    }

    fun findNextOccurrence(
        config: ShiftConfig,
        nowJst: ZonedDateTime = ZonedDateTime.now(TOKYO_ZONE),
        minDateExclusive: LocalDate? = null
    ): ScheduledShiftInfo? {
        if (config.weekdays.isEmpty() && config.extraDates.isEmpty()) {
            return null
        }

        val today = nowJst.toLocalDate()
        val startDate = when {
            minDateExclusive != null -> minDateExclusive.plusDays(1)
            nowJst.toLocalTime().isBefore(config.notificationTime) -> today
            else -> today.plusDays(1)
        }

        for (offset in 0..400L) {
            val candidate = startDate.plusDays(offset)
            if (isShiftDate(candidate, config)) {
                val triggerZdt = ZonedDateTime.of(candidate, config.notificationTime, TOKYO_ZONE)
                return ScheduledShiftInfo(
                    date = candidate,
                    time = config.notificationTime,
                    triggerAtMillis = triggerZdt.toInstant().toEpochMilli()
                )
            }
        }

        val farFutureExtra = config.extraDates
            .filter { !it.isBefore(startDate) }
            .minOrNull() ?: return null

        val triggerZdt = ZonedDateTime.of(farFutureExtra, config.notificationTime, TOKYO_ZONE)
        return ScheduledShiftInfo(
            date = farFutureExtra,
            time = config.notificationTime,
            triggerAtMillis = triggerZdt.toInstant().toEpochMilli()
        )
    }

    fun canScheduleExactAlarms(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return true
        }
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        return alarmManager.canScheduleExactAlarms()
    }

    private fun buildAlarmPendingIntent(context: Context): PendingIntent {
        val intent = Intent(context, ShiftAlarmReceiver::class.java)
        return PendingIntent.getBroadcast(
            context,
            ALARM_REQUEST_CODE,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    fun scheduleNextShift(
        context: Context,
        minDateExclusive: LocalDate? = null
    ): ScheduledShiftInfo? {
        val config = loadShiftConfig(context)
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pendingIntent = buildAlarmPendingIntent(context)
        alarmManager.cancel(pendingIntent)

        val next = findNextOccurrence(
            config = config,
            nowJst = ZonedDateTime.now(TOKYO_ZONE),
            minDateExclusive = minDateExclusive
        )

        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
        if (next == null) {
            prefs.remove(KEY_NEXT_DATE).remove(KEY_NEXT_TIME).apply()
            return null
        }

        if (canScheduleExactAlarms(context)) {
            alarmManager.setExactAndAllowWhileIdle(
                AlarmManager.RTC_WAKEUP,
                next.triggerAtMillis,
                pendingIntent
            )
        } else {
            alarmManager.setAndAllowWhileIdle(
                AlarmManager.RTC_WAKEUP,
                next.triggerAtMillis,
                pendingIntent
            )
        }

        prefs
            .putString(KEY_NEXT_DATE, next.date.format(DATE_FORMAT))
            .putString(KEY_NEXT_TIME, next.time.format(TIME_FORMAT))
            .apply()

        return next
    }

    fun getStatusJson(context: Context): String {
        val config = loadShiftConfig(context)
        val next = findNextOccurrence(config, ZonedDateTime.now(TOKYO_ZONE))
        val obj = JSONObject()
        obj.put("permissionGranted", NotificationHelper.isPermissionGranted(context))
        obj.put("exactAlarmAllowed", canScheduleExactAlarms(context))
        obj.put("nextShiftDate", next?.date?.format(DATE_FORMAT) ?: JSONObject.NULL)
        obj.put("nextShiftTime", next?.time?.format(TIME_FORMAT) ?: JSONObject.NULL)
        return obj.toString()
    }
}
