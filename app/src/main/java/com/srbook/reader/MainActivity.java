package com.srbook.reader;

import android.app.Activity;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.BatteryManager;
import android.os.Bundle;
import android.util.Base64;
import android.view.ActionMode;
import android.view.KeyEvent;
import android.view.Menu;
import android.view.MenuInflater;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.PopupMenu;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;

import org.json.JSONObject;

/**
 * 尺素（srBook Reader）—— 一个本地优先的 WebView 壳。
 * 资源全部来自 APK 内置 assets/（reader.html、reader.css、reader.js、seed.js、st-import.js）。默认离线；
 * 只有用户在 App 里主动点「检查更新」时才访问 GitHub Releases API，没有后台网络请求。
 * 用 https://srbook.local/ 这个虚拟源承载页面，保证 localStorage / IndexedDB 有稳定源。
 */
public class MainActivity extends Activity {
    private static final String APP_ORIGIN = "https://srbook.local";
    private static final int REQ_FILE = 1001;
    private static final int REQ_SAVE_FILE = 1002;
    private static final int COLOR_PAPER = 0xFFF4EEE3;
    private static final int COLOR_WHITE = 0xFFFAF9F6;
    private static final int COLOR_DARK = 0xFF141312;

    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;
    private boolean immersiveMode = false;
    /** 音量键翻页只在阅读页且用户开启设置时由网页置为 true；不拦截系统音量键的其它场景。 */
    private volatile boolean volumeKeysEnabled = false;
    /** 网页正选中正文时，用不绘制的 ActionMode 替换系统浮动文字菜单；输入框的剪贴板菜单不受影响。 */
    private volatile boolean selectionMenuSuppressed = false;
    /** 备份/笔记导出用的原生写文件通道（ACTION_CREATE_DOCUMENT → 分块写入）。 */
    private final Object saveLock = new Object();
    private OutputStream saveOut = null;
    private String saveError = "";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        applySystemBars(COLOR_PAPER, true);

        webView = new WebView(this);
        webView.setBackgroundColor(COLOR_PAPER);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        if (Build.VERSION.SDK_INT >= 19) {
            WebView.setWebContentsDebuggingEnabled(true);
        }

        webView.addJavascriptInterface(new NativeBridge(), "SrBookNative");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && "srbook.local".equals(uri.getHost())) {
                    return serveAsset(uri.getPath());
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                // 只允许留在本地阅读器里，不跳外部网站
                return uri == null || !"srbook.local".equals(uri.getHost());
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> filePathCallback, FileChooserParams fileChooserParams) {
                if (fileCallback != null) {
                    fileCallback.onReceiveValue(null);
                }
                fileCallback = filePathCallback;
                Intent intent;
                try {
                    intent = fileChooserParams.createIntent();
                } catch (Exception e) {
                    intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                }
                try {
                    startActivityForResult(intent, REQ_FILE);
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });

        setContentView(webView);
        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(APP_ORIGIN + "/reader.html");
        }
    }

    /**
     * 保留 WebView 的文字选区与拖动手柄，但不绘制系统自带的浮动菜单。
     * 不能直接返回 null：Chromium 会把 ActionMode 启动失败当成选区界面不可用，并清掉选区。
     */
    @Override
    public ActionMode onWindowStartingActionMode(ActionMode.Callback callback, int type) {
        if (selectionMenuSuppressed && type == ActionMode.TYPE_FLOATING && callback != null) {
            return new NoOpActionMode(this, callback);
        }
        return super.onWindowStartingActionMode(callback, type);
    }

    /** 页面里切换阅读主题时，同时把系统状态栏/导航栏也换色（纯装饰，失败不影响阅读）。 */
    private final class NativeBridge {
        @JavascriptInterface
        public void setTheme(final String theme) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if ("dark".equals(theme)) {
                        applySystemBars(COLOR_DARK, false);
                    } else if ("white".equals(theme)) {
                        applySystemBars(COLOR_WHITE, true);
                    } else {
                        applySystemBars(COLOR_PAPER, true);
                    }
                }
            });
        }

        /** 阅读页是否隐藏系统状态栏/导航栏（只隐藏系统栏；App 内菜单由网页自己淡入）。 */
        @JavascriptInterface
        public void setImmersive(final boolean hidden) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    applyImmersive(hidden);
                }
            });
        }

        /** 右上角自绘电量用；不需要任何权限。失败返回 -1，网页会退回到 navigator.getBattery 或 --%。 */
        @JavascriptInterface
        public int getBatteryPercent() {
            return readBatteryPercent();
        }

        /** 阅读时保持亮屏；不需要权限。 */
        @JavascriptInterface
        public void setKeepScreenOn(final boolean on) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (webView != null) webView.setKeepScreenOn(on);
                }
            });
        }

        /** 打开/关闭音量键翻页拦截（默认关闭，不抢占系统音量键）。 */
        @JavascriptInterface
        public void setVolumeKeysEnabled(boolean enabled) {
            volumeKeysEnabled = enabled;
        }

        /** 网页的正文选区状态变化时调用：true 时屏蔽系统浮动文字选择菜单，false 时恢复输入框的剪贴板菜单。 */
        @JavascriptInterface
        public void setSelectionMenuSuppressed(boolean suppressed) {
            selectionMenuSuppressed = suppressed;
        }

        /** 第一步：弹系统「保存到」界面，选好位置后回调 window.__srbookNativeSave.onPicked(ok, message)。 */
        @JavascriptInterface
        public void saveFileStart(final String fileName, final String mime) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                        intent.addCategory(Intent.CATEGORY_OPENABLE);
                        intent.setType(mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
                        intent.putExtra(Intent.EXTRA_TITLE, fileName == null ? "chisu-export" : fileName);
                        startActivityForResult(intent, REQ_SAVE_FILE);
                    } catch (Exception e) {
                        notifySavePicked(false, "无法打开系统保存界面");
                    }
                }
            });
        }

        /** 后续步骤：网页把文件内容按 base64 分块送进来，原生侧逐块写入刚选定的文件。 */
        @JavascriptInterface
        public void saveFileChunk(String base64) {
            synchronized (saveLock) {
                if (saveOut == null) { saveError = "还没有选择保存位置"; return; }
                try {
                    byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                    saveOut.write(bytes);
                } catch (Exception e) {
                    saveError = "写入失败，可能是存储空间不足或位置不可写";
                }
            }
        }

        @JavascriptInterface
        public void saveFileEnd() {
            boolean ok;
            String error;
            synchronized (saveLock) {
                ok = saveOut != null && saveError.isEmpty();
                error = saveError;
                try { if (saveOut != null) saveOut.close(); } catch (Exception e) { ok = false; if (error.isEmpty()) error = "关闭文件失败"; }
                saveOut = null;
                saveError = "";
            }
            notifySaveEnd(ok, ok ? "" : (error.isEmpty() ? "没有可写入的文件" : error));
        }

        @JavascriptInterface
        public void saveFileAbort() {
            synchronized (saveLock) {
                try { if (saveOut != null) saveOut.close(); } catch (Exception e) { /* ignore */ }
                saveOut = null;
                saveError = "";
            }
        }

        /** 只允许打开尺素自己的 GitHub Releases 页面，其余 URL 一律忽略。 */
        @JavascriptInterface
        public void openUrl(final String url) {
            if (url == null || !url.startsWith("https://github.com/lliysp/chisu/releases")) return;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                        intent.addCategory(Intent.CATEGORY_BROWSABLE);
                        startActivity(intent);
                    } catch (Exception e) {
                        Toast.makeText(MainActivity.this, "没有找到可用的浏览器", Toast.LENGTH_SHORT).show();
                    }
                }
            });
        }
    }

    private void evalJs(final String js) {
        // saveFileEnd 等桥方法是在 JavaBridge 线程被调用的，WebView 操作必须切回 UI 线程
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (webView != null) webView.evaluateJavascript(js, null);
            }
        });
    }
    private void notifySavePicked(boolean ok, String message) {
        evalJs("window.__srbookNativeSave && window.__srbookNativeSave.onPicked && window.__srbookNativeSave.onPicked("
                + ok + "," + JSONObject.quote(message == null ? "" : message) + ")");
    }
    private void notifySaveEnd(boolean ok, String message) {
        evalJs("window.__srbookNativeSaveEnd && window.__srbookNativeSaveEnd("
                + ok + "," + JSONObject.quote(message == null ? "" : message) + ")");
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int code = event.getKeyCode();
        if (volumeKeysEnabled && (code == KeyEvent.KEYCODE_VOLUME_DOWN || code == KeyEvent.KEYCODE_VOLUME_UP)) {
            if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
                String dir = code == KeyEvent.KEYCODE_VOLUME_DOWN ? "down" : "up";
                if (webView != null) {
                    webView.evaluateJavascript("window.__readerVolumeKey && window.__readerVolumeKey('" + dir + "')", null);
                }
            }
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    @SuppressWarnings("deprecation")
    private void applyImmersive(boolean hidden) {
        immersiveMode = hidden;
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams attrs = window.getAttributes();
            int cutoutMode = hidden
                    ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                    : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT;
            if (attrs.layoutInDisplayCutoutMode != cutoutMode) {
                attrs.layoutInDisplayCutoutMode = cutoutMode;
                window.setAttributes(attrs);
            }
        }
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                int bars = WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars();
                if (hidden) {
                    // 让 WebView 真正铺进隐藏后的状态栏区域；否则 Android 16 会留下 36dp 的黑色顶带。
                    window.setDecorFitsSystemWindows(false);
                    controller.hide(bars);
                } else {
                    controller.show(bars);
                    window.setDecorFitsSystemWindows(true);
                }
            }
        } else {
            View decor = window.getDecorView();
            int flags = decor.getSystemUiVisibility();
            int layoutFlags = View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
            int immersiveFlags = View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY;
            if (hidden) flags |= layoutFlags | immersiveFlags;
            else flags &= ~(layoutFlags | immersiveFlags);
            decor.setSystemUiVisibility(flags);
        }
    }

    private int readBatteryPercent() {
        try {
            BatteryManager bm = (BatteryManager) getSystemService(BATTERY_SERVICE);
            if (bm != null) {
                int level = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
                if (level >= 0 && level <= 100) return level;
            }
        } catch (Exception e) { /* 某些 ROM 不提供这个属性，继续用 sticky broadcast */ }
        try {
            Intent battery = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            if (battery != null) {
                int level = battery.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
                int scale = battery.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
                if (level >= 0 && scale > 0) {
                    return Math.max(0, Math.min(100, Math.round(level * 100f / scale)));
                }
            }
        } catch (Exception e) { /* ignore */ }
        return -1;
    }

    private void applySystemBars(int color, boolean lightStatusIcons) {
        Window window = getWindow();
        window.setStatusBarColor(color);
        window.setNavigationBarColor(color);
        if (webView != null) {
            webView.setBackgroundColor(color);
        }
        if (Build.VERSION.SDK_INT >= 23) {
            View decor = window.getDecorView();
            int flags = decor.getSystemUiVisibility();
            if (lightStatusIcons) {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            } else {
                flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            }
            if (Build.VERSION.SDK_INT >= 26) {
                if (lightStatusIcons) {
                    flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                } else {
                    flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                }
            }
            decor.setSystemUiVisibility(flags);
        }
        // setSystemUiVisibility 会覆盖旧系统的全屏位；主题切换后把阅读沉浸状态补回来。
        if (immersiveMode) applyImmersive(true);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && immersiveMode) applyImmersive(true);
    }

    private WebResourceResponse serveAsset(String path) {
        if (path == null || path.isEmpty() || "/".equals(path)) {
            path = "/reader.html";
        }
        String clean = path.startsWith("/") ? path.substring(1) : path;
        int q = clean.indexOf('?');
        if (q >= 0) clean = clean.substring(0, q);
        if (clean.contains("..") || clean.contains("\\")) {
            return notFound();
        }
        try {
            InputStream is = getAssets().open(clean);
            String mime = mimeOf(clean);
            String encoding = isText(mime) ? "utf-8" : null;
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-cache");
            return new WebResourceResponse(mime, encoding, 200, "OK", headers, is);
        } catch (IOException e) {
            return notFound();
        }
    }

    private WebResourceResponse notFound() {
        return new WebResourceResponse(
                "text/plain", "utf-8", 404, "Not Found",
                new HashMap<String, String>(),
                new ByteArrayInputStream("Not found".getBytes())
        );
    }

    private static boolean isText(String mime) {
        return mime.startsWith("text/") || mime.contains("javascript") || mime.contains("json") || mime.contains("svg");
    }

    private static String mimeOf(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html") || p.endsWith(".htm")) return "text/html";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".js")) return "application/javascript";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".woff")) return "font/woff";
        if (p.endsWith(".ttf")) return "font/ttf";
        if (p.endsWith(".otf")) return "font/otf";
        return "application/octet-stream";
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_SAVE_FILE) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                try {
                    OutputStream out = getContentResolver().openOutputStream(data.getData(), "w");
                    if (out == null) throw new IOException("no stream");
                    synchronized (saveLock) {
                        saveOut = out;
                        saveError = "";
                    }
                    notifySavePicked(true, "");
                } catch (Exception e) {
                    synchronized (saveLock) { saveOut = null; }
                    notifySavePicked(false, "无法写入所选位置");
                }
            } else {
                notifySavePicked(false, "已取消保存");
            }
            return;
        }
        if (requestCode == REQ_FILE) {
            if (fileCallback == null) {
                super.onActivityResult(requestCode, resultCode, data);
                return;
            }
            Uri[] results = null;
            if (resultCode == RESULT_OK) {
                results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
                if ((results == null || results.length == 0) && data != null && data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
            }
            fileCallback.onReceiveValue(results);
            fileCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onBackPressed() {
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        // 让网页自己先处理（关闭设置/目录/回到书架）；网页返回 '0' 时才退出 App
        webView.evaluateJavascript(
                "(function(){try{return window.__readerBack?window.__readerBack():'0';}catch(e){return '0';}})()",
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String value) {
                        boolean handled = value != null && value.contains("1");
                        if (!handled) {
                            finish();
                        }
                    }
                }
        );
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        if (webView != null) {
            webView.saveState(outState);
        }
        super.onSaveInstanceState(outState);
    }

    @Override
    protected void onPause() {
        if (webView != null) {
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
        }
    }

    @Override
    protected void onDestroy() {
        volumeKeysEnabled = false;
        selectionMenuSuppressed = false;
        synchronized (saveLock) {
            try { if (saveOut != null) saveOut.close(); } catch (Exception e) { /* ignore */ }
            saveOut = null;
        }
        if (webView != null) {
            webView.setWebChromeClient(null);
            webView.setWebViewClient(null);
            webView.removeJavascriptInterface("SrBookNative");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private static final class NoOpActionMode extends ActionMode {
        private final Activity activity;
        private final Callback callback;
        private final Menu menu;
        private boolean finished = false;

        NoOpActionMode(Activity activity, Callback callback) {
            this.activity = activity;
            this.callback = callback;
            this.menu = new PopupMenu(activity, activity.findViewById(android.R.id.content)).getMenu();
            setType(ActionMode.TYPE_FLOATING);
        }

        @Override
        public void finish() {
            if (finished) return;
            finished = true;
            callback.onDestroyActionMode(this);
        }

        @Override public Menu getMenu() { return menu; }
        @Override public View getCustomView() { return null; }
        @Override public MenuInflater getMenuInflater() { return new MenuInflater(activity); }
        @Override public CharSequence getTitle() { return null; }
        @Override public CharSequence getSubtitle() { return null; }
        @Override public void setTitle(CharSequence title) { }
        @Override public void setTitle(int resId) { }
        @Override public void setSubtitle(CharSequence subtitle) { }
        @Override public void setSubtitle(int resId) { }
        @Override public void setCustomView(View view) { }
        @Override public void invalidate() { }
    }
}
