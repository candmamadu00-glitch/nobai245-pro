const { withAndroidManifest, withMainApplication, withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const XML_PILL_BADGE = `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
    <solid android:color="#0284C7" />
    <corners android:radius="6dp" />
</shape>
`;

const XML_CARD_DARK = `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
    <solid android:color="#1E222B" />
    <corners android:radius="14dp" />
    <stroke android:width="1dp" android:color="#2E3442" />
</shape>
`;

const XML_NOTIF_COMPACT = `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="wrap_content"
    android:orientation="vertical"
    android:paddingStart="12dp"
    android:paddingEnd="12dp"
    android:paddingTop="8dp"
    android:paddingBottom="8dp">

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:orientation="horizontal"
        android:gravity="center_vertical">

        <TextView
            android:id="@+id/nb_brand_badge"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:text="NÔ BAI 245"
            android:textColor="#009E49"
            android:textSize="11sp"
            android:textStyle="bold" />

        <TextView
            android:id="@+id/nb_flag_accents"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:layout_marginStart="6dp"
            android:text="● ● ●"
            android:textColor="#FCD116"
            android:textSize="9sp" />

        <TextView
            android:id="@+id/nb_status_chip"
            android:layout_width="0dp"
            android:layout_height="wrap_content"
            android:layout_weight="1"
            android:gravity="end"
            android:text="AO VIVO"
            android:textColor="#94A3B8"
            android:textSize="10sp"
            android:textStyle="bold" />
    </LinearLayout>

    <TextView
        android:id="@+id/nb_eta_headline"
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="2dp"
        android:text="Chegada: --:--"
        android:textColor="#FFFFFF"
        android:textSize="17sp"
        android:textStyle="bold"
        android:maxLines="1"
        android:ellipsize="end" />

    <TextView
        android:id="@+id/nb_destination_line"
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="1dp"
        android:text="A caminho de: Bissau"
        android:textColor="#CBD5E1"
        android:textSize="12.5sp"
        android:maxLines="1"
        android:ellipsize="end" />

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="8dp"
        android:orientation="horizontal"
        android:gravity="center_vertical">

        <TextView
            android:id="@+id/nb_safety_pill"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:background="@drawable/nobai_pill_badge_bg"
            android:paddingStart="8dp"
            android:paddingEnd="8dp"
            android:paddingTop="3dp"
            android:paddingBottom="3dp"
            android:text="🛡️ Protegido"
            android:textColor="#FFFFFF"
            android:textSize="11sp"
            android:textStyle="bold" />

        <ImageView
            android:id="@+id/nb_progress_track"
            android:layout_width="0dp"
            android:layout_height="24dp"
            android:layout_weight="1"
            android:layout_marginStart="10dp"
            android:scaleType="fitXY"
            android:contentDescription="Progresso da corrida" />
    </LinearLayout>
</LinearLayout>
`;

const XML_NOTIF_EXPANDED = `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="wrap_content"
    android:orientation="vertical"
    android:paddingStart="12dp"
    android:paddingEnd="12dp"
    android:paddingTop="8dp"
    android:paddingBottom="10dp">

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:orientation="horizontal"
        android:gravity="center_vertical">

        <TextView
            android:id="@+id/nb_brand_badge_exp"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:text="NÔ BAI 245 • GUINÉ-BISSAU"
            android:textColor="#10B981"
            android:textSize="11sp"
            android:textStyle="bold" />

        <TextView
            android:id="@+id/nb_otp_badge_exp"
            android:layout_width="0dp"
            android:layout_height="wrap_content"
            android:layout_weight="1"
            android:gravity="end"
            android:text=""
            android:textColor="#FACC15"
            android:textSize="11sp"
            android:textStyle="bold" />
    </LinearLayout>

    <TextView
        android:id="@+id/nb_eta_headline_exp"
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="2dp"
        android:text="Chegada: --:--"
        android:textColor="#FFFFFF"
        android:textSize="18sp"
        android:textStyle="bold"
        android:maxLines="1"
        android:ellipsize="end" />

    <TextView
        android:id="@+id/nb_destination_line_exp"
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="2dp"
        android:text="A caminho de: Bissau"
        android:textColor="#CBD5E1"
        android:textSize="12.5sp"
        android:maxLines="2"
        android:ellipsize="end" />

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="9dp"
        android:orientation="horizontal"
        android:gravity="center_vertical">

        <TextView
            android:id="@+id/nb_safety_pill_exp"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:background="@drawable/nobai_pill_badge_bg"
            android:paddingStart="8dp"
            android:paddingEnd="8dp"
            android:paddingTop="3dp"
            android:paddingBottom="3dp"
            android:text="🛡️ Protegido"
            android:textColor="#FFFFFF"
            android:textSize="11sp"
            android:textStyle="bold" />

        <ImageView
            android:id="@+id/nb_progress_track_exp"
            android:layout_width="0dp"
            android:layout_height="24dp"
            android:layout_weight="1"
            android:layout_marginStart="10dp"
            android:scaleType="fitXY"
            android:contentDescription="Progresso da corrida" />
    </LinearLayout>

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="10dp"
        android:background="@drawable/nobai_card_dark_bg"
        android:orientation="vertical"
        android:gravity="center_horizontal"
        android:paddingStart="12dp"
        android:paddingEnd="12dp"
        android:paddingTop="10dp"
        android:paddingBottom="10dp">

        <ImageView
            android:id="@+id/nb_driver_vehicle_composite"
            android:layout_width="196dp"
            android:layout_height="76dp"
            android:scaleType="fitCenter"
            android:contentDescription="Motorista e Veículo" />

        <TextView
            android:id="@+id/nb_vehicle_plate_exp"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:layout_marginTop="4dp"
            android:text="NÔ BAI 245"
            android:textColor="#FFFFFF"
            android:textSize="20sp"
            android:textStyle="bold"
            android:letterSpacing="0.06"
            android:maxLines="1" />

        <TextView
            android:id="@+id/nb_vehicle_model_exp"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:layout_marginTop="2dp"
            android:text="Motorista Parceiro Nô Bai"
            android:textColor="#CBD5E1"
            android:textSize="12.5sp"
            android:maxLines="1"
            android:ellipsize="end" />
    </LinearLayout>
</LinearLayout>
`;

const JAVA_NOTIF_CARD_MODULE = `package com.mamadubalde.nobai245passageiro;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.os.Build;
import android.text.TextUtils;
import android.widget.RemoteViews;

import androidx.core.app.NotificationCompat;

import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.ReadableMap;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Locale;

public class RideNotificationCardModule extends ReactContextBaseJavaModule {
    private static final String MODULE_NAME = "RideNotificationCard";
    private static final String CHANNEL_ID = "nobai245_uber_live_card";
    private static final int NOTIFICATION_ID = 245901;

    private final ReactApplicationContext reactContext;
    private String cachedAvatarUrl = "";
    private Bitmap cachedAvatarBitmap = null;

    public RideNotificationCardModule(ReactApplicationContext context) {
        super(context);
        this.reactContext = context;
    }

    @Override
    public String getName() {
        return MODULE_NAME;
    }

    private void ensureChannel(NotificationManager nm) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel existing = nm.getNotificationChannel(CHANNEL_ID);
            if (existing == null) {
                NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "Acompanhamento de Corrida ao Vivo",
                    NotificationManager.IMPORTANCE_HIGH
                );
                channel.setDescription("Exibe o progresso da corrida Nô Bai 245 na tela de bloqueio");
                channel.setSound(null, null);
                channel.enableVibration(false);
                channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                channel.setShowBadge(false);
                nm.createNotificationChannel(channel);
            }
        }
    }

    private int resolveVehicleColor(String colorName) {
        if (colorName == null) return Color.parseColor("#94A3B8");
        String c = colorName.toLowerCase(Locale.ROOT).trim();
        if (c.contains("branc") || c.contains("white")) return Color.parseColor("#F1F5F9");
        if (c.contains("pret") || c.contains("black") || c.contains("negr")) return Color.parseColor("#334155");
        if (c.contains("vermelh") || c.contains("red") || c.contains("encarnad")) return Color.parseColor("#DC2626");
        if (c.contains("azul") || c.contains("blue")) return Color.parseColor("#2563EB");
        if (c.contains("amarel") || c.contains("yellow") || c.contains("dourad")) return Color.parseColor("#EAB308");
        if (c.contains("verd") || c.contains("green")) return Color.parseColor("#16A34A");
        if (c.contains("cinz") || c.contains("prat") || c.contains("silver") || c.contains("grey")) return Color.parseColor("#9CA3AF");
        return Color.parseColor("#94A3B8");
    }

    private Bitmap fetchCircularAvatar(String photoUrl) {
        if (TextUtils.isEmpty(photoUrl) || !photoUrl.startsWith("http")) {
            return null;
        }
        if (photoUrl.equals(cachedAvatarUrl) && cachedAvatarBitmap != null) {
            return cachedAvatarBitmap;
        }
        try {
            URL url = new URL(photoUrl);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(3500);
            conn.setReadTimeout(3500);
            conn.setDoInput(true);
            conn.connect();
            InputStream is = conn.getInputStream();
            Bitmap raw = BitmapFactory.decodeStream(is);
            if (raw != null) {
                int size = 140;
                Bitmap scaled = Bitmap.createScaledBitmap(raw, size, size, true);
                Bitmap output = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
                Canvas canvas = new Canvas(output);
                Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
                Rect rect = new Rect(0, 0, size, size);
                canvas.drawARGB(0, 0, 0, 0);
                canvas.drawCircle(size / 2f, size / 2f, size / 2f, paint);
                paint.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_IN));
                canvas.drawBitmap(scaled, rect, rect, paint);
                cachedAvatarUrl = photoUrl;
                cachedAvatarBitmap = output;
                return output;
            }
        } catch (Exception ignored) {}
        return null;
    }

    private Bitmap buildProgressTrackBitmap(float progressFraction, boolean isMoto) {
        int width = 540;
        int height = 48;
        Bitmap bmp = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bmp);

        float clamped = Math.max(0.08f, Math.min(0.92f, progressFraction));
        float padLeft = 14f;
        float padRight = width - 22f;
        float centerY = height / 2f;
        float activeX = padLeft + (padRight - padLeft) * clamped;

        Paint trackBg = new Paint(Paint.ANTI_ALIAS_FLAG);
        trackBg.setColor(Color.parseColor("#334155"));
        trackBg.setStrokeWidth(7f);
        trackBg.setStrokeCap(Paint.Cap.ROUND);
        canvas.drawLine(padLeft, centerY, padRight, centerY, trackBg);

        Paint activeTrack = new Paint(Paint.ANTI_ALIAS_FLAG);
        activeTrack.setShader(new LinearGradient(
            padLeft, centerY, activeX, centerY,
            Color.parseColor("#10B981"),
            Color.parseColor("#FACC15"),
            Shader.TileMode.CLAMP
        ));
        activeTrack.setStrokeWidth(7f);
        activeTrack.setStrokeCap(Paint.Cap.ROUND);
        canvas.drawLine(padLeft, centerY, activeX, centerY, activeTrack);

        // Ponto de destino quadrado na extremidade direita (padrao Uber)
        Paint destOuter = new Paint(Paint.ANTI_ALIAS_FLAG);
        destOuter.setColor(Color.parseColor("#94A3B8"));
        canvas.drawRoundRect(new RectF(padRight - 10f, centerY - 10f, padRight + 10f, centerY + 10f), 3f, 3f, destOuter);

        Paint destInner = new Paint(Paint.ANTI_ALIAS_FLAG);
        destInner.setColor(Color.parseColor("#0F172A"));
        canvas.drawRect(new RectF(padRight - 4f, centerY - 4f, padRight + 4f, centerY + 4f), destInner);

        // Marcador do veiculo avancando na linha
        Paint shadowPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        shadowPaint.setColor(Color.parseColor("#66000000"));
        canvas.drawRoundRect(new RectF(activeX - 20f, centerY - 11f, activeX + 20f, centerY + 13f), 9f, 9f, shadowPaint);

        Paint bodyPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        bodyPaint.setColor(Color.parseColor("#FFFFFF"));
        if (isMoto) {
            canvas.drawRoundRect(new RectF(activeX - 16f, centerY - 8f, activeX + 16f, centerY + 8f), 8f, 8f, bodyPaint);
            Paint helmetPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            helmetPaint.setColor(Color.parseColor("#009E49"));
            canvas.drawCircle(activeX, centerY, 5.5f, helmetPaint);
        } else {
            canvas.drawRoundRect(new RectF(activeX - 19f, centerY - 11f, activeX + 19f, centerY + 11f), 7f, 7f, bodyPaint);
            Paint glassPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            glassPaint.setColor(Color.parseColor("#0F172A"));
            canvas.drawRoundRect(new RectF(activeX + 3f, centerY - 8f, activeX + 11f, centerY + 8f), 2f, 2f, glassPaint);
            canvas.drawRoundRect(new RectF(activeX - 12f, centerY - 8f, activeX - 6f, centerY + 8f), 2f, 2f, glassPaint);
        }

        return bmp;
    }

    private Bitmap buildDriverVehicleCompositeBitmap(Bitmap avatarBmp, String vehicleType, String carColor) {
        int width = 392;
        int height = 152;
        Bitmap bmp = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bmp);

        boolean isMoto = vehicleType != null && vehicleType.toUpperCase(Locale.ROOT).contains("MOTO");
        int paintColor = resolveVehicleColor(carColor);

        // Sombra no chao
        Paint groundShadow = new Paint(Paint.ANTI_ALIAS_FLAG);
        groundShadow.setColor(Color.parseColor("#55000000"));
        canvas.drawOval(new RectF(132f, 118f, 368f, 138f), groundShadow);

        Paint carPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        carPaint.setColor(paintColor);

        Paint darkTrim = new Paint(Paint.ANTI_ALIAS_FLAG);
        darkTrim.setColor(Color.parseColor("#0F172A"));

        Paint rimPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        rimPaint.setColor(Color.parseColor("#E2E8F0"));

        if (isMoto) {
            // Silhueta estilizada de Moto-Taxi Nô Bai 245
            Path frame = new Path();
            frame.moveTo(175f, 92f);
            frame.lineTo(222f, 62f);
            frame.lineTo(285f, 64f);
            frame.lineTo(318f, 88f);
            frame.lineTo(265f, 98f);
            frame.close();
            canvas.drawPath(frame, carPaint);

            // Guidao e farol
            Paint headlight = new Paint(Paint.ANTI_ALIAS_FLAG);
            headlight.setColor(Color.parseColor("#FACC15"));
            canvas.drawCircle(318f, 68f, 7f, headlight);

            // Rodas da moto
            canvas.drawCircle(182f, 104f, 22f, darkTrim);
            canvas.drawCircle(182f, 104f, 11f, rimPaint);
            canvas.drawCircle(316f, 104f, 22f, darkTrim);
            canvas.drawCircle(316f, 104f, 11f, rimPaint);
        } else {
            // Silhueta SUV / Sedan moderno em perspectiva 3/4 (estilo Uber)
            Path roof = new Path();
            roof.moveTo(186f, 68f);
            roof.lineTo(218f, 34f);
            roof.lineTo(304f, 34f);
            roof.lineTo(334f, 68f);
            roof.close();
            canvas.drawPath(roof, carPaint);

            // Janelas laterais
            Path windows = new Path();
            windows.moveTo(196f, 65f);
            windows.lineTo(222f, 40f);
            windows.lineTo(298f, 40f);
            windows.lineTo(322f, 65f);
            windows.close();
            canvas.drawPath(windows, darkTrim);

            // Carroceria principal
            RectF body = new RectF(146f, 64f, 358f, 108f);
            canvas.drawRoundRect(body, 22f, 22f, carPaint);

            // Farol dianteiro LED
            Paint headlight = new Paint(Paint.ANTI_ALIAS_FLAG);
            headlight.setColor(Color.parseColor("#FEF08A"));
            canvas.drawRoundRect(new RectF(338f, 74f, 356f, 84f), 4f, 4f, headlight);

            // Rodas dianteira e traseira
            canvas.drawCircle(194f, 108f, 20f, darkTrim);
            canvas.drawCircle(194f, 108f, 10f, rimPaint);
            canvas.drawCircle(314f, 108f, 20f, darkTrim);
            canvas.drawCircle(314f, 108f, 10f, rimPaint);
        }

        // Foto circular do motorista sobreposta a esquerda do veiculo
        float cx = 92f;
        float cy = 76f;
        float radius = 56f;

        Paint ringShadow = new Paint(Paint.ANTI_ALIAS_FLAG);
        ringShadow.setColor(Color.parseColor("#66000000"));
        canvas.drawCircle(cx, cy + 3f, radius + 5f, ringShadow);

        Paint whiteBorder = new Paint(Paint.ANTI_ALIAS_FLAG);
        whiteBorder.setColor(Color.parseColor("#FFFFFF"));
        canvas.drawCircle(cx, cy, radius + 4f, whiteBorder);

        if (avatarBmp != null) {
            RectF destRect = new RectF(cx - radius, cy - radius, cx + radius, cy + radius);
            canvas.drawBitmap(avatarBmp, null, destRect, new Paint(Paint.ANTI_ALIAS_FLAG));
        } else {
            Paint fallbackBg = new Paint(Paint.ANTI_ALIAS_FLAG);
            fallbackBg.setColor(Color.parseColor("#009E49"));
            canvas.drawCircle(cx, cy, radius, fallbackBg);

            Paint userIcon = new Paint(Paint.ANTI_ALIAS_FLAG);
            userIcon.setColor(Color.parseColor("#FFFFFF"));
            canvas.drawCircle(cx, cy - 12f, 18f, userIcon);
            canvas.drawArc(new RectF(cx - 30f, cy + 10f, cx + 30f, cy + 54f), 180f, 180f, true, userIcon);
        }

        return bmp;
    }

    @ReactMethod
    public void showOrUpdateRideCard(final ReadableMap data) {
        new Thread(() -> {
            try {
                NotificationManager nm = (NotificationManager) reactContext.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm == null) return;
                ensureChannel(nm);

                String status = data.hasKey("rideStatus") && !data.isNull("rideStatus")
                    ? data.getString("rideStatus").toLowerCase(Locale.ROOT)
                    : "accepted";

                String driverName = data.hasKey("driverName") && !data.isNull("driverName")
                    ? data.getString("driverName")
                    : "Motorista Parceiro";
                String photoUrl = data.hasKey("driverPhoto") && !data.isNull("driverPhoto")
                    ? data.getString("driverPhoto")
                    : "";
                String plate = data.hasKey("licensePlate") && !data.isNull("licensePlate")
                    ? data.getString("licensePlate").toUpperCase(Locale.ROOT)
                    : "NÔ BAI 245";
                String carModel = data.hasKey("carModel") && !data.isNull("carModel")
                    ? data.getString("carModel")
                    : "Veículo Nô Bai";
                String carColor = data.hasKey("carColor") && !data.isNull("carColor")
                    ? data.getString("carColor")
                    : "";
                String vehicleType = data.hasKey("vehicleType") && !data.isNull("vehicleType")
                    ? data.getString("vehicleType")
                    : "CAR";
                String destination = data.hasKey("destinationAddress") && !data.isNull("destinationAddress")
                    ? data.getString("destinationAddress")
                    : "Bissau";
                String startOtp = data.hasKey("startOtp") && !data.isNull("startOtp")
                    ? data.getString("startOtp")
                    : "";

                int etaMinutes = data.hasKey("etaMinutes") && !data.isNull("etaMinutes")
                    ? Math.max(1, data.getInt("etaMinutes"))
                    : 0;

                Calendar cal = Calendar.getInstance();
                if (etaMinutes > 0) {
                    cal.add(Calendar.MINUTE, etaMinutes);
                }
                String arrivalClock = new SimpleDateFormat("HH:mm", Locale.getDefault()).format(cal.getTime());

                String headline;
                String subline;
                String statusChip;
                float progress;

                if ("searching".equals(status) || "queued".equals(status)) {
                    headline = "Procurando motorista...";
                    subline = "Destino: " + destination;
                    statusChip = "BUSCANDO";
                    progress = 0.14f;
                } else if ("accepted".equals(status)) {
                    headline = etaMinutes > 0 ? "Chegada do motorista: " + arrivalClock : "Motorista a caminho";
                    subline = "Embarque • Destino: " + destination;
                    statusChip = etaMinutes > 0 ? etaMinutes + " MIN" : "A CAMINHO";
                    progress = 0.34f;
                } else if ("arrived".equals(status)) {
                    headline = "Motorista chegou ao local";
                    subline = "A caminho de: " + destination;
                    statusChip = !TextUtils.isEmpty(startOtp) ? "PIN " + startOtp : "NO LOCAL";
                    progress = 0.50f;
                } else {
                    headline = etaMinutes > 0 ? "Chegada: " + arrivalClock : "Viagem em andamento";
                    subline = "A caminho de: " + destination;
                    statusChip = etaMinutes > 0 ? etaMinutes + " MIN" : "EM VIAGEM";
                    progress = etaMinutes > 0 ? Math.max(0.55f, Math.min(0.90f, 1.0f - (etaMinutes / 25.0f))) : 0.72f;
                }

                boolean isMoto = vehicleType.toUpperCase(Locale.ROOT).contains("MOTO");
                Bitmap avatarBmp = fetchCircularAvatar(photoUrl);
                Bitmap progressBmp = buildProgressTrackBitmap(progress, isMoto);
                Bitmap compositeBmp = buildDriverVehicleCompositeBitmap(avatarBmp, vehicleType, carColor);

                String modelAndColor = TextUtils.isEmpty(carColor)
                    ? carModel + " • " + driverName.split(" ")[0]
                    : carModel + " " + carColor;

                String pkg = reactContext.getPackageName();
                RemoteViews compactView = new RemoteViews(pkg, R.layout.nobai_notif_ride_compact);
                compactView.setTextViewText(R.id.nb_eta_headline, headline);
                compactView.setTextViewText(R.id.nb_destination_line, subline);
                compactView.setTextViewText(R.id.nb_status_chip, statusChip);
                compactView.setImageViewBitmap(R.id.nb_progress_track, progressBmp);

                RemoteViews expandedView = new RemoteViews(pkg, R.layout.nobai_notif_ride_expanded);
                expandedView.setTextViewText(R.id.nb_eta_headline_exp, headline);
                expandedView.setTextViewText(R.id.nb_destination_line_exp, subline);
                expandedView.setTextViewText(R.id.nb_otp_badge_exp, !TextUtils.isEmpty(startOtp) ? "CÓDIGO PIN: " + startOtp : statusChip);
                expandedView.setImageViewBitmap(R.id.nb_progress_track_exp, progressBmp);
                expandedView.setImageViewBitmap(R.id.nb_driver_vehicle_composite, compositeBmp);
                expandedView.setTextViewText(R.id.nb_vehicle_plate_exp, plate);
                expandedView.setTextViewText(R.id.nb_vehicle_model_exp, modelAndColor);

                Intent launchIntent = reactContext.getPackageManager().getLaunchIntentForPackage(pkg);
                if (launchIntent == null) {
                    launchIntent = new Intent();
                }
                launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
                int piFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                    : PendingIntent.FLAG_UPDATE_CURRENT;
                PendingIntent pendingIntent = PendingIntent.getActivity(reactContext, 245, launchIntent, piFlags);

                NotificationCompat.Builder builder = new NotificationCompat.Builder(reactContext, CHANNEL_ID)
                    .setSmallIcon(reactContext.getApplicationInfo().icon)
                    .setColor(Color.parseColor("#009E49"))
                    .setOngoing(true)
                    .setOnlyAlertOnce(true)
                    .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                    .setPriority(NotificationCompat.PRIORITY_MAX)
                    .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
                    .setContentIntent(pendingIntent)
                    .setCustomContentView(compactView)
                    .setCustomBigContentView(expandedView)
                    .setCustomHeadsUpContentView(compactView);

                nm.notify(NOTIFICATION_ID, builder.build());
            } catch (Exception ignored) {}
        }).start();
    }

    @ReactMethod
    public void dismissRideCard() {
        try {
            NotificationManager nm = (NotificationManager) reactContext.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.cancel(NOTIFICATION_ID);
            }
        } catch (Exception ignored) {}
    }
}
`;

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
        bg.setStroke(dp(2), Color.parseColor("#009E49"));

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
                    subtitleView.setTextColor(Color.parseColor("#FACC15"));
                    subtitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
                    subtitleView.setTypeface(null, Typeface.BOLD);
                    subtitleView.setMaxLines(1);
                    subtitleView.setEllipsize(TextUtils.TruncateAt.END);
                    textCol.addView(subtitleView);

                    pillContainer.addView(textCol);

                    collapseBtn = new TextView(reactContext);
                    collapseBtn.setText("›");
                    collapseBtn.setTextColor(Color.parseColor("#FACC15"));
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
        modules.add(new RideNotificationCardModule(reactContext));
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
      const platformRoot = cfg.modRequest.platformProjectRoot;
      const pkgDir = path.join(
        platformRoot,
        'app/src/main/java/com/mamadubalde/nobai245passageiro'
      );
      const drawableDir = path.join(platformRoot, 'app/src/main/res/drawable');
      const layoutDir = path.join(platformRoot, 'app/src/main/res/layout');

      fs.mkdirSync(pkgDir, { recursive: true });
      fs.mkdirSync(drawableDir, { recursive: true });
      fs.mkdirSync(layoutDir, { recursive: true });

      fs.writeFileSync(path.join(drawableDir, 'nobai_pill_badge_bg.xml'), XML_PILL_BADGE, 'utf8');
      fs.writeFileSync(path.join(drawableDir, 'nobai_card_dark_bg.xml'), XML_CARD_DARK, 'utf8');
      fs.writeFileSync(path.join(layoutDir, 'nobai_notif_ride_compact.xml'), XML_NOTIF_COMPACT, 'utf8');
      fs.writeFileSync(path.join(layoutDir, 'nobai_notif_ride_expanded.xml'), XML_NOTIF_EXPANDED, 'utf8');

      fs.writeFileSync(path.join(pkgDir, 'FloatingRidePillModule.java'), JAVA_MODULE_CODE, 'utf8');
      fs.writeFileSync(path.join(pkgDir, 'RideNotificationCardModule.java'), JAVA_NOTIF_CARD_MODULE, 'utf8');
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