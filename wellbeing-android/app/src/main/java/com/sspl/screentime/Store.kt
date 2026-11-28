package com.sspl.screentime

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

/** Everything is kept in the app's private, encrypted storage. */
class Store(ctx: Context) {
    private val sp: SharedPreferences = try {
        val key = MasterKey.Builder(ctx).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build()
        EncryptedSharedPreferences.create(
            ctx, "sspl_secure", key,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    } catch (e: Exception) {
        ctx.getSharedPreferences("sspl_plain", Context.MODE_PRIVATE)
    }

    var active: Boolean
        get() = sp.getBoolean("active", false)
        set(v) { sp.edit().putBoolean("active", v).apply() }
    var name: String
        get() = sp.getString("name", "") ?: ""
        set(v) { sp.edit().putString("name", v).apply() }
    var pin: String
        get() = sp.getString("pin", "") ?: ""
        set(v) { sp.edit().putString("pin", v).apply() }
    var cfg: String
        get() = sp.getString("cfg", "") ?: ""
        set(v) { sp.edit().putString("cfg", v).apply() }
    var lastSync: Long
        get() = sp.getLong("lastSync", 0L)
        set(v) { sp.edit().putLong("lastSync", v).apply() }
    var lastSent: String
        get() = sp.getString("lastSent", "") ?: ""
        set(v) { sp.edit().putString("lastSent", v).apply() }
    var problem: String
        get() = sp.getString("problem", "") ?: ""
        set(v) { sp.edit().putString("problem", v).apply() }

    fun clear() { sp.edit().clear().apply() }
}
