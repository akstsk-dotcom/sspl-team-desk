package com.sspl.screentime

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

object Api {
    /** POSTs JSON to the company Apps Script (HTTPS only). Throws on network or bad-response errors. */
    fun post(body: JSONObject): JSONObject {
        val c = URL(Config.URL).openConnection() as HttpURLConnection
        try {
            c.requestMethod = "POST"
            c.connectTimeout = 20000
            c.readTimeout = 30000
            c.doOutput = true
            c.setRequestProperty("Content-Type", "text/plain;charset=utf-8")
            c.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            val code = c.responseCode
            val stream = if (code in 200..299) c.inputStream else c.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            return JSONObject(text)
        } finally {
            c.disconnect()
        }
    }
}
