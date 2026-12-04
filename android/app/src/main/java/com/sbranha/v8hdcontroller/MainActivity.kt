package com.sbranha.v8hdcontroller

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.app.ProgressDialog
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import android.widget.Toast
import androidx.core.content.FileProvider
import java.io.File
import android.content.Context
import android.graphics.Color
import android.net.wifi.WifiManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONArray
import org.json.JSONObject
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.URL
import kotlin.concurrent.thread

/**
 * Remote control for the V-8HD Controller host (the booth computer).
 * Shows a picker (assets/picker.html) that finds booth computers on the Wi-Fi,
 * then loads the host's control panel in a WebView.
 */
class MainActivity : Activity() {

    private lateinit var web: WebView
    private val main = Handler(Looper.getMainLooper())
    private val prefs by lazy { getSharedPreferences("v8hd", Context.MODE_PRIVATE) }

    private val hosts = LinkedHashMap<String, JSONObject>()
    @Volatile private var onPicker = true
    @Volatile private var lastError = ""
    private var socket: DatagramSocket? = null
    private var multicastLock: WifiManager.MulticastLock? = null
    @Volatile private var running = false
    private var pendingApk: File? = null
    private var updateChecked = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        web = WebView(this)
        web.setBackgroundColor(Color.parseColor("#0E1014"))
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.webChromeClient = WebChromeClient()
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                // Stay on the picker or on the connected host; ignore other links
                val url = request.url.toString()
                return !(url.startsWith("file:///android_asset/") || url.startsWith(currentHostUrl()))
            }

            override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                onPicker = url.startsWith("file:///android_asset/")
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame && !onPicker) {
                    showPicker("Couldn’t reach the booth computer. Make sure it’s on, the app is running, and this phone is on the church Wi-Fi.")
                }
            }
        }
        web.addJavascriptInterface(Bridge(), "v8app")
        setContentView(web)

        startDiscovery()

        val lastAddr = prefs.getString("address", null)
        val lastPort = prefs.getInt("port", 8723)
        if (lastAddr != null) {
            showPicker("")
            connect(lastAddr, lastPort, auto = true)
        } else {
            showPicker("")
        }
    }

    private fun currentHostUrl(): String {
        val a = prefs.getString("address", null) ?: return "\u0000"
        return "http://$a:${prefs.getInt("port", 8723)}/"
    }

    private fun showPicker(error: String) {
        lastError = error
        main.post { web.loadUrl("file:///android_asset/picker.html") }
    }

    /** Check the host answers, then open its control panel. */
    private fun connect(address: String, port: Int, auto: Boolean) {
        thread {
            val name = probe(address, port)
            main.post {
                if (name != null) {
                    prefs.edit().putString("address", address).putInt("port", port).putString("name", name).apply()
                    lastError = ""
                    web.loadUrl("http://$address:$port/")
                } else {
                    val msg = if (auto) "Couldn’t reach ${prefs.getString("name", address)} ($address). Pick a booth computer below."
                    else "No V-8HD Controller answered at $address:$port."
                    lastError = msg
                    web.evaluateJavascript("window.showError && window.showError(${JSONObject.quote(msg)})", null)
                }
            }
        }
    }

    private fun probe(address: String, port: Int): String? = try {
        val c = URL("http://$address:$port/api/info").openConnection() as HttpURLConnection
        c.connectTimeout = 2500
        c.readTimeout = 2500
        val body = c.inputStream.bufferedReader().use { it.readText() }
        c.disconnect()
        val info = JSONObject(body)
        if (info.optString("app") == "v8hd-controller") info.optString("name", address) else null
    } catch (e: Exception) {
        null
    }

    // ---------- discovery (same protocol as the desktop app) ----------
    private fun startDiscovery() {
        if (running) return
        running = true
        val wifi = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
        multicastLock = wifi.createMulticastLock("v8hd-discovery").apply {
            setReferenceCounted(false)
            acquire()
        }
        thread(isDaemon = true) {
            try {
                val s = DatagramSocket(null)
                s.reuseAddress = true
                s.broadcast = true
                s.bind(InetSocketAddress(DISCOVERY_PORT))
                socket = s
                thread(isDaemon = true) {
                    while (running) {
                        sendQuery(s)
                        Thread.sleep(4000)
                    }
                }
                val buf = ByteArray(2048)
                while (running) {
                    val p = DatagramPacket(buf, buf.size)
                    s.receive(p)
                    handlePacket(String(p.data, 0, p.length), p.address.hostAddress ?: continue)
                }
            } catch (e: Exception) {
                // socket closed or network unavailable; manual address entry still works
            }
        }
    }

    private fun sendQuery(s: DatagramSocket) {
        val data = "V8HD_DISCOVER".toByteArray()
        val targets = mutableSetOf<InetAddress>(InetAddress.getByName("255.255.255.255"))
        try {
            NetworkInterface.getNetworkInterfaces()?.toList()?.forEach { ni ->
                if (ni.isUp && !ni.isLoopback) ni.interfaceAddresses.forEach { ia -> ia.broadcast?.let { targets.add(it) } }
            }
        } catch (e: Exception) { }
        targets.forEach { t ->
            try { s.send(DatagramPacket(data, data.size, t, DISCOVERY_PORT)) } catch (e: Exception) { }
        }
        // forget hosts that stopped announcing
        val now = System.currentTimeMillis()
        val removed = synchronized(hosts) { hosts.entries.removeIf { now - it.value.optLong("lastSeen") > 12000 } }
        if (removed) pushHosts()
    }

    private fun handlePacket(text: String, address: String) {
        val info = try { JSONObject(text) } catch (e: Exception) { return }
        if (info.optString("app") != "v8hd-controller") return
        val port = info.optInt("port", 0)
        if (port <= 0) return
        val key = "$address:$port"
        val isNew = synchronized(hosts) {
            val fresh = !hosts.containsKey(key)
            hosts[key] = JSONObject()
                .put("name", info.optString("name", "V-8HD").take(40))
                .put("address", address)
                .put("port", port)
                .put("version", info.optString("version", ""))
                .put("lastSeen", System.currentTimeMillis())
            fresh
        }
        if (isNew) pushHosts()
    }

    private fun hostsJson(): String = synchronized(hosts) { JSONArray(hosts.values.toList()).toString() }

    private fun pushHosts() {
        main.post { if (onPicker) web.evaluateJavascript("window.onHosts && window.onHosts(${hostsJson()})", null) }
    }

    /** Methods the web pages can call. Only the picker page may connect. */
    inner class Bridge {
        @JavascriptInterface
        fun openSetup() {
            showPicker("")
        }

        @JavascriptInterface
        fun getState(): String {
            if (!onPicker) return "{}"
            return JSONObject()
                .put("hosts", JSONArray(hostsJson()))
                .put("address", prefs.getString("address", ""))
                .put("port", prefs.getInt("port", 8723))
                .put("name", prefs.getString("name", ""))
                .put("error", lastError)
                .put("version", packageManager.getPackageInfo(packageName, 0).versionName)
                .toString()
        }

        @JavascriptInterface
        fun connect(address: String, port: Int) {
            if (!onPicker) return
            val a = address.trim()
            if (!Regex("^[a-zA-Z0-9.\\-:]+$").matches(a)) {
                main.post { web.evaluateJavascript("window.showError(${JSONObject.quote("That address doesn’t look right.")})", null) }
                return
            }
            this@MainActivity.connect(a, if (port in 1024..65000) port else 8723, auto = false)
        }
    }

    // ---------- In-app updates ----------
    // Every GitHub release has the PC, Mac and phone files with one version number.
    // The phone checks when the app opens; the control screens themselves come from the booth computer.

    override fun onResume() {
        super.onResume()
        if (!updateChecked) {
            updateChecked = true
            main.postDelayed({ checkForUpdate() }, 4000)
        }
        val apk = pendingApk
        if (apk != null && packageManager.canRequestPackageInstalls()) {
            pendingApk = null
            installApk(apk)
        }
    }

    private fun versionParts(v: String): List<Int>? =
        Regex("^v?(\\d+)\\.(\\d+)\\.(\\d+)").find(v.trim())?.groupValues?.drop(1)?.map { it.toInt() }

    private fun isNewer(latest: String, current: String): Boolean {
        val a = versionParts(latest) ?: return false
        val b = versionParts(current) ?: return false
        for (i in 0..2) if (a[i] != b[i]) return a[i] > b[i]
        return false
    }

    private fun checkForUpdate() = thread {
        try {
            val c = URL(LATEST_URL).openConnection() as HttpURLConnection
            c.setRequestProperty("Accept", "application/vnd.github+json")
            c.setRequestProperty("User-Agent", "V8HD-Controller-Android")
            c.connectTimeout = 8000
            c.readTimeout = 8000
            if (c.responseCode != 200) return@thread
            val rel = JSONObject(c.inputStream.bufferedReader().use { it.readText() })
            if (rel.optBoolean("draft") || rel.optBoolean("prerelease")) return@thread
            val latest = rel.optString("tag_name").removePrefix("v")
            val current = packageManager.getPackageInfo(packageName, 0).versionName ?: return@thread
            if (!isNewer(latest, current)) return@thread
            val assets = rel.optJSONArray("assets") ?: return@thread
            for (i in 0 until assets.length()) {
                val a = assets.getJSONObject(i)
                if (Regex("^V8HD-Controller-Android-.*\\.apk$").matches(a.optString("name")) && a.optString("state", "uploaded") == "uploaded") {
                    val url = a.optString("browser_download_url")
                    val size = a.optLong("size", 0L)
                    main.post { askToUpdate(latest, current, url, size) }
                    return@thread
                }
            }
        } catch (e: Exception) {
            // No internet or GitHub unreachable: try again next time the app opens
        }
    }

    private fun askToUpdate(latest: String, current: String, url: String, size: Long) {
        if (isFinishing) return
        AlertDialog.Builder(this)
            .setTitle("Update available")
            .setMessage("V-8HD Controller $latest is ready (you have $current).\n\nUpdate the phone app now?")
            .setPositiveButton("Update") { _, _ -> downloadUpdate(latest, url, size) }
            .setNegativeButton("Later", null)
            .show()
    }

    @Suppress("DEPRECATION")
    private fun downloadUpdate(latest: String, url: String, size: Long) {
        val dlg = ProgressDialog(this).apply {
            setTitle("Downloading $latest")
            setProgressStyle(ProgressDialog.STYLE_HORIZONTAL)
            max = 100
            setCancelable(false)
            show()
        }
        thread {
            try {
                val dir = File(cacheDir, "updates").apply { mkdirs() }
                dir.listFiles()?.forEach { it.delete() }
                val file = File(dir, "V8HD-Controller-$latest.apk")
                val c = URL(url).openConnection() as HttpURLConnection
                c.instanceFollowRedirects = true
                c.setRequestProperty("User-Agent", "V8HD-Controller-Android")
                c.connectTimeout = 15000
                c.readTimeout = 30000
                val total = if (size > 0) size else c.contentLengthLong
                var got = 0L
                c.inputStream.use { input ->
                    file.outputStream().use { out ->
                        val buf = ByteArray(64 * 1024)
                        while (true) {
                            val n = input.read(buf)
                            if (n < 0) break
                            out.write(buf, 0, n)
                            got += n
                            if (total > 0) main.post { dlg.progress = (got * 100 / total).toInt() }
                        }
                    }
                }
                if (size > 0 && file.length() != size) throw Exception("incomplete")
                main.post {
                    dlg.dismiss()
                    installApk(file)
                }
            } catch (e: Exception) {
                main.post {
                    dlg.dismiss()
                    Toast.makeText(this, "Update download failed. Check the Wi-Fi and try again.", Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    private fun installApk(file: File) {
        if (!packageManager.canRequestPackageInstalls()) {
            // Android asks once: allow V-8HD Controller to install updates, then come back
            pendingApk = file
            Toast.makeText(this, "Turn on “Allow from this source”, then press Back.", Toast.LENGTH_LONG).show()
            startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName")))
            return
        }
        val uri = FileProvider.getUriForFile(this, "$packageName.files", file)
        startActivity(
            Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        )
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (!onPicker) showPicker("") else super.onBackPressed()
    }

    override fun onDestroy() {
        running = false
        try { socket?.close() } catch (e: Exception) { }
        multicastLock?.release()
        web.destroy()
        super.onDestroy()
    }

    companion object {
        const val DISCOVERY_PORT = 47823
        const val LATEST_URL = "https://api.github.com/repos/sBranha/V8HD-Controller/releases/latest"
    }
}
