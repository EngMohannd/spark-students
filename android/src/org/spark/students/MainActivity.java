package org.spark.students;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Handler;
import android.os.Looper;
import android.Manifest;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

public class MainActivity extends Activity {
    private static final int REQ_FILE = 101;
    private static final int REQ_SAVE = 102;
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private byte[] pendingSave;
    private static final int REQ_LOC = 103;
    private static final int REQ_SMS = 104;
    static MainActivity instance;
    // Over-the-air updates: the web layer is fetched from the public GitHub repo and served in place of the bundled copy.
    private static final String UPDATE_BASE = "https://raw.githubusercontent.com/EngMohannd/spark-students/main/web/";
    private static final String APP_URL = "file:///android_asset/index.html";
    private String pendingLocId;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        instance = this;
        installCrashLogger();
        Window w = getWindow();
        if (Build.VERSION.SDK_INT >= 21) {
            w.setStatusBarColor(Color.parseColor("#0F172A"));
            w.setNavigationBarColor(Color.parseColor("#0F172A"));
        }
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0F172A"));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setTextZoom(100);
        web.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        web.addJavascriptInterface(new Bridge(), "AndroidBridge");
        web.setWebViewClient(new WebViewClient() {
            @SuppressWarnings("deprecation")
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrl(url);
            }

            /** The WebView renderer died (low memory / killed): rebuild the screen instead of letting the app crash. */
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                try { logError("renderer gone, crash=" + (detail != null && detail.didCrash()), null); } catch (Throwable ignored) { }
                try { if (fileCallback != null) { fileCallback.onReceiveValue(null); fileCallback = null; } } catch (Throwable ignored) { }
                runOnUiThread(new Runnable() { @Override public void run() { try { recreate(); } catch (Throwable ignored) { } } });
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                String[] types = pickerTypes(params);
                if (types != null) i.putExtra(Intent.EXTRA_MIME_TYPES, types);
                if (params != null && params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(Intent.createChooser(i, "اختر ملفاً"), REQ_FILE);
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });
        setContentView(web);
        loadApp(); // WebView state is not saved/restored: it can overflow the instance-state limit and crash the app; data lives in the page's own storage
        autoCheckForUpdate();
    }

    /** MIME types for the file picker from the page's accept attribute; null = every file (archive). */
    private static String[] pickerTypes(WebChromeClient.FileChooserParams params) {
        String[] accept = params == null ? null : params.getAcceptTypes();
        java.util.ArrayList<String> media = new java.util.ArrayList<String>();
        boolean any = true, other = false;
        if (accept != null) for (String a : accept) {
            if (a == null || a.trim().length() == 0) continue;
            any = false;
            if (a.startsWith("image/") || a.startsWith("audio/") || a.equals("application/pdf")) media.add(a);
            else if (a.indexOf('/') > 0) other = true; // spreadsheets and backups
        }
        if (any) return null;
        if (!other && !media.isEmpty()) return media.toArray(new String[0]);
        return new String[]{
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                "application/vnd.ms-excel", "text/csv", "text/comma-separated-values",
                "application/json", "application/octet-stream", "application/vnd.oasis.opendocument.spreadsheet"};
    }

    private boolean hasUpdate() { return updatedFile().exists() && updatedVersion() > bundledVersion(); }

    /** Loads the downloaded web layer when it is newer than the bundled one; the base URL stays the asset URL so saved data (localStorage) is kept. */
    private boolean loadApp() {
        if (hasUpdate()) {
            try {
                String html;
                try (InputStream is = new FileInputStream(updatedFile())) { html = readAll(is); }
                if (html.length() > 100000 && html.contains("spark-students-app")) {
                    web.loadDataWithBaseURL(APP_URL, html, "text/html", "UTF-8", APP_URL);
                    return true;
                }
            } catch (Exception ignored) { }
            updatedFile().delete();
            updatedVersionFile().delete();
        }
        web.loadUrl(APP_URL);
        return false;
    }

    private File updatedFile() { return new File(getFilesDir(), "web_index.html"); }
    private File updatedVersionFile() { return new File(getFilesDir(), "web_version.txt"); }

    private int bundledVersion() {
        try (InputStream is = getAssets().open("version.txt")) { return Integer.parseInt(readAll(is).trim()); } catch (Exception e) { return 0; }
    }

    private int updatedVersion() {
        try (InputStream is = new FileInputStream(updatedVersionFile())) { return Integer.parseInt(readAll(is).trim()); } catch (Exception e) { return 0; }
    }

    private static String readAll(InputStream is) throws Exception {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[8192]; int n;
        while ((n = is.read(buf)) > 0) bo.write(buf, 0, n);
        return new String(bo.toByteArray(), "UTF-8");
    }

    private static String httpGet(String target) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(target).openConnection();
        c.setConnectTimeout(15000); c.setReadTimeout(30000);
        c.setRequestProperty("Cache-Control", "no-cache");
        if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
        try (InputStream is = c.getInputStream()) { return readAll(is); } finally { c.disconnect(); }
    }

    /** Returns {remote, active, downloaded}. Downloads the new web layer when remote > active. Runs on a background thread. */
    private int[] fetchUpdate() throws Exception {
        int cur = Math.max(bundledVersion(), updatedVersion());
        int remote = Integer.parseInt(httpGet(UPDATE_BASE + "version.txt?t=" + System.currentTimeMillis()).trim());
        if (remote <= cur) return new int[]{remote, cur, 0};
        String html = httpGet(UPDATE_BASE + "index.html?t=" + System.currentTimeMillis());
        if (html.length() < 100000 || !html.contains("spark-students-app")) throw new Exception("ملف التحديث غير صالح");
        File tmp = new File(getFilesDir(), "web_index.tmp");
        try (FileOutputStream fo = new FileOutputStream(tmp)) { fo.write(html.getBytes("UTF-8")); }
        File dst = updatedFile();
        if (dst.exists()) dst.delete();
        if (!tmp.renameTo(dst)) throw new Exception("تعذّر حفظ التحديث");
        try (FileOutputStream fo = new FileOutputStream(updatedVersionFile())) { fo.write(String.valueOf(remote).getBytes("UTF-8")); }
        return new int[]{remote, cur, 1};
    }

    private void autoCheckForUpdate() {
        new Thread(new Runnable() { @Override public void run() {
            try {
                int[] r = fetchUpdate();
                if (r[2] == 1) runOnUiThread(new Runnable() { @Override public void run() { web.evaluateJavascript("window.__updateReady && window.__updateReady()", null); } });
            } catch (Exception ignored) { }
        } }).start();
    }

    private String apkVersionName() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return ""; }
    }

    private boolean handleUrl(String url) {
        if (url.startsWith("file:///android_asset/")) return false;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (Exception ignored) { }
        return true;
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        // intentionally not saving WebView state (TransactionTooLargeException risk with a large page)
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("(window.__onBack && window.__onBack()) ? 'y' : 'n'", new ValueCallback<String>() {
            @Override public void onReceiveValue(String value) {
                if (value == null || !value.contains("y")) finish();
            }
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE) {
            if (fileCallback == null) return;
            Uri[] result = null;
            try {
                if (resultCode == RESULT_OK && data != null) {
                    java.util.ArrayList<Uri> uris = new java.util.ArrayList<Uri>();
                    if (data.getClipData() != null) for (int k = 0; k < data.getClipData().getItemCount(); k++) { Uri c = data.getClipData().getItemAt(k).getUri(); if (c != null) uris.add(c); }
                    if (uris.isEmpty() && data.getData() != null) uris.add(data.getData());
                    for (Uri u : uris) try { getContentResolver().takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION); } catch (Exception ignored) { }
                    if (!uris.isEmpty()) result = uris.toArray(new Uri[0]);
                }
            } catch (Exception ignored) { result = null; }
            try { fileCallback.onReceiveValue(result); } catch (Exception ignored) { }
            fileCallback = null;
        } else if (requestCode == REQ_SAVE) {
            boolean ok = false;
            if (resultCode == RESULT_OK && data != null && data.getData() != null && pendingSave != null) {
                try (OutputStream os = getContentResolver().openOutputStream(data.getData())) {
                    os.write(pendingSave);
                    ok = true;
                } catch (Exception e) {
                    ok = false;
                }
            }
            pendingSave = null;
            final boolean fok = ok;
            web.evaluateJavascript("window.__bridgeSaved && window.__bridgeSaved(" + fok + ")", null);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode == REQ_SMS) {
            smsPerm(hasSmsPermission());
            return;
        }
        if (requestCode != REQ_LOC) return;
        String id = pendingLocId; pendingLocId = null;
        if (id == null) return;
        boolean ok = false;
        for (int g : grantResults) if (g == PackageManager.PERMISSION_GRANTED) ok = true;
        if (ok) fetchLocation(id); else locResult(id, false, 0, 0, 0, "لم تسمح للتطبيق باستخدام الموقع. فعّله من إعدادات التطبيق");
    }

    @Override
    protected void onDestroy() { if (instance == this) instance = null; super.onDestroy(); }

    private File errFile() { return new File(getFilesDir(), "last_error.txt"); }

    void logError(String where, Throwable t) {
        try {
            StringBuilder sb = new StringBuilder();
            sb.append(new java.util.Date().toString()).append(" | v").append(apkVersionName()).append(" | Android ").append(Build.VERSION.RELEASE).append(" | ").append(Build.MODEL).append("\n").append(where).append("\n");
            if (t != null) { java.io.StringWriter sw = new java.io.StringWriter(); t.printStackTrace(new java.io.PrintWriter(sw)); String st = sw.toString(); sb.append(st.length() > 3000 ? st.substring(0, 3000) : st); }
            try (FileOutputStream fo = new FileOutputStream(errFile(), false)) { fo.write(sb.toString().getBytes("UTF-8")); }
        } catch (Throwable ignored) { }
    }

    private void installCrashLogger() {
        final Thread.UncaughtExceptionHandler prev = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler(new Thread.UncaughtExceptionHandler() {
            @Override public void uncaughtException(Thread th, Throwable ex) {
                logError("thread " + th.getName(), ex);
                if (th != Looper.getMainLooper().getThread()) return; // background-thread failure: log it, keep the app alive
                if (prev != null) prev.uncaughtException(th, ex);
            }
        });
    }

    private boolean hasSmsPermission() {
        return Build.VERSION.SDK_INT < 23 || checkSelfPermission(Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED;
    }

    /** Called from SmsSentReceiver (main thread). */
    void smsResult(String id, boolean ok, String err) {
        final String js = "window.__smsResult && window.__smsResult(" + JSONObject.quote(id) + "," + ok + "," + JSONObject.quote(err == null ? "" : err) + ")";
        runOnUiThread(new Runnable() { @Override public void run() { if (web != null) web.evaluateJavascript(js, null); } });
    }

    private void smsPerm(final boolean ok) {
        runOnUiThread(new Runnable() { @Override public void run() { if (web != null) web.evaluateJavascript("window.__smsPerm && window.__smsPerm(" + ok + ")", null); } });
    }

    private boolean hasLocPermission() {
        if (Build.VERSION.SDK_INT < 23) return true;
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private void locResult(String id, boolean ok, double lat, double lng, double acc, String err) {
        final String js = "window.__bridgeLoc && window.__bridgeLoc(" + JSONObject.quote(id) + "," + ok + "," + lat + "," + lng + "," + acc + "," + JSONObject.quote(err == null ? "" : err) + ")";
        runOnUiThread(new Runnable() { @Override public void run() { web.evaluateJavascript(js, null); } });
    }

    @SuppressWarnings("MissingPermission")
    private void fetchLocation(final String id) {
        final LocationManager lm = (LocationManager) getSystemService(LOCATION_SERVICE);
        if (lm == null) { locResult(id, false, 0, 0, 0, "خدمة الموقع غير متاحة"); return; }
        boolean gps = false, net = false;
        try { gps = lm.isProviderEnabled(LocationManager.GPS_PROVIDER); } catch (Exception ignored) { }
        try { net = lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER); } catch (Exception ignored) { }
        if (!gps && !net) { locResult(id, false, 0, 0, 0, "الموقع (GPS) مطفأ في الجوال. فعّله ثم حاول مرة أخرى"); return; }
        final boolean[] done = {false};
        final Location[] best = {null};
        try {
            for (String pr : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) {
                Location l = null;
                try { l = lm.getLastKnownLocation(pr); } catch (Exception ignored) { }
                if (l != null && System.currentTimeMillis() - l.getTime() < 60000 && (best[0] == null || l.getAccuracy() < best[0].getAccuracy())) best[0] = l;
            }
        } catch (Exception ignored) { }
        if (best[0] != null && best[0].getAccuracy() <= 50) { Location l = best[0]; locResult(id, true, l.getLatitude(), l.getLongitude(), l.getAccuracy(), null); return; }
        final Handler h = new Handler(Looper.getMainLooper());
        final LocationListener ll = new LocationListener() {
            @Override public void onLocationChanged(Location l) {
                if (done[0]) return;
                if (best[0] == null || l.getAccuracy() < best[0].getAccuracy()) best[0] = l;
                if (l.getAccuracy() <= 40) { done[0] = true; try { lm.removeUpdates(this); } catch (Exception ignored) { } locResult(id, true, l.getLatitude(), l.getLongitude(), l.getAccuracy(), null); }
            }
            @Override public void onStatusChanged(String p, int s, Bundle b) { }
            @Override public void onProviderEnabled(String p) { }
            @Override public void onProviderDisabled(String p) { }
        };
        try {
            if (gps) lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000, 0, ll, Looper.getMainLooper());
            if (net) lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 1000, 0, ll, Looper.getMainLooper());
        } catch (Exception e) { locResult(id, false, 0, 0, 0, "تعذّر تحديد الموقع"); return; }
        h.postDelayed(new Runnable() { @Override public void run() {
            if (done[0]) return;
            done[0] = true;
            try { lm.removeUpdates(ll); } catch (Exception ignored) { }
            Location l = best[0];
            if (l != null) locResult(id, true, l.getLatitude(), l.getLongitude(), l.getAccuracy(), null);
            else locResult(id, false, 0, 0, 0, "تعذّر تحديد الموقع. اقترب من نافذة أو مكان مفتوح وحاول مجدداً");
        } }, 20000);
    }

    private class Bridge {
        @JavascriptInterface
        public String versionInfo() {
            try {
                JSONObject o = new JSONObject();
                o.put("bundled", bundledVersion());
                o.put("active", Math.max(bundledVersion(), updatedVersion()));
                o.put("pending", hasUpdate());
                o.put("apk", apkVersionName());
                return o.toString();
            } catch (Exception e) { return "{}"; }
        }

        /** The file picker offers every file type (the page checks that this method exists). */
        @JavascriptInterface
        public boolean pickAny() { return true; }

        @JavascriptInterface
        public void checkUpdate(final String id) {
            new Thread(new Runnable() { @Override public void run() {
                String js;
                try {
                    int[] r = fetchUpdate();
                    js = "window.__updateCheck(" + JSONObject.quote(id) + ",true," + r[0] + "," + r[1] + "," + (r[2] == 1) + ",\"\")";
                } catch (Exception e) {
                    js = "window.__updateCheck(" + JSONObject.quote(id) + ",false,0,0,false," + JSONObject.quote(String.valueOf(e.getMessage())) + ")";
                }
                final String fjs = js;
                runOnUiThread(new Runnable() { @Override public void run() { web.evaluateJavascript(fjs, null); } });
            } }).start();
        }

        @JavascriptInterface
        public void applyUpdate() {
            runOnUiThread(new Runnable() { @Override public void run() { loadApp(); } });
        }

        @JavascriptInterface
        public String lastError() {
            try { if (!errFile().exists()) return ""; try (InputStream is = new FileInputStream(errFile())) { return readAll(is); } } catch (Throwable e) { return ""; }
        }

        @JavascriptInterface
        public void clearError() { try { errFile().delete(); } catch (Throwable ignored) { } }

        @JavascriptInterface
        public String smsSupport() {
            boolean tel = getPackageManager().hasSystemFeature(PackageManager.FEATURE_TELEPHONY);
            return "{\"telephony\":" + tel + ",\"perm\":" + hasSmsPermission() + "}";
        }

        @JavascriptInterface
        public void smsPermission() {
            runOnUiThread(new Runnable() { @Override public void run() {
                if (hasSmsPermission() && (Build.VERSION.SDK_INT < 23 || checkSelfPermission(Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED)) { smsPerm(true); return; }
                requestPermissions(new String[]{Manifest.permission.SEND_SMS, Manifest.permission.READ_PHONE_STATE}, REQ_SMS);
            } });
        }

        @JavascriptInterface
        public String simList() {
            try {
                JSONArray arr = new JSONArray();
                if (Build.VERSION.SDK_INT < 22 || checkSelfPermission(Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED) return arr.toString();
                android.telephony.SubscriptionManager sm = android.telephony.SubscriptionManager.from(MainActivity.this);
                java.util.List<android.telephony.SubscriptionInfo> l = sm.getActiveSubscriptionInfoList();
                if (l != null) for (android.telephony.SubscriptionInfo i : l) {
                    JSONObject o = new JSONObject();
                    o.put("id", i.getSubscriptionId());
                    o.put("slot", i.getSimSlotIndex() + 1);
                    o.put("name", String.valueOf(i.getDisplayName()));
                    o.put("carrier", String.valueOf(i.getCarrierName()));
                    arr.put(o);
                }
                return arr.toString();
            } catch (Exception e) { return "[]"; }
        }

        @JavascriptInterface
        public void sendSms(final String id, final String phone, final String text) { sendSmsSim(id, phone, text, -1); }

        @JavascriptInterface
        public void sendSmsSim(final String id, final String phone, final String text, final int subId) {
            new Thread(new Runnable() { @Override public void run() {
                try {
                    if (!hasSmsPermission()) throw new Exception("لم تُمنح صلاحية إرسال الرسائل");
                    if (phone == null || phone.trim().length() < 5 || text == null || text.trim().length() == 0) throw new Exception("رقم أو نص غير صالح");
                    android.telephony.SmsManager sm = (subId >= 0 && Build.VERSION.SDK_INT >= 22) ? android.telephony.SmsManager.getSmsManagerForSubscriptionId(subId) : android.telephony.SmsManager.getDefault();
                    java.util.ArrayList<String> parts = sm.divideMessage(text);
                    Intent in = new Intent(MainActivity.this, SmsSentReceiver.class);
                    in.setAction("org.spark.students.SMS_SENT");
                    in.putExtra("id", id);
                    android.app.PendingIntent pi = android.app.PendingIntent.getBroadcast(MainActivity.this, Math.abs(id.hashCode()), in,
                            android.app.PendingIntent.FLAG_UPDATE_CURRENT | android.app.PendingIntent.FLAG_IMMUTABLE);
                    java.util.ArrayList<android.app.PendingIntent> sent = new java.util.ArrayList<android.app.PendingIntent>();
                    for (int i = 0; i < parts.size() - 1; i++) sent.add(null);
                    sent.add(pi);
                    sm.sendMultipartTextMessage(phone.trim(), null, parts, sent, null);
                } catch (Throwable e) {
                    logError("sendSms", e);
                    smsResult(id, false, String.valueOf(e.getMessage()));
                }
            } }).start();
        }

        @JavascriptInterface
        public void getLocation(final String id) {
            runOnUiThread(new Runnable() { @Override public void run() {
                if (hasLocPermission()) { fetchLocation(id); return; }
                pendingLocId = id;
                requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_LOC);
            } });
        }

        @JavascriptInterface
        public void request(final String id, final String url, final String body) {
            new Thread(new Runnable() { @Override public void run() {
                boolean ok = false;
                String text;
                try {
                    text = post(url, body);
                    ok = true;
                } catch (Exception e) {
                    text = String.valueOf(e.getMessage());
                }
                final String js = "window.__bridgeResolve(" + JSONObject.quote(id) + "," + ok + "," + JSONObject.quote(text) + ")";
                runOnUiThread(new Runnable() { @Override public void run() { web.evaluateJavascript(js, null); } });
            } }).start();
        }

        @JavascriptInterface
        public void saveFile(String base64, String filename, String mime) {
            try {
                pendingSave = Base64.decode(base64, Base64.DEFAULT);
            } catch (Exception e) {
                pendingSave = null;
                return;
            }
            final String fName = filename, fMime = mime;
            runOnUiThread(new Runnable() { @Override public void run() {
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(fMime);
                i.putExtra(Intent.EXTRA_TITLE, fName);
                try {
                    startActivityForResult(i, REQ_SAVE);
                } catch (ActivityNotFoundException e) {
                    Toast.makeText(MainActivity.this, "لا يوجد تطبيق لحفظ الملفات", Toast.LENGTH_LONG).show();
                }
            } });
        }

        @JavascriptInterface
        public void openExternal(final String url) {
            runOnUiThread(new Runnable() { @Override public void run() {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception ignored) { }
            } });
        }
    }

    private static String post(String target, String body) throws Exception {
        URL url = new URL(target);
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        c.setConnectTimeout(20000);
        c.setReadTimeout(60000);
        c.setInstanceFollowRedirects(false);
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        c.setRequestProperty("Content-Type", "text/plain;charset=utf-8");
        byte[] out = body.getBytes("UTF-8");
        c.setFixedLengthStreamingMode(out.length);
        try (OutputStream os = c.getOutputStream()) { os.write(out); }
        int code = c.getResponseCode();
        int hops = 0;
        // Apps Script answers POST with a 302 to script.googleusercontent.com; follow it with GET
        while ((code == 301 || code == 302 || code == 303 || code == 307 || code == 308) && hops++ < 5) {
            String loc = c.getHeaderField("Location");
            c.disconnect();
            if (loc == null) break;
            c = (HttpURLConnection) new URL(url, loc).openConnection();
            c.setConnectTimeout(20000);
            c.setReadTimeout(60000);
            c.setInstanceFollowRedirects(false);
            c.setRequestMethod("GET");
            code = c.getResponseCode();
        }
        InputStream is = code >= 400 ? c.getErrorStream() : c.getInputStream();
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        if (is != null) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = is.read(buf)) > 0) bo.write(buf, 0, n);
            is.close();
        }
        c.disconnect();
        if (code >= 400) throw new Exception("HTTP " + code);
        return new String(bo.toByteArray(), "UTF-8");
    }
}
