package com.wordsteps.study;

import android.app.Activity;
import android.content.Intent;
import android.content.res.AssetManager;
import android.net.Uri;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.util.Base64;
import android.webkit.*;
import android.widget.Toast;
import org.json.*;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.*;
import java.util.concurrent.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.HttpsURLConnection;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String PAGE = "https://" + HOST + "/wordsteps.html";
    private static final String DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    private static final String KEY_ALIAS = "wordsteps.api.key";
    private static final int PICK = 1, SAVE = 2;
    private final ExecutorService worker = Executors.newFixedThreadPool(6);
    private WebView web;
    private TextToSpeech speech;
    private boolean speechReady;
    private ValueCallback<Uri[]> fileResult;
    private byte[] pendingExport;
    private volatile String apiKey = "";
    private GenerationLog journal;
    private volatile GenerationService.Run run;

    @Override public void onCreate(Bundle savedState) {
        super.onCreate(savedState);
        getWindow().setStatusBarColor(0xff345744);
        getWindow().setNavigationBarColor(0xfff8f7f4);
        apiKey = readKey();
        journal = new GenerationLog(this);
        speech = new TextToSpeech(this, result -> {
            speechReady = result == TextToSpeech.SUCCESS && speech != null
                && speech.setLanguage(Locale.US) >= TextToSpeech.LANG_AVAILABLE;
        });
        web = new WebView(this);
        web.setBackgroundColor(0xfff8f7f4);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true); // Let file inputs read URIs granted by Android's document picker.
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.addJavascriptInterface(new Bridge(), "WordStepsNative");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !isLocal(request.getUrl());
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!isLocal(uri)) return unavailable();
                String name = uri.getPath();
                String type;
                switch (name == null ? "" : name) {
                    case "/wordsteps.html": type = "text/html"; break;
                    case "/wordsteps.css": type = "text/css"; break;
                    case "/wordsteps.js":
                    case "/mobile.js": type = "text/javascript"; break;
                    default: return unavailable();
                }
                try {
                    WebResourceResponse response = new WebResourceResponse(type, "utf-8", getAssets().open(name.substring(1)));
                    response.setResponseHeaders(Collections.singletonMap("Content-Security-Policy",
                        "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-src 'none'"));
                    return response;
                } catch (IOException error) {
                    return unavailable();
                }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams config) {
                if (fileResult != null) fileResult.onReceiveValue(null);
                fileResult = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try { startActivityForResult(intent, PICK); }
                catch (Exception error) {
                    fileResult = null;
                    callback.onReceiveValue(null);
                    message("找不到文件选择器。");
                }
                return true;
            }
        });
        setContentView(web);
        web.loadUrl(PAGE);
    }

    private static boolean isLocal(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getHost()) && uri.getPort() == -1;
    }

    private static WebResourceResponse unavailable() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
            Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent result) {
        super.onActivityResult(requestCode, resultCode, result);
        Uri uri = resultCode == RESULT_OK && result != null ? result.getData() : null;
        if (requestCode == PICK && fileResult != null) {
            fileResult.onReceiveValue(uri == null ? null : new Uri[]{uri});
            fileResult = null;
        } else if (requestCode == SAVE) {
            byte[] contents = pendingExport;
            pendingExport = null;
            if (uri == null || contents == null) return;
            worker.execute(() -> {
                try (OutputStream stream = getContentResolver().openOutputStream(uri, "wt")) {
                    if (stream == null) throw new IOException();
                    stream.write(contents);
                    message("词表已保存。");
                } catch (IOException error) { message("无法保存词表。"); }
            });
        }
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("Boolean(window.wordStepsCloseDialog && window.wordStepsCloseDialog())", result -> {
            if (!"true".equals(result)) {
                if (run != null) moveTaskToBack(true);
                else super.onBackPressed();
            }
        });
    }

    private final class Bridge {
        private final StudyStore study = new StudyStore(MainActivity.this);
        @JavascriptInterface public int studyCount() { return study.count(); }
        @JavascriptInterface public String studyPart(int index) { return study.read(index); }
        @JavascriptInterface public String studyDetails(int start) { return study.details(start); }
        @JavascriptInterface public boolean saveStudy(int count, String changes, String edits) {
            return study.commit(count, changes, edits);
        }
        @JavascriptInterface public String pendingJob() { return journal.read("job"); }
        @JavascriptInterface public String cachedPassage(int index) { return journal.passage(index); }
        @JavascriptInterface public boolean uncertainJob() { return journal.uncertain(); }
        @JavascriptInterface public void forgetJob() { if (run == null) journal.clear(); }
        @JavascriptInterface public boolean notificationsEnabled() {
            return getSystemService(android.app.NotificationManager.class).areNotificationsEnabled();
        }
        @JavascriptInterface public void enableNotifications() {
            if (android.os.Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != 0)
                runOnUiThread(() -> requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},83));
        }
        @JavascriptInterface public String cachedResult(String path, String body) {
            return journal.read(path + ":" + body);
        }
        @JavascriptInterface public String beginJob(String spec) {
            if (apiKey.isEmpty()) return "请先在 AI 设置中填写 DeepSeek 密钥。";
            try {
                JSONObject job = new JSONObject(spec);
                journal.begin(spec);
                run = GenerationService.begin(MainActivity.this,job.getString("kind"),job.getInt("total"));
                return "";
            } catch (Exception e) { return "无法启动后台服务，请回到词间后重试。"; }
        }
        @JavascriptInterface public void jobProgress(int value) {
            GenerationService.Run active = run;
            if (active != null) active.progress(value);
        }
        @JavascriptInterface public void pauseJob() {
            GenerationService.Run active = run;
            if (active != null) active.halt();
        }
        @JavascriptInterface public void endJob(boolean clear, String message) {
            GenerationService.finish(run,message);
            run = null;
            if (clear) journal.clear();
        }
        @JavascriptInterface public boolean hasApiKey() { return !apiKey.isEmpty(); }

        @JavascriptInterface public void speak(String word) {
            runOnUiThread(() -> {
                if (!speechReady) { message("请在安卓设置中启用英语文字转语音。"); return; }
                speech.speak(word, TextToSpeech.QUEUE_FLUSH, null, "wordsteps");
            });
        }

        @JavascriptInterface public void request(int id, String path, String body, boolean approvedRetry) {
            worker.execute(() -> {
                try {
                    if ("/import/docx".equals(path) || "/import/xlsx".equals(path)) {
                        if (body.length() > 16 * 1024 * 1024) throw new IOException("文件过大，请拆分后导入。");
                        JSONArray rows = OfficeFiles.read(Base64.decode(body, Base64.DEFAULT), path.endsWith("xlsx"));
                        reply(id, 200, new JSONObject().put("rows", rows));
                    } else if ("/api/settings".equals(path)) {
                        String value = new JSONObject(body).getString("key").trim();
                        try {
                            storeKey(value);
                            apiKey = value;
                            reply(id, 200, new JSONObject());
                        } catch (Exception error) {
                            replyError(id, 500, "密钥保存失败，请重试。");
                        }
                    } else if ("/api/passage".equals(path) || "/api/repair-list".equals(path)
                        || "/api/repair-and-generate".equals(path)) {
                        if (apiKey.isEmpty()) { replyError(id, 503, "请先在 AI 设置中填写 DeepSeek 密钥。"); return; }
                        GenerationService.Run task = run;
                        if (task == null || task.stopped) throw new IOException("任务已暂停。");
                        String key = path + ":" + body;
                        String cached = journal.read(key);
                        if (cached != null && !(cached.isEmpty() && approvedRetry)) {
                            if (cached.isEmpty()) throw new IOException("上一批请求的计费状态未知，请确认后重试。");
                            JSONObject saved = new JSONObject(cached);
                            saved.remove("_usage");
                            reply(id,200,saved);
                            return;
                        }
                        for (int attempt = 0; ; attempt++) {
                            task.awaitNetwork();
                            try {
                                sendToDeepSeek(id,path,new JSONObject(body),key,task);
                                break;
                            } catch (IOException error) {
                                if (journal.read(key) != null) {
                                    task.awaitNetwork();
                                    throw new IOException("请求已发出但未收到完整结果，已暂停以避免重复计费。");
                                }
                                if (attempt >= 2) throw error;
                                Thread.sleep(1500);
                            }
                        }
                    } else replyError(id, 404, "此功能在当前版本不可用。");
                } catch (Exception error) {
                    String detail = error.getMessage();
                    replyError(id, run != null ? 503 : 502, detail == null ? "处理失败，请重试。" : detail);
                }
            });
        }

        @JavascriptInterface public void exportText(String name, String text) {
            worker.execute(() -> saveDocument(name, ".txt", "text/plain", text.getBytes(StandardCharsets.UTF_8)));
        }

        private void saveDocument(String title, String suffix, String type, byte[] bytes) {
            String name = title.replaceAll("[\\\\/:*?\"<>|]", "_");
            runOnUiThread(() -> {
                if (pendingExport != null || isFinishing()) return;
                pendingExport = bytes;
                try {
                    startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType(type)
                        .putExtra(Intent.EXTRA_TITLE, name + suffix), SAVE);
                } catch (Exception error) {
                    pendingExport = null;
                    message("找不到文件保存位置。");
                }
            });
        }

        @JavascriptInterface public void exportWord(String body) {
            worker.execute(() -> {
                try {
                    JSONObject project = new JSONObject(body);
                    byte[] bytes = OfficeFiles.write(project);
                    saveDocument(project.optString("name", "我的词库"), " 词汇表.docx", DOCX, bytes);
                } catch (Exception error) { message("无法生成 Word 词表。"); }
            });
        }
    }

    void networkStatus(boolean online) {
        runOnUiThread(() -> {
            if (web != null) web.evaluateJavascript("window.wordStepsNetwork?.(" + online + ")",null);
        });
    }
    private void sendToDeepSeek(int id, String path, JSONObject body, String key, GenerationService.Run task) throws Exception {
        JSONObject prompts;
        try (InputStream stream = getAssets().open("prompts.json")) {
            prompts = new JSONObject(new String(readBytes(stream, 65536), StandardCharsets.UTF_8));
        }
        boolean translate = body.has("original");
        String promptKey = translate ? "translate-passage" : path.substring("/api/".length());
        int max;
        if (path.endsWith("passage")) {
            max = Math.min(8192, 1024 + 96 * body.getJSONArray("words").length());
            if (translate) body = new JSONObject().put("original", body.getJSONArray("original"));
        } else {
            max = path.endsWith("repair-list") ? 2048 : 4096;
        }
        JSONObject payload = new JSONObject().put("model", "deepseek-flash")
            .put("thinking", new JSONObject().put("type", "disabled"))
            .put("response_format", new JSONObject().put("type", "json_object"))
            .put("max_tokens", max)
            .put("messages", new JSONArray()
                .put(new JSONObject().put("role", "system").put("content", prompts.getString(promptKey)))
                .put(new JSONObject().put("role", "user").put("content", body.toString())));
        HttpsURLConnection connection = (HttpsURLConnection) new URL("https://api.deepseek.com/chat/completions").openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(120000);
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setRequestProperty("Authorization", "Bearer " + apiKey);
            byte[] bytes = payload.toString().getBytes(StandardCharsets.UTF_8);
            connection.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream stream = connection.getOutputStream()) {
                if (task.stopped) throw new IOException("后台任务已暂停。");
                journal.write(key,"");
                stream.write(bytes);
            }
            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) {
                if (status >= 400 && status < 500) journal.remove(key);
                String detail = "";
                if (status == 400) {
                    try (InputStream stream = connection.getErrorStream()) {
                        if (stream != null) {
                            JSONObject packet = new JSONObject(new String(readBytes(stream, 65536), StandardCharsets.UTF_8));
                            String message = packet.getJSONObject("error").optString("message", "").trim();
                            if (!apiKey.isEmpty()) message = message.replace(apiKey, "***");
                            message = message.replaceAll("(?i)sk-[a-z0-9_-]+", "***");
                            detail = message.substring(0, Math.min(240, message.length()));
                        }
                    } catch (IOException | JSONException ignored) { /* Keep the HTTP status for non-JSON responses. */ }
                }
                replyError(id, status >= 400 && status < 600 ? status : 502,
                    "DeepSeek 请求失败（HTTP " + status + "）" + (detail.isEmpty() ? "。" : "：" + detail));
                return;
            }
            try (InputStream stream = connection.getInputStream()) {
                JSONObject packet = new JSONObject(new String(readBytes(stream, 4 * 1024 * 1024), StandardCharsets.UTF_8));
                JSONObject parsed;
                String content = "";
                try {
                    content = packet.getJSONArray("choices").getJSONObject(0)
                        .getJSONObject("message").getString("content");
                    parsed = new JSONObject(content);
                } catch (JSONException error) {
                    if (!"/api/repair-and-generate".equals(path)) {
                        reply(id, 502, new JSONObject().put("error", "DeepSeek 返回内容无法解析。").put("_usage", packet.opt("usage")));
                        return;
                    }
                    // Journal the response so a restart cannot silently resend a paid batch.
                    parsed = new JSONObject().put("_partialContent", content);
                }
                parsed.put("_usage", packet.opt("usage"));
                journal.write(key,parsed.toString());
                reply(id, 200, parsed);
            }
        } finally { connection.disconnect(); }
    }

    static byte[] readBytes(InputStream stream, int max) throws IOException {
        ByteArrayOutputStream contents = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        for (int n; (n = stream.read(buffer)) != -1;) {
            if (contents.size() + n > max) throw new IOException("文件或响应过大。");
            contents.write(buffer, 0, n);
        }
        return contents.toByteArray();
    }

    private void replyError(int id, int status, String text) {
        try { reply(id, status, new JSONObject().put("error", text)); }
        catch (JSONException ignored) {}
    }

    private void reply(int id, int status, JSONObject result) {
        String script = "wordStepsAndroidReply(" + id + "," + status + "," + JSONObject.quote(result.toString()) + ")";
        runOnUiThread(() -> { if (!isFinishing() && web != null) web.evaluateJavascript(script, null); });
    }

    private KeyStore keys() throws Exception {
        KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        return keys;
    }

    private void storeKey(String value) throws Exception {
        if (value.isEmpty()) {
            if (!getPreferences(0).edit().remove("ciphertext").remove("iv").commit()) throw new IOException();
            return;
        }
        KeyStore storage = keys();
        if (!storage.containsAlias(KEY_ALIAS)) {
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
            generator.generateKey();
        }
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, storage.getKey(KEY_ALIAS, null));
        String encrypted = Base64.encodeToString(cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
        if (!getPreferences(0).edit().putString("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
            .putString("ciphertext", encrypted).commit()) throw new IOException();
    }

    private String readKey() {
        try {
            String value = getPreferences(0).getString("ciphertext", "");
            if (value.isEmpty()) return "";
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, keys().getKey(KEY_ALIAS, null),
                new GCMParameterSpec(128, Base64.decode(getPreferences(0).getString("iv", ""), Base64.DEFAULT)));
            return new String(cipher.doFinal(Base64.decode(value, Base64.DEFAULT)), StandardCharsets.UTF_8);
        } catch (Exception error) { return ""; }
    }

    private void message(String text) {
        runOnUiThread(() -> Toast.makeText(this, text, Toast.LENGTH_SHORT).show());
    }

    @Override protected void onDestroy() {
        GenerationService.finish(run,"任务已暂停，重新打开词间可继续");
        if (fileResult != null) fileResult.onReceiveValue(null);
        if (speech != null) speech.shutdown();
        if (web != null) { web.destroy(); web = null; }
        worker.shutdownNow();
        super.onDestroy();
    }
}
