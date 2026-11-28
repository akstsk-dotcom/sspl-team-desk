package com.sspl.screentime

import android.app.Activity
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.text.InputFilter
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.time.LocalDate
import java.util.Date
import java.util.Locale

class MainActivity : Activity() {
    private lateinit var st: Store
    private val bg = Color.parseColor("#0A0B0F")
    private val card = Color.parseColor("#14161D")
    private val fg = Color.parseColor("#F2F3F5")
    private val mu = Color.parseColor("#9AA0AB")
    private val gold = Color.parseColor("#C9A227")
    private val okc = Color.parseColor("#3DDC97")
    private val bad = Color.parseColor("#FF6B6B")

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        st = Store(this)
        window.statusBarColor = bg
        window.navigationBarColor = bg
        route()
    }

    override fun onResume() {
        super.onResume()
        if (st.active) route()
    }

    private fun route() {
        when {
            !st.active -> consent()
            !Collector.hasAccess(this) -> access()
            else -> { Sync.schedule(this); home() }
        }
    }

    // ---------- small UI helpers ----------
    private fun dp(x: Int) = (x * resources.displayMetrics.density).toInt()

    private fun box(color: Int, radius: Int = 16): GradientDrawable =
        GradientDrawable().apply { setColor(color); cornerRadius = dp(radius).toFloat() }

    private fun tv(t: String, size: Float = 15f, color: Int = fg, bold: Boolean = false): TextView =
        TextView(this).apply {
            text = t; textSize = size; setTextColor(color)
            if (bold) setTypeface(typeface, Typeface.BOLD)
            setPadding(0, dp(4), 0, dp(4))
        }

    private fun btn(t: String, primary: Boolean = true, color: Int = gold, onClick: () -> Unit): Button =
        Button(this).apply {
            text = t; isAllCaps = false; textSize = 16f
            setTextColor(if (primary) Color.parseColor("#1A1405") else fg)
            background = if (primary) box(color, 14) else box(Color.parseColor("#232733"), 14)
            setOnClickListener { onClick() }
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(52)).apply { topMargin = dp(10) }
        }

    private fun cardView(vararg views: View): LinearLayout =
        LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = box(card)
            setPadding(dp(18), dp(14), dp(18), dp(14))
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(12) }
            views.forEach { addView(it) }
        }

    private fun field(hint: String, pin: Boolean): EditText =
        EditText(this).apply {
            this.hint = hint; setHintTextColor(mu); setTextColor(fg); textSize = 17f
            background = box(Color.parseColor("#232733"), 12)
            setPadding(dp(14), dp(12), dp(14), dp(12))
            if (pin) {
                inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD
                filters = arrayOf(InputFilter.LengthFilter(6))
            } else {
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_WORDS
            }
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(10) }
        }

    private fun page(vararg views: View) {
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(24), dp(18), dp(28))
            val logoBox = LinearLayout(this@MainActivity).apply {
                background = box(Color.WHITE, 16)
                gravity = Gravity.CENTER
                setPadding(dp(14), dp(10), dp(14), dp(10))
                addView(ImageView(this@MainActivity).apply {
                    setImageResource(R.drawable.sspl_logo)
                    adjustViewBounds = true
                    layoutParams = LinearLayout.LayoutParams(dp(190), LinearLayout.LayoutParams.WRAP_CONTENT)
                })
            }
            addView(logoBox)
            views.forEach { addView(it) }
            addView(tv("App designed by Ankit", 12f, mu).apply { gravity = Gravity.CENTER; setPadding(0, dp(24), 0, 0) })
        }
        setContentView(ScrollView(this).apply { setBackgroundColor(bg); addView(col) })
    }

    private fun bullets(items: List<String>, color: Int = fg): TextView =
        tv(items.joinToString("\n") { "•  $it" }, 14.5f, color).apply { setLineSpacing(0f, 1.15f) }

    private fun fmt(min: Int): String = if (min >= 60) "${min / 60}h ${min % 60}m" else "${min}m"

    // ---------- screens ----------
    private fun consent() {
        val cb = CheckBox(this).apply {
            text = "I have read this and I agree"; setTextColor(fg); textSize = 15f
            buttonTintList = android.content.res.ColorStateList.valueOf(gold)
        }
        val agree = btn("Agree and continue") { signIn() }
        agree.isEnabled = false; agree.alpha = 0.4f
        cb.setOnCheckedChangeListener { _, on -> agree.isEnabled = on; agree.alpha = if (on) 1f else 0.4f }
        val problem = if (st.problem.isNotEmpty()) cardView(tv(st.problem, 14f, bad, true)) else View(this)
        page(
            tv("Share your work-hours screen time?", 22f, fg, true).apply { setPadding(0, dp(18), 0, dp(4)) },
            tv("Sani Steels asks you to share how long this phone is used during work hours. Please read this before you agree.", 14.5f, mu),
            problem,
            cardView(tv("What is shared", 16f, okc, true),
                bullets(listOf(
                    "Minutes of phone use between 9:30 am and 7 pm, Monday to Saturday",
                    "Those minutes split by type: Social, Video, Games, Messaging, Other",
                    "Minutes per hour inside that window",
                    "How many times the screen was switched on"))),
            cardView(tv("What is never shared", 16f, bad, true),
                bullets(listOf(
                    "Messages, calls, photos, contacts or passwords",
                    "App names, websites or your location",
                    "Anything before 9:30 am, after 7 pm or on Sunday"))),
            cardView(tv("Your control", 16f, gold, true),
                bullets(listOf(
                    "Only the company admin can see the numbers",
                    "You can see exactly what was sent, inside this app",
                    "Tap Stop sharing at any time",
                    "Switching off Usage access in phone Settings also stops everything"))),
            cardView(cb),
            agree,
            btn("No, thanks", false) { finish() }
        )
    }

    private fun signIn(msg: String = "") {
        val name = field("Your name (as in company list)", false)
        val pin = field("PIN given by SSPL (4 digits)", true)
        val out = tv(msg, 14f, bad, true)
        val go = btn("Continue") {}
        go.setOnClickListener {
            val n = name.text.toString().trim()
            val p = pin.text.toString().trim()
            if (n.isEmpty() || p.length < 4) { out.setTextColor(bad); out.text = "Type your name and the 4-digit PIN."; return@setOnClickListener }
            go.isEnabled = false; out.setTextColor(mu); out.text = "Checking..."
            Thread {
                val body = JSONObject().put("action", "wbActivate").put("user", n).put("pin", p)
                    .put("device", Build.MANUFACTURER + " " + Build.MODEL).put("appv", Config.APP_VERSION)
                var err = ""
                var r0: JSONObject? = null
                try { r0 = Api.post(body) } catch (e: Exception) { err = "No connection. Check internet and try again." }
                val r: JSONObject? = r0
                val e2: String = err
                runOnUiThread {
                    go.isEnabled = true
                    if (r != null && r.optBoolean("ok")) {
                        st.name = r.optString("name", n)
                        st.pin = p
                        st.cfg = r.optJSONObject("cfg")?.toString() ?: ""
                        st.problem = ""
                        st.active = true
                        route()
                    } else {
                        out.setTextColor(bad)
                        out.text = if (e2.isNotEmpty()) e2 else (r?.optString("error") ?: "Failed")
                    }
                }
            }.start()
        }
        page(
            tv("Sign in", 22f, fg, true).apply { setPadding(0, dp(18), 0, dp(4)) },
            tv("Type your name and the 4-digit PIN that SSPL gave you. This records that you agreed.", 14.5f, mu),
            name, pin, out, go,
            btn("Back", false) { consent() }
        )
    }

    private fun access() {
        page(
            tv("One last step", 22f, fg, true).apply { setPadding(0, dp(18), 0, dp(4)) },
            tv("Android needs you to allow \"Usage access\" for this app. Without it nothing can be measured.", 14.5f, mu),
            cardView(bullets(listOf(
                "Tap the button below",
                "Choose SSPL Screen Time in the list",
                "Switch Allow usage access ON",
                "Come back to this app"))),
            btn("Open Usage access settings") {
                try {
                    startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).setData(Uri.parse("package:$packageName")))
                } catch (e: ActivityNotFoundException) {
                    try { startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)) } catch (e2: Exception) {
                        Toast.makeText(this, "Open Settings > Apps > Special access > Usage access", Toast.LENGTH_LONG).show()
                    }
                }
            },
            btn("Stop sharing", false) { stopSharing() }
        )
    }

    private fun home() {
        val cfg = Cfg.parse(st.cfg)
        val todayTv = tv("Today so far: checking...", 18f, fg, true)
        val syncTv = tv(syncText(), 14f, mu)
        val dayNames = listOf("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
        val days = cfg.days.sorted().joinToString(", ") { dayNames[it - 1] }
        page(
            tv("Sharing is ON", 22f, okc, true).apply { setPadding(0, dp(18), 0, dp(4)) },
            tv(st.name, 15f, fg),
            cardView(
                tv("Work hours counted", 13f, mu),
                tv("${cfg.start} to ${cfg.end}  ($days)", 15f, fg, true),
                todayTv, syncTv
            ),
            btn("Sync now") {
                syncTv.text = "Syncing..."
                Thread {
                    val ok = Sync.run(this)
                    runOnUiThread { if (st.active) { syncTv.text = if (ok) syncText() else "No connection. Will retry automatically."; } else route() }
                }.start()
            },
            btn("See what was sent", false) {
                AlertDialog.Builder(this).setTitle("Last upload")
                    .setMessage(if (st.lastSent.isEmpty()) "Nothing sent yet." else st.lastSent)
                    .setPositiveButton("OK", null).show()
            },
            btn("Stop sharing", false) { stopSharing() }
        )
        Thread {
            val d = try { Collector.collect(this, LocalDate.now(IST), cfg) } catch (e: Exception) { null }
            runOnUiThread {
                todayTv.text = if (d == null) "Today: not a counted period" else "Today so far: ${fmt(d.workMin)} of phone use"
            }
        }.start()
    }

    private fun syncText(): String =
        if (st.lastSync == 0L) "Last synced: not yet (happens automatically every few hours)"
        else "Last synced: " + SimpleDateFormat("dd MMM, hh:mm a", Locale.ENGLISH).format(Date(st.lastSync))

    private fun stopSharing() {
        AlertDialog.Builder(this)
            .setTitle("Stop sharing?")
            .setMessage("The company will stop receiving your screen time. You can start again later with your PIN.")
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Stop sharing") { _, _ ->
                val n = st.name; val p = st.pin
                Thread {
                    try { Api.post(JSONObject().put("action", "wbWithdraw").put("user", n).put("pin", p)) } catch (e: Exception) { /* stopped locally anyway */ }
                    Sync.cancel(this)
                    st.clear()
                    runOnUiThread { Toast.makeText(this, "Sharing stopped", Toast.LENGTH_SHORT).show(); route() }
                }.start()
            }.show()
    }
}
