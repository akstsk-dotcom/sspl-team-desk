package com.sspl.screentime

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.util.concurrent.TimeUnit

object Sync {
    private const val WORK = "sspl_upload"

    fun schedule(ctx: Context) {
        val req = PeriodicWorkRequestBuilder<UploadWorker>(3, TimeUnit.HOURS)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build()
        WorkManager.getInstance(ctx).enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.KEEP, req)
    }

    fun cancel(ctx: Context) {
        WorkManager.getInstance(ctx).cancelUniqueWork(WORK)
    }

    /** Uploads today and the last two days (the server overwrites a day, so repeats are safe). Returns false to retry later. */
    fun run(ctx: Context): Boolean {
        val st = Store(ctx)
        if (!st.active || !Collector.hasAccess(ctx)) return true
        val cfg = Cfg.parse(st.cfg)
        val days = JSONArray()
        val today = LocalDate.now(IST)
        for (i in 0..2) Collector.collect(ctx, today.minusDays(i.toLong()), cfg)?.let { days.put(it.toJson()) }
        if (days.length() == 0) return true
        val body = JSONObject().put("action", "wbUpload").put("user", st.name).put("pin", st.pin).put("days", days)
        val r = try { Api.post(body) } catch (e: Exception) { return false }
        if (r.optBoolean("ok")) {
            st.lastSync = System.currentTimeMillis()
            st.lastSent = days.toString(2)
            st.problem = ""
            return true
        }
        val err = r.optString("error")
        if (err.startsWith("Too many")) return false
        // Sharing was stopped by the company, or the PIN is no longer valid: stop quietly and tell the employee.
        st.active = false
        st.problem = if (r.optBoolean("stopped")) "Sharing was stopped for your account." else "Your PIN is no longer valid. Ask SSPL for a new PIN."
        cancel(ctx)
        return true
    }
}

class UploadWorker(ctx: Context, p: WorkerParameters) : Worker(ctx, p) {
    override fun doWork(): Result = if (Sync.run(applicationContext)) Result.success() else Result.retry()
}
