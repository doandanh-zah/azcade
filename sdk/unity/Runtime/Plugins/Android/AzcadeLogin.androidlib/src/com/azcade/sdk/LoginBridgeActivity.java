package com.azcade.sdk;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;
import org.json.JSONObject;

/** Dormant native prerequisite. Public C# LoginAsync remains unavailable. */
public final class LoginBridgeActivity extends Activity {
    private static final PendingLogin PENDING = new PendingLogin();
    private static final int REQUEST = 7143;
    private static final String ACTION = "com.azcade.sdk.action.LOGIN_RESULT_V1";
    private static volatile Attempt attempt;
    private String id;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private static final class Attempt {
        String id, gameId, slug, state, lobbyPackage, lobbyActivity, certificate;
        boolean launched;
    }
    // Future internal JNI caller only. No exported login receiver is registered.
    public static synchronized String begin(Activity game, String gameId, String slug,
            String lobbyPackage, String lobbyActivity, String certificate) throws Exception {
        UUID.fromString(gameId);
        if (!slug.matches("[a-z0-9]+(?:-[a-z0-9]+)*") || !certificate.matches("[0-9a-f]{64}"))
            throw new IllegalArgumentException("LOGIN_HANDOFF_UNAVAILABLE");
        verifyPin(game, lobbyPackage, lobbyActivity, certificate);
        Attempt next = new Attempt(); next.id = UUID.randomUUID().toString();
        if (!PENDING.begin(next.id, SystemClock.elapsedRealtime())) throw new IllegalStateException("LOGIN_IN_PROGRESS");
        next.gameId = gameId; next.slug = slug; next.lobbyPackage = lobbyPackage;
        next.lobbyActivity = lobbyActivity; next.certificate = certificate;
        byte[] random = new byte[32]; new SecureRandom().nextBytes(random); next.state = hex(random);
        attempt = next;
        game.runOnUiThread(() -> {
            if (!PENDING.active(next.id, SystemClock.elapsedRealtime())) return;
            try { game.startActivity(new Intent(game, LoginBridgeActivity.class).putExtra("attemptId", next.id)); }
            catch (RuntimeException error) {
                PENDING.deliver(next.id, SystemClock.elapsedRealtime(), "{\"errorCode\":\"LOGIN_UNAVAILABLE\"}");
            }
        });
        return next.id;
    }
    public static synchronized void cancel(String id) {
        PENDING.cancel(id); if (attempt != null && attempt.id.equals(id)) attempt = null;
    }
    // Result is only a candidate. Future SDK must exchange and re-read registration
    // before installing any credentials. This bridge never grants an SDK session.
    public static synchronized String takeResult(String id) {
        String result = PENDING.take(id, SystemClock.elapsedRealtime());
        if (result != null && attempt != null && attempt.id.equals(id)) attempt = null;
        return result;
    }
    private Attempt live() {
        Attempt current = attempt;
        return current != null && PENDING.active(id, SystemClock.elapsedRealtime()) && current.id.equals(id) ? current : null;
    }
    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        id = getIntent().getStringExtra("attemptId");
        Attempt current = live();
        if (current == null) { finish(); return; }
        // Android restores the Activity Result channel; the live request stays in process memory.
        if (!current.launched) {
            try {
                verifyPin(this, current.lobbyPackage, current.lobbyActivity, current.certificate);
                Uri data = Uri.parse("azcade://sdk/login").buildUpon().appendQueryParameter("gameId", current.gameId)
                    .appendQueryParameter("state", current.state).build();
                Intent request = new Intent("com.azcade.lobby.action.SDK_LOGIN_V1", data)
                    .setComponent(new ComponentName(current.lobbyPackage, current.lobbyActivity));
                current.launched = true;
                startActivityForResult(request, REQUEST);
            } catch (Exception error) { fail("LOGIN_UNAVAILABLE"); }
        }
        handler.postDelayed(new Runnable() { @Override public void run() {
            if (live() == null) finish(); else handler.postDelayed(this, 250);
        } }, 250);
    }
    @Override protected void onResume() { super.onResume(); if (live() == null) finish(); }
    @Override protected void onDestroy() { handler.removeCallbacksAndMessages(null); super.onDestroy(); }
    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQUEST || live() == null) { finish(); return; }
        Attempt current = live();
        try {
            verifyPin(this, current.lobbyPackage, current.lobbyActivity, current.certificate);
            if (resultCode == RESULT_CANCELED && data == null) { fail("LOGIN_CANCELLED"); return; }
            if (data == null || !ACTION.equals(data.getAction()) || data.getFlags() != 0 ||
                    data.getClipData() != null || data.getSelector() != null) throw new IllegalArgumentException();
            Bundle extras = data.getExtras();
            Set<String> keys = new HashSet<>(Arrays.asList("protocolVersion", "gameId", "state", "purpose", "registrationVersion", "code", "expiresAt"));
            if (resultCode == RESULT_FIRST_USER) keys = new HashSet<>(Arrays.asList("protocolVersion", "gameId", "state", "errorCode"));
            if (extras == null || !keys.equals(extras.keySet()) || !(extras.get("protocolVersion") instanceof Integer) ||
                    extras.getInt("protocolVersion") != 1 || !current.gameId.equals(extras.get("gameId")) ||
                    !current.state.equals(extras.get("state"))) throw new IllegalArgumentException();
            if (resultCode == RESULT_FIRST_USER) {
                Object code = extras.get("errorCode");
                if (!Arrays.asList("LOGIN_UNAVAILABLE", "LOGIN_REGISTRATION_CHANGED", "LOGIN_AUTH_FAILED").contains(code)) throw new IllegalArgumentException();
                fail((String)code); return;
            }
            if (resultCode != RESULT_OK || !"auth".equals(extras.get("purpose")) ||
                    !getPackageName().equals(data.getPackage()) ||
                    !new ComponentName(this, LoginBridgeActivity.class).equals(data.getComponent()) ||
                    !("azcade-game://" + current.slug + "/login-result").equals(data.getDataString()) ||
                    !(extras.get("registrationVersion") instanceof Long) || extras.getLong("registrationVersion") <= 0 ||
                    extras.getLong("registrationVersion") > 9007199254740991L || !(extras.get("code") instanceof String) ||
                    !extras.getString("code").matches("[0-9a-f]{64}") || !(extras.get("expiresAt") instanceof String) ||
                    !Instant.parse(extras.getString("expiresAt")).isAfter(Instant.now())) throw new IllegalArgumentException();
            JSONObject result = new JSONObject();
            for (String key : keys) result.put(key, extras.get(key));
            result.put("resultDataUri", data.getDataString());
            PENDING.deliver(id, SystemClock.elapsedRealtime(), result.toString());
        } catch (Exception error) { fail("LOGIN_CALLBACK_MISMATCH"); return; }
        finish();
    }
    private void fail(String code) {
        try { PENDING.deliver(id, SystemClock.elapsedRealtime(), new JSONObject().put("errorCode", code).toString()); }
        catch (Exception ignored) { cancel(id); }
        finish();
    }
    private static void verifyPin(Activity activity, String pkg, String component, String pin) throws Exception {
        PackageManager manager = activity.getPackageManager();
        PackageInfo info = manager.getPackageInfo(pkg, PackageManager.GET_SIGNING_CERTIFICATES);
        Signature[] signers = info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners();
        String[] packages = manager.getPackagesForUid(info.applicationInfo.uid);
        if (signers == null || signers.length != 1 || packages == null || packages.length != 1 ||
                !pin.equals(hex(MessageDigest.getInstance("SHA-256").digest(signers[0].toByteArray()))) ||
                !manager.getActivityInfo(new ComponentName(pkg, component), 0).exported)
            throw new SecurityException("LOGIN_HANDOFF_UNAVAILABLE");
    }
    public static boolean ownRegistrationMatches(Activity game, String pkg, String certificate) {
        try {
            if (!game.getPackageName().equals(pkg) || !certificate.matches("[0-9a-f]{64}")) return false;
            PackageManager manager = game.getPackageManager();
            PackageInfo info = manager.getPackageInfo(pkg, PackageManager.GET_SIGNING_CERTIFICATES);
            Signature[] signers = info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners();
            String[] packages = manager.getPackagesForUid(info.applicationInfo.uid);
            return signers != null && signers.length == 1 && packages != null && packages.length == 1 &&
                certificate.equals(hex(MessageDigest.getInstance("SHA-256").digest(signers[0].toByteArray())));
        } catch (Exception error) { return false; }
    }
    private static String hex(byte[] bytes) {
        StringBuilder value = new StringBuilder();
        for (byte item : bytes) value.append(String.format(java.util.Locale.ROOT, "%02x", item & 255));
        return value.toString();
    }
}
