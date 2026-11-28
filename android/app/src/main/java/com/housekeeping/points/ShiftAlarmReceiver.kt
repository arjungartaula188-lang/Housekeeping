package com.housekeeping.points

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import java.time.LocalDate

class ShiftAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val config = ShiftScheduler.loadShiftConfig(context)
        val todayJst = LocalDate.now(ShiftScheduler.TOKYO_ZONE)

        if (ShiftScheduler.isShiftDate(todayJst, config)) {
            NotificationHelper.showShiftNotification(context)
        }

        ShiftScheduler.scheduleNextShift(context, minDateExclusive = todayJst)
    }
}
