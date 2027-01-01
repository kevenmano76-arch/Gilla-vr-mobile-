package com.gilla.vrmobile

import android.Manifest
import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.webkit.WebViewAssetLoader

class MainActivity : AppCompatActivity() {
    private lateinit var webView: WebView
    private lateinit var bridge: GameBridge
    private val assetLoader by lazy {
        WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        webView = WebView(this)
        bridge = GameBridge(this)
        setContentView(webView)

        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.settings.databaseEnabled = true
        webView.settings.mediaPlaybackRequiresUserGesture = false
        // The bundled page has an HTTPS asset origin, while a LAN game server
        // commonly uses HTTP/WS. Allow that explicit cleartext/WebSocket link.
        webView.settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
        webView.settings.allowFileAccess = true
        webView.settings.allowContentAccess = false
        webView.setBackgroundColor(Color.BLACK)
        webView.addJavascriptInterface(bridge, "GillaAndroid")
        if (BuildConfig.DEBUG) {
            WebView.setWebContentsDebuggingEnabled(true)
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?,
            ): WebResourceResponse? {
                val uri = request?.url ?: return null
                return assetLoader.shouldInterceptRequest(uri)
            }

            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                // Let HTTP(S) and WS(S) traffic reach the configured game
                // server. The bundled assets and API requests must not be
                // mistaken for external top-level navigation.
                val uri = request?.url ?: return true
                return uri.scheme !in setOf("http", "https", "ws", "wss")
            }
        }
        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest?) {
                val pending = request ?: return
                val origin = pending.origin.toString()
                val audio = pending.resources.any { it == PermissionRequest.RESOURCE_AUDIO_CAPTURE }
                val video = pending.resources.any { it == PermissionRequest.RESOURCE_VIDEO_CAPTURE }
                val allowedOrigin = origin.startsWith(ASSET_ORIGIN)
                val hasMicrophone = ContextCompat.checkSelfPermission(
                    this@MainActivity,
                    Manifest.permission.RECORD_AUDIO,
                ) == PackageManager.PERMISSION_GRANTED
                if (allowedOrigin && audio && !video && hasMicrophone) {
                    pending.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                } else {
                    pending.deny()
                }
            }
        }

        val backCallback = object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript(
                    "window.GillaAndroidBack ? window.GillaAndroidBack() : false",
                ) { result ->
                    if (result == "false" || result == "null") finish()
                }
            }
        }
        onBackPressedDispatcher.addCallback(this, backCallback)
        webView.loadUrl(ASSET_URL)
    }

    fun requestMicrophonePermission() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) ==
            PackageManager.PERMISSION_GRANTED
        ) {
            deliverMicrophonePermission(true)
            return
        }
        ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.RECORD_AUDIO), 41)
    }

    fun deliverMicrophonePermission(granted: Boolean) {
        val script = "window.GillaAndroidPermissionResult && window.GillaAndroidPermissionResult($granted)"
        webView.evaluateJavascript(script, null)
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 41) {
            deliverMicrophonePermission(
                grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED,
            )
        }
    }

    override fun onPause() {
        webView.onPause()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
    }

    override fun onDestroy() {
        webView.removeJavascriptInterface("GillaAndroid")
        webView.destroy()
        super.onDestroy()
    }

    companion object {
        private const val ASSET_ORIGIN = "https://appassets.androidplatform.net"
        private const val ASSET_URL = "$ASSET_ORIGIN/assets/web/index.html"
    }
}

class GameBridge(private val activity: MainActivity) {
    @JavascriptInterface
    fun getServerUrl(): String = activity.getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE)
        .getString(KEY_SERVER_URL, "") ?: ""

    @JavascriptInterface
    fun setServerUrl(value: String) {
        activity.getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE)
            .edit().putString(KEY_SERVER_URL, value.trim()).apply()
    }

    @JavascriptInterface
    fun getSettings(): String = activity.getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE)
        .getString(KEY_SETTINGS, "") ?: ""

    @JavascriptInterface
    fun saveSettings(value: String) {
        activity.getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE)
            .edit().putString(KEY_SETTINGS, value).apply()
    }

    @JavascriptInterface
    fun requestMicrophonePermission() = activity.requestMicrophonePermission()

    @JavascriptInterface
    fun getDeviceId(): String = android.provider.Settings.Secure.getString(
        activity.contentResolver,
        android.provider.Settings.Secure.ANDROID_ID,
    ) ?: "android"

    companion object {
        private const val PREFS = "gilla_settings"
        private const val KEY_SERVER_URL = "server_url"
        private const val KEY_SETTINGS = "game_settings"
    }
}
