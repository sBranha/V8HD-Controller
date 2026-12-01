package com.sbranha.v8hdcontroller

import android.annotation.SuppressLint
import android.app.Activity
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
    }
}
