package site.signalbox.tv;

import android.app.Activity;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.KeyEvent;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.util.Collections;

/**
 * SignalBox for Android TV, Google TV and Fire TV.
 *
 * The whole app is SignalBox's own TV page (http://your-server:1111/tv/) in a full-screen WebView, so it
 * picks up every improvement the moment the server is updated. The only things that live here are:
 * finding the server the first time (assets/setup.html), passing the remote's Back button to the page,
 * and a few facts about the TV (its name and model) for the "link this TV" screen.
 */
public class MainActivity extends Activity {
    private static final String PREFS = "signalbox";
    private static final String KEY_SERVER = "server";
    private static final String SETUP_BASE = "http://setup.signalbox.invalid/";

    private WebView web;
    private boolean onSetup = false;
    private String server = "";

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_FULLSCREEN);

        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(10, 12, 16));
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(false);
        s.setAllowFileAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        s.setUserAgentString(s.getUserAgentString() + " SignalBoxTV/" + versionName());
        web.addJavascriptInterface(new Bridge(), "SignalBoxApp");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new Client());
        setContentView(web);
        web.requestFocus(View.FOCUS_DOWN);

        server = prefs().getString(KEY_SERVER, "");
        if (server.isEmpty()) showSetup(""); else openServer();
    }

    private SharedPreferences prefs() {
        return getSharedPreferences(PREFS, MODE_PRIVATE);
    }

    private String versionName() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "0";
        }
    }

    private void openServer() {
        onSetup = false;
        web.loadUrl(server + "/tv/");
    }

    /** The "find your SignalBox" page, with an optional message (why we're back here). */
    private void showSetup(String message) {
        onSetup = true;
        String html;
        try (InputStream in = getAssets().open("setup.html")) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            html = out.toString("UTF-8");
        } catch (Exception e) {
            html = "<p>Setup page missing</p>";
        }
        html = html.replace("__MESSAGE__", escape(message)).replace("__LAST__", escape(server));
        web.loadDataWithBaseURL(SETUP_BASE, html, "text/html", "utf-8", null);
    }

    private static String escape(String s) {
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
    }

    /** Only http(s) addresses with a host, without a path: "http://192.168.1.20:1111" */
    static String cleanServer(String raw) {
        if (raw == null) return null;
        String s = raw.trim();
        if (s.isEmpty()) return null;
        if (!s.startsWith("http://") && !s.startsWith("https://")) s = "http://" + s;
        Uri u = Uri.parse(s);
        if (u.getHost() == null || u.getHost().isEmpty()) return null;
        String scheme = u.getScheme();
        if (!"http".equals(scheme) && !"https".equals(scheme)) return null;
        return scheme + "://" + u.getHost() + (u.getPort() > 0 ? ":" + u.getPort() : "");
    }

    private boolean isOurs(Uri u) {
        if (server.isEmpty()) return false;
        Uri s = Uri.parse(server);
        return s.getHost() != null && s.getHost().equalsIgnoreCase(u.getHost()) && s.getPort() == u.getPort() && s.getScheme().equals(u.getScheme());
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getKeyCode() == KeyEvent.KEYCODE_BACK) {
            if (event.getAction() == KeyEvent.ACTION_UP) {
                if (onSetup) {
                    if (server.isEmpty()) finish(); else openServer();
                } else {
                    // The page decides what Back means (close a pop-up, go back a screen, ask before leaving)
                    web.evaluateJavascript("(function(){ if (window.sbBack) { window.sbBack(); return 1; } return 0; })()", value -> {
                        if (!"1".equals(value)) finish();
                    });
                }
            }
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    protected void onPause() {
        super.onPause();
        // Pause anything playing when the TV goes to the home screen
        web.evaluateJavascript("document.querySelectorAll('video').forEach(function(v){ v.pause(); })", null);
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }

    /** SignalBox's version if it answers at this address ({"app":"signalbox"} on /healthz), otherwise null */
    static String probe(String base) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(base + "/healthz").openConnection();
            c.setConnectTimeout(1500);
            c.setReadTimeout(2000);
            c.setInstanceFollowRedirects(false);
            if (c.getResponseCode() != 200) return null;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream in = c.getInputStream()) {
                byte[] buf = new byte[2048];
                int n;
                while ((n = in.read(buf)) > 0 && out.size() < 8192) out.write(buf, 0, n);
            }
            JSONObject d = new JSONObject(out.toString("UTF-8"));
            String version = d.optString("version", "");
            if ("signalbox".equals(d.optString("app")) || (d.optBoolean("ok") && version.matches("^\\d+\\.\\d+\\.\\d+.*"))) return version;
        } catch (Exception ignored) {
        } finally {
            if (c != null) c.disconnect();
        }
        return null;
    }

    private void js(final String code) {
        runOnUiThread(() -> { if (onSetup) web.evaluateJavascript(code, null); });
    }

    private class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !isOurs(request.getUrl());
        }

        @SuppressWarnings("deprecation")
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            return !isOurs(Uri.parse(url));
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame() && !onSetup) showSetup("Couldn't reach SignalBox at " + server + ". Is it on?");
        }

        @SuppressWarnings("deprecation")
        @Override
        public void onReceivedError(WebView view, int code, String description, String failingUrl) {
            if (Build.VERSION.SDK_INT < 23 && !onSetup && failingUrl != null && failingUrl.startsWith(server)) {
                showSetup("Couldn't reach SignalBox at " + server + ". Is it on?");
            }
        }
    }

    /** What the pages can ask of the app, as window.SignalBoxApp */
    private class Bridge {
        @JavascriptInterface
        public String deviceName() {
            String n = null;
            try { n = Settings.Global.getString(getContentResolver(), "device_name"); } catch (Exception ignored) { }
            if (n == null || n.isEmpty()) n = Build.MODEL;
            return n;
        }

        @JavascriptInterface
        public String model() {
            String m = Build.MODEL;
            String maker = Build.MANUFACTURER;
            if (maker != null && !maker.isEmpty() && !m.toLowerCase().startsWith(maker.toLowerCase())) m = maker + " " + m;
            return m;
        }

        /** This TV's own address on the home network, so the setup page knows where to look */
        @JavascriptInterface
        public String localIp() {
            try {
                for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                    if (!ni.isUp() || ni.isLoopback()) continue;
                    for (InetAddress a : Collections.list(ni.getInetAddresses())) {
                        if (a instanceof Inet4Address && a.isSiteLocalAddress()) return a.getHostAddress();
                    }
                }
            } catch (Exception ignored) { }
            return "";
        }

        /**
         * Looks for SignalBox on this TV's own network (port 1111 on every address of its /24, plus the server
         * it used last), here rather than in the page because a web page isn't allowed to probe the home network.
         * Each one found is passed to window.sbFound(address, version); window.sbScanDone(subnet) at the end.
         */
        @JavascriptInterface
        public void scan() {
            final String ip = localIp();
            final List<String> bases = new ArrayList<>();
            if (!server.isEmpty()) bases.add(server);
            String subnet = "";
            int dot = ip.lastIndexOf('.');
            if (dot > 0) {
                subnet = ip.substring(0, dot);
                for (int i = 1; i <= 254; i++) {
                    String b = "http://" + subnet + "." + i + ":1111";
                    if (!bases.contains(b)) bases.add(b);
                }
            }
            final String where = subnet;
            new Thread(() -> {
                ExecutorService pool = Executors.newFixedThreadPool(32);
                for (final String b : bases) pool.execute(() -> {
                    String v = probe(b);
                    if (v != null) js("window.sbFound && window.sbFound(" + JSONObject.quote(b) + "," + JSONObject.quote(v) + ")");
                });
                pool.shutdown();
                try { pool.awaitTermination(30, TimeUnit.SECONDS); } catch (InterruptedException ignored) { }
                js("window.sbScanDone && window.sbScanDone(" + JSONObject.quote(where) + ")");
            }).start();
        }

        @JavascriptInterface
        public String lastServer() {
            return server;
        }

        /** The setup page found (or was told) the server: remember it and open it */
        @JavascriptInterface
        public boolean useServer(String raw) {
            final String clean = cleanServer(raw);
            if (clean == null) return false;
            runOnUiThread(() -> {
                server = clean;
                prefs().edit().putString(KEY_SERVER, clean).apply();
                openServer();
            });
            return true;
        }

        @JavascriptInterface
        public void changeServer() {
            runOnUiThread(() -> showSetup(""));
        }

        @JavascriptInterface
        public void exit() {
            runOnUiThread(MainActivity.this::finish);
        }
    }
}
