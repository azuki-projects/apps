package com.azuki.groqchat;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.widget.LinearLayout;
import android.widget.TextView;

public class KeyboardSwitcherOverlay {
    private final Context context;
    private final WindowManager wm;
    private final SharedPreferences prefs;

    private WindowManager.LayoutParams params;
    private LinearLayout root;
    private boolean dragging;
    private int downX, downY, startX, startY;

    private final int GREEN = Color.rgb(31, 190, 132);
    private final int DARK = Color.rgb(25, 32, 40);
    private final int WHITE = Color.WHITE;

    public KeyboardSwitcherOverlay(Context context) {
        this.context = context;
        wm = (WindowManager) context.getSystemService(Context.WINDOW_SERVICE);
        prefs = context.getSharedPreferences("keyboard_switcher", Context.MODE_PRIVATE);

        params = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                Build.VERSION.SDK_INT >= 26
                        ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                        : WindowManager.LayoutParams.TYPE_PHONE,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                        | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
                PixelFormat.TRANSLUCENT
        );

        params.gravity = Gravity.TOP | Gravity.LEFT;
        int screenWidth = context.getResources().getDisplayMetrics().widthPixels;
        params.x = prefs.getInt("x", Math.max(dp(8), screenWidth - dp(112)));
        params.y = prefs.getInt("y", dp(100));
    }

    private int dp(float value) {
        return (int) (value * context.getResources().getDisplayMetrics().density + 0.5f);
    }

    private GradientDrawable background(int color, int radius) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(color);
        drawable.setCornerRadius(dp(radius));
        drawable.setStroke(dp(1), Color.argb(35, 255, 255, 255));
        return drawable;
    }

    private TextView makeButton(String text, int size, int color, int bg) {
        TextView view = new TextView(context);
        view.setText(text);
        view.setTextSize(size);
        view.setTextColor(color);
        view.setGravity(Gravity.CENTER);
        view.setBackground(background(bg, 40));
        view.setElevation(dp(6));
        return view;
    }

    public void show() {
        if (root != null) return;

        root = new LinearLayout(context);
        root.setOrientation(LinearLayout.HORIZONTAL);
        root.setGravity(Gravity.CENTER);
        root.setPadding(dp(5), dp(5), dp(5), dp(5));
        root.setBackground(background(DARK, 35));
        root.setElevation(dp(10));

        TextView keyboard = makeButton("⌨", 25, WHITE, GREEN);
        keyboard.setContentDescription("Switch keyboard");
        root.addView(keyboard, new LinearLayout.LayoutParams(dp(52), dp(52)));

        TextView close = makeButton("×", 21, WHITE, Color.rgb(145, 55, 61));
        close.setContentDescription("Stop floating overlays");
        LinearLayout.LayoutParams closeParams =
                new LinearLayout.LayoutParams(dp(34), dp(34));
        closeParams.leftMargin = dp(5);
        root.addView(close, closeParams);

        keyboard.setOnTouchListener((view, event) -> {
            switch (event.getAction()) {
                case MotionEvent.ACTION_DOWN:
                    downX = (int) event.getRawX();
                    downY = (int) event.getRawY();
                    startX = params.x;
                    startY = params.y;
                    dragging = false;
                    return true;

                case MotionEvent.ACTION_MOVE:
                    int dx = (int) event.getRawX() - downX;
                    int dy = (int) event.getRawY() - downY;
                    if (Math.abs(dx) > dp(5) || Math.abs(dy) > dp(5)) {
                        dragging = true;
                    }
                    if (dragging) {
                        int screenWidth = context.getResources().getDisplayMetrics().widthPixels;
                        int screenHeight = context.getResources().getDisplayMetrics().heightPixels;
                        params.x = Math.max(0, Math.min(startX + dx, screenWidth - dp(100)));
                        params.y = Math.max(0, Math.min(startY + dy, screenHeight - dp(65)));
                        try {
                            wm.updateViewLayout(root, params);
                        } catch (Exception ignored) {
                        }
                    }
                    return true;

                case MotionEvent.ACTION_UP:
                    if (!dragging) showKeyboardPicker();
                    savePosition();
                    return true;

                case MotionEvent.ACTION_CANCEL:
                    savePosition();
                    return true;
            }
            return true;
        });

        close.setOnClickListener(v ->
                context.stopService(new android.content.Intent(context, ChatService.class))
        );

        try {
            wm.addView(root, params);
        } catch (Exception e) {
            root = null;
        }
    }

    private void showKeyboardPicker() {
        try {
            InputMethodManager manager = (InputMethodManager)
                    context.getSystemService(Context.INPUT_METHOD_SERVICE);
            if (manager != null) manager.showInputMethodPicker();
        } catch (Exception ignored) {
        }
    }

    private void savePosition() {
        prefs.edit().putInt("x", params.x).putInt("y", params.y).apply();
    }

    public void dismiss() {
        if (root != null) {
            try {
                wm.removeView(root);
            } catch (Exception ignored) {
            }
            root = null;
        }
    }
}
