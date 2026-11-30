const { withAndroidManifest, withMainApplication, withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const JAVA_MODULE_CODE = `package com.mamadubalde.nobai245passageiro;

import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.facebook.react.bridge.LifecycleEventListener;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

public class FloatingRidePillModule extends ReactContextBaseJavaModule implements LifecycleEventListener {
    private static final String MODULE_NAME = "FloatingRidePill";
    private final ReactApplicationContext reactContext;
    private WindowManager windowManager;
    private LinearLayout pillContainer;
    private LinearLayout textCol;
    private TextView titleView;
    private TextView subtitleView;
    private TextView collapseBtn;
    private ImageView avatarView;
    private WindowManager.LayoutParams layoutParams;
    private String lastPhotoUrl = "";
    private boolean isCollapsed = false;
    private boolean dockedRight = true;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    public FloatingRidePillModule(ReactApplicationContext context) {
        super(context);
        this.reactContext = context;
        context.addLifecycleEventListener(this);
    }

    @Override
    public String getName() {
        return MODULE_NAME;
    }

    @Override
    public void onHostResume() {
        // Sempre que o app voltar ao primeiro plano, garante que a pílula não fique presa na tela
        hideInternal();
    }

    @Override
    public void onHostPause() {}

    @Override
    public void onHostDestroy() {
        hideInternal();
    }

    @ReactMethod
    public void canDrawOverlays(Promise promise) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                promise.resolve(Settings.canDrawOverlays(reactContext));
            } else {
                promise.resolve(true);
            }
        } catch (Exception e) {
            promise.resolve(false);
        }
    }

    @ReactMethod
    public void requestOverlayPermission() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(reactContext)) {
                Intent intent = new Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + reactContext.getPackageName())
                );
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                reactContext.startActivity(intent);
            }
        } catch (Exception ignored) {}
    }

    private int dp(int value) {
        return (int) TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            reactContext.getResources().getDisplayMetrics()
        );
    }

    private int getScreenWidth() {
        DisplayMetrics dm = reactContext.getResources().getDisplayMetrics();
        return dm != null ? dm.widthPixels : 1080;
    }

    private int getScreenHeight() {
        DisplayMetrics dm = reactContext.getResources().getDisplayMetrics();
        return dm != null ? dm.heightPixels : 1920;
    }

    private void applyCollapsedState(boolean collapsed) {
        isCollapsed = collapsed;
        if (pillContainer == null || layoutParams == null) return;

        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor("#0F172A"));
        bg.setStroke(dp(2), Color.parseColor("#EAB308"));

        if (collapsed) {
            if (textCol != null) textCol.setVisibility(View.GONE);
            if (collapseBtn != null) {
                collapseBtn.setText(dockedRight ? "‹" : "›");
                LinearLayout.LayoutParams btnParams = (LinearLayout.LayoutParams) collapseBtn.getLayoutParams();
                btnParams.leftMargin = dockedRight ? 0 : dp(4);
                btnParams.rightMargin = dockedRight ? dp(4) : 0;
                collapseBtn.setLayoutParams(btnParams);
            }
            LinearLayout.LayoutParams avParams = (LinearLayout.LayoutParams) avatarView.getLayoutParams();
            avParams.rightMargin = 0;
            avatarView.setLayoutParams(avParams);

            if (dockedRight) {
                bg.setCornerRadii(new float[]{dp(28), dp(28), 0f, 0f, 0f, 0f, dp(28), dp(28)});
                pillContainer.setPadding(dp(8), dp(6), dp(6), dp(6));
            } else {
                bg.setCornerRadii(new float[]{0f, 0f, dp(28), dp(28), dp(28), dp(28), 0f, 0f});
                pillContainer.setPadding(dp(6), dp(6), dp(8), dp(6));
            }
        } else {
            if (textCol != null) textCol.setVisibility(View.VISIBLE);
            if (collapseBtn != null) {
                collapseBtn.setText(dockedRight ? "›" : "‹");
                LinearLayout.LayoutParams btnParams = (LinearLayout.LayoutParams) collapseBtn.getLayoutParams();
                btnParams.leftMargin = dp(8);
                btnParams.rightMargin = 0;
                collapseBtn.setLayoutParams(btnParams);
            }
            LinearLayout.LayoutParams avParams = (LinearLayout.LayoutParams) avatarView.getLayoutParams();
            avParams.rightMargin = dp(10);
            avatarView.setLayoutParams(avParams);

            bg.setCornerRadius(dp(30));
            pillContainer.setPadding(dp(10), dp(7), dp(12), dp(7));
        }

        pillContainer.setBackground(bg);
        snapToNearestEdge();
    }

    private void snapToNearestEdge() {
        if (windowManager == null || pillContainer == null || layoutParams == null) return;
        int screenW = getScreenWidth();
        int screenH = getScreenHeight();
        int pillW = pillContainer.getWidth() > 0 ? pillContainer.getWidth() : dp(isCollapsed ? 68 : 210);
        int centerX = layoutParams.x + (pillW / 2);

        dockedRight = centerX >= (screenW / 2);
        int margin = isCollapsed ? 0 : dp(10);
        layoutParams.x = dockedRight ? Math.max(0, screenW - pillW - margin) : margin;
        layoutParams.y = Math.max(dp(48), Math.min(layoutParams.y, screenH - dp(120)));

        try {
            windowManager.updateViewLayout(pillContainer, layoutParams);
        } catch (Exception ignored) {}
    }

    @ReactMethod
    public void showOrUpdate(final String title, final String subtitle, final String photoUrl) {
        mainHandler.post(() -> {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(reactContext)) {
                    return;
                }
                if (windowManager == null) {
                    windowManager = (WindowManager) reactContext.getSystemService(ReactApplicationContext.WINDOW_SERVICE);
                }
                if (windowManager == null) return;

                if (pillContainer == null) {
                    isCollapsed = false;
                    dockedRight = true;

                    pillContainer = new LinearLayout(reactContext);
                    pillContainer.setOrientation(LinearLayout.HORIZONTAL);
                    pillContainer.setGravity(Gravity.CENTER_VERTICAL);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                        pillContainer.setElevation(dp(12));
                    }

                    avatarView = new ImageView(reactContext);
                    LinearLayout.LayoutParams avatarParams = new LinearLayout.LayoutParams(dp(38), dp(38));
                    avatarParams.rightMargin = dp(10);
                    avatarView.setLayoutParams(avatarParams);
                    avatarView.setScaleType(ImageView.ScaleType.CENTER_CROP);
                    GradientDrawable avatarBg = new GradientDrawable();
                    avatarBg.setColor(Color.parseColor("#1E293B"));
                    avatarBg.setCornerRadius(dp(19));
                    avatarView.setBackground(avatarBg);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                        avatarView.setClipToOutline(true);
                    }
                    avatarView.setImageResource(reactContext.getApplicationInfo().icon);
                    pillContainer.addView(avatarView);

                    textCol = new LinearLayout(reactContext);
                    textCol.setOrientation(LinearLayout.VERTICAL);

                    titleView = new TextView(reactContext);
                    titleView.setTextColor(Color.parseColor("#F8FAFC"));
                    titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
                    titleView.setTypeface(null, Typeface.BOLD);
                    titleView.setMaxLines(1);
                    titleView.setEllipsize(TextUtils.TruncateAt.END);
                    textCol.addView(titleView);

                    subtitleView = new TextView(reactContext);
                    subtitleView.setTextColor(Color.parseColor("#EAB308"));
                    subtitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
                    subtitleView.setTypeface(null, Typeface.BOLD);
                    subtitleView.setMaxLines(1);
                    subtitleView.setEllipsize(TextUtils.TruncateAt.END);
                    textCol.addView(subtitleView);

                    pillContainer.addView(textCol);

                    collapseBtn = new TextView(reactContext);
                    collapseBtn.setText("›");
                    collapseBtn.setTextColor(Color.parseColor("#EAB308"));
                    collapseBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
                    collapseBtn.setTypeface(null, Typeface.BOLD);
                    collapseBtn.setGravity(Gravity.CENTER);
                    LinearLayout.LayoutParams btnParams = new LinearLayout.LayoutParams(dp(26), dp(34));
                    btnParams.leftMargin = dp(8);
                    collapseBtn.setLayoutParams(btnParams);
                    collapseBtn.setOnClickListener(v -> applyCollapsedState(!isCollapsed));
                    pillContainer.addView(collapseBtn);

                    int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                        ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                        : WindowManager.LayoutParams.TYPE_PHONE;

                    layoutParams = new WindowManager.LayoutParams(
                        WindowManager.LayoutParams.WRAP_CONTENT,
                        WindowManager.LayoutParams.WRAP_CONTENT,
                        overlayType,
                        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                        PixelFormat.TRANSLUCENT
                    );
                    layoutParams.gravity = Gravity.TOP | Gravity.START;
                    layoutParams.x = Math.max(0, getScreenWidth() - dp(215));
                    layoutParams.y = dp(96);

                    pillContainer.setOnTouchListener(new View.OnTouchListener() {
                        private int initialX, initialY;
                        private float initialTouchX, initialTouchY;
                        private long downTime;

                        @Override
                        public boolean onTouch(View v, MotionEvent event) {
                            switch (event.getAction()) {
                                case MotionEvent.ACTION_DOWN:
                                    initialX = layoutParams.x;
                                    initialY = layoutParams.y;
                                    initialTouchX = event.getRawX();
                                    initialTouchY = event.getRawY();
                                    downTime = System.currentTimeMillis();
                                    return true;
                                case MotionEvent.ACTION_MOVE:
                                    layoutParams.x = initialX + (int) (event.getRawX() - initialTouchX);
                                    layoutParams.y = initialY + (int) (event.getRawY() - initialTouchY);
                                    try { windowManager.updateViewLayout(pillContainer, layoutParams); } catch (Exception ignored) {}
                                    return true;
                                case MotionEvent.ACTION_UP:
                                    float dx = event.getRawX() - initialTouchX;
                                    float dy = event.getRawY() - initialTouchY;
                                    boolean isTap = Math.abs(dx) < dp(8) && Math.abs(dy) < dp(8) && (System.currentTimeMillis() - downTime) < 350;

                                    if (isTap) {
                                        if (isCollapsed) {
                                            applyCollapsedState(false);
                                        } else {
                                            Intent launchIntent = reactContext.getPackageManager().getLaunchIntentForPackage(reactContext.getPackageName());
                                            if (launchIntent != null) {
                                                launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
                                                reactContext.startActivity(launchIntent);
                                            }
                                        }
                                    } else {
                                        int screenW = getScreenWidth();
                                        int pillW = pillContainer.getWidth() > 0 ? pillContainer.getWidth() : dp(180);
                                        boolean pushedPastRight = (layoutParams.x + pillW) > (screenW + dp(28));
                                        boolean pushedPastLeft = layoutParams.x < -dp(28);
                                        if (pushedPastRight) {
                                            dockedRight = true;
                                            applyCollapsedState(true);
                                        } else if (pushedPastLeft) {
                                            dockedRight = false;
                                            applyCollapsedState(true);
                                        } else {
                                            dockedRight = (layoutParams.x + pillW / 2) >= (screenW / 2);
                                            applyCollapsedState(isCollapsed);
                                        }
                                    }
                                    return true;
                            }
                            return false;
                        }
                    });

                    windowManager.addView(pillContainer, layoutParams);
                    applyCollapsedState(false);
                }

                if (titleView != null) titleView.setText(title != null ? title : "Nô Bai 245");
                if (subtitleView != null) subtitleView.setText(subtitle != null ? subtitle : "Acompanhe sua viagem");
                snapToNearestEdge();

                if (photoUrl != null && photoUrl.startsWith("http") && !photoUrl.equals(lastPhotoUrl)) {
                    lastPhotoUrl = photoUrl;
                    new Thread(() -> {
                        try {
                            URL url = new URL(photoUrl);
                            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
                            conn.setConnectTimeout(4000);
                            conn.setReadTimeout(4000);
                            conn.setDoInput(true);
                            conn.connect();
                            InputStream input = conn.getInputStream();
                            final Bitmap bmp = BitmapFactory.decodeStream(input);
                            if (bmp != null) {
                                mainHandler.post(() -> {
                                    if (avatarView != null) avatarView.setImageBitmap(bmp);
                                });
                            }
                        } catch (Exception ignored) {}
                    }).start();
                } else if (photoUrl == null || photoUrl.isEmpty()) {
                    lastPhotoUrl = "";
                    if (avatarView != null) {
                        avatarView.setImageResource(reactContext.getApplicationInfo().icon);
                    }
                }
            } catch (Exception ignored) {}
        });
    }

    private void hideInternal() {
        mainHandler.post(() -> {
            try {
                if (windowManager != null && pillContainer != null) {
                    windowManager.removeViewImmediate(pillContainer);
                }
            } catch (Exception ignored) {
                try {
                    if (windowManager != null && pillContainer != null) {
                        windowManager.removeView(pillContainer);
                    }
                } catch (Exception ignored2) {}
            }
            pillContainer = null;
            textCol = null;
            titleView = null;
            subtitleView = null;
            collapseBtn = null;
            avatarView = null;
            lastPhotoUrl = "";
            isCollapsed = false;
        });
    }

    @ReactMethod
    public void hide() {
        hideInternal();
    }
}
`;

const JAVA_PACKAGE_CODE = `package com.mamadubalde.nobai245passageiro;

import com.facebook.react.ReactPackage;
import com.facebook.react.bridge.NativeModule;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.uimanager.ViewManager;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

public class FloatingRidePillPackage implements ReactPackage {
    @Override
    public List<NativeModule> createNativeModules(ReactApplicationContext reactContext) {
        List<NativeModule> modules = new ArrayList<>();
        modules.add(new FloatingRidePillModule(reactContext));
        return modules;
    }

    @Override
    public List<ViewManager> createViewManagers(ReactApplicationContext reactContext) {
        return Collections.emptyList();
    }
}
`;

module.exports = function withFloatingRidePill(config) {
  config = withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    manifest['uses-permission'] = manifest['uses-permission'] || [];
    const permName = 'android.permission.SYSTEM_ALERT_WINDOW';
    if (!manifest['uses-permission'].some((p) => p.$?.['android:name'] === permName)) {
      manifest['uses-permission'].push({ $: { 'android:name': permName } });
    }
    return cfg;
  });

  config = withDangerousMod(config, [
    'android',
    async (cfg) => {
      const pkgDir = path.join(
        cfg.modRequest.platformProjectRoot,
        'app/src/main/java/com/mamadubalde/nobai245passageiro'
      );
      fs.mkdirSync(pkgDir, { recursive: true });
      fs.writeFileSync(path.join(pkgDir, 'FloatingRidePillModule.java'), JAVA_MODULE_CODE, 'utf8');
      fs.writeFileSync(path.join(pkgDir, 'FloatingRidePillPackage.java'), JAVA_PACKAGE_CODE, 'utf8');
      return cfg;
    },
  ]);

  config = withMainApplication(config, (cfg) => {
    let src = cfg.modResults.contents;
    if (!src.includes('FloatingRidePillPackage')) {
      if (src.includes('PackageList(this).packages')) {
        src = src.replace(
          'PackageList(this).packages',
          'PackageList(this).packages.apply { add(FloatingRidePillPackage()) }'
        );
      } else if (src.includes('new PackageList(this).getPackages();')) {
        src = src.replace(
          'List<ReactPackage> packages = new PackageList(this).getPackages();',
          'List<ReactPackage> packages = new PackageList(this).getPackages();\n      packages.add(new FloatingRidePillPackage());'
        );
      }
    }
    cfg.modResults.contents = src;
    return cfg;
  });

  return config;
};