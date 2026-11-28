package com.sspl.screentime

import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.os.Build
import android.os.Process
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.temporal.ChronoUnit

val IST: ZoneId = ZoneId.of("Asia/Kolkata")

/** Work-hours window sent by the company server. */
class Cfg(val start: String, val end: String, val days: Set<Int>) {
    companion object {
        fun parse(s: String?): Cfg {
            return try {
                val o = JSONObject(s ?: "")
                val a = o.getJSONArray("days")
                val d = HashSet<Int>()
                for (i in 0 until a.length()) d.add(a.getInt(i))
                Cfg(o.getString("start"), o.getString("end"), d)
            } catch (e: Exception) {
                Cfg("09:30", "19:00", setOf(1, 2, 3, 4, 5, 6))
            }
        }
    }
}

/** One day's numbers. Only minutes inside the work-hours window are ever included. */
class Day(val date: String, val workMin: Int, val screenOns: Int, val cats: Map<String, Int>, val byHour: IntArray) {
    fun toJson(): JSONObject {
        val c = JSONObject()
        for ((k, v) in cats) c.put(k, v)
        val h = JSONArray()
        for (x in byHour) h.put(x)
        return JSONObject().put("date", date).put("workMin", workMin).put("screenOns", screenOns).put("cats", c).put("byHour", h)
    }
}

object Collector {
    private val OVERRIDE = mapOf(
        "com.whatsapp" to "Messaging", "com.whatsapp.w4b" to "Messaging", "org.telegram.messenger" to "Messaging",
        "com.google.android.apps.messaging" to "Messaging", "com.instagram.android" to "Social", "com.facebook.katana" to "Social",
        "com.snapchat.android" to "Social", "com.twitter.android" to "Social", "in.mohalla.sharechat" to "Social",
        "com.google.android.youtube" to "Video", "com.zhiliaoapp.musically" to "Video"
    )

    @Suppress("DEPRECATION")
    fun hasAccess(ctx: Context): Boolean {
        val ops = ctx.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
        val mode = if (Build.VERSION.SDK_INT >= 29)
            ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), ctx.packageName)
        else
            ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), ctx.packageName)
        return mode == AppOpsManager.MODE_ALLOWED
    }

    private fun category(ctx: Context, pkg: String): String {
        OVERRIDE[pkg]?.let { return it }
        return try {
            when (ctx.packageManager.getApplicationInfo(pkg, 0).category) {
                ApplicationInfo.CATEGORY_SOCIAL -> "Social"
                ApplicationInfo.CATEGORY_GAME -> "Games"
                ApplicationInfo.CATEGORY_VIDEO -> "Video"
                ApplicationInfo.CATEGORY_AUDIO -> "Music"
                ApplicationInfo.CATEGORY_IMAGE -> "Photos"
                ApplicationInfo.CATEGORY_NEWS -> "News"
                ApplicationInfo.CATEGORY_PRODUCTIVITY -> "Productivity"
                ApplicationInfo.CATEGORY_MAPS -> "Maps"
                else -> "Other"
            }
        } catch (e: Exception) {
            "Other"
        }
    }

    private fun skipPackages(ctx: Context): Set<String> {
        val s = hashSetOf(ctx.packageName, "com.android.systemui", "android")
        try {
            val home = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
            for (r in ctx.packageManager.queryIntentActivities(home, 0)) s.add(r.activityInfo.packageName)
        } catch (e: Exception) { /* ignore */ }
        return s
    }

    private fun addHours(h: LongArray, a: Long, b: Long) {
        var t = a
        while (t < b) {
            val zt = Instant.ofEpochMilli(t).atZone(IST)
            val next = zt.truncatedTo(ChronoUnit.HOURS).plusHours(1).toInstant().toEpochMilli()
            val end = minOf(next, b)
            h[zt.hour] += end - t
            t = end
        }
    }

    /** Returns null when the date is not a working day, or the work window has not started yet. */
    fun collect(ctx: Context, date: LocalDate, cfg: Cfg): Day? {
        if (date.dayOfWeek.value !in cfg.days) return null
        val winStart = date.atTime(LocalTime.parse(cfg.start)).atZone(IST).toInstant().toEpochMilli()
        val winEndFull = date.atTime(LocalTime.parse(cfg.end)).atZone(IST).toInstant().toEpochMilli()
        val now = System.currentTimeMillis()
        if (now <= winStart) return null
        val winEnd = minOf(winEndFull, now)

        val usm = ctx.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
        val events = usm.queryEvents(winStart - 3 * 3600_000L, winEnd)
        val ev = UsageEvents.Event()
        val skip = skipPackages(ctx)
        val open = HashMap<String, Long>()
        val catMs = HashMap<String, Long>()
        val catCache = HashMap<String, String>()
        val hourMs = LongArray(24)
        var ons = 0

        fun close(pkg: String, end: Long) {
            val s = open.remove(pkg) ?: return
            val a = maxOf(s, winStart)
            val b = minOf(end, winEnd)
            if (b <= a || pkg in skip) return
            val cat = catCache.getOrPut(pkg) { category(ctx, pkg) }
            catMs[cat] = (catMs[cat] ?: 0L) + (b - a)
            addHours(hourMs, a, b)
        }

        while (events.hasNextEvent()) {
            events.getNextEvent(ev)
            val pkg = ev.packageName ?: ""
            when (ev.eventType) {
                UsageEvents.Event.ACTIVITY_RESUMED -> if (!open.containsKey(pkg)) open[pkg] = ev.timeStamp
                UsageEvents.Event.ACTIVITY_PAUSED, UsageEvents.Event.ACTIVITY_STOPPED -> close(pkg, ev.timeStamp)
                UsageEvents.Event.SCREEN_NON_INTERACTIVE -> for (k in open.keys.toList()) close(k, ev.timeStamp)
                UsageEvents.Event.SCREEN_INTERACTIVE -> if (ev.timeStamp in winStart..winEnd) ons++
            }
        }
        for (k in open.keys.toList()) close(k, winEnd)

        val cats = HashMap<String, Int>()
        var totalMs = 0L
        for ((k, v) in catMs) {
            totalMs += v
            val m = Math.round(v / 60000.0).toInt()
            if (m > 0) cats[k] = m
        }
        val byHour = IntArray(24) { Math.round(hourMs[it] / 60000.0).toInt() }
        return Day(date.toString(), Math.round(totalMs / 60000.0).toInt(), ons, cats, byHour)
    }
}
