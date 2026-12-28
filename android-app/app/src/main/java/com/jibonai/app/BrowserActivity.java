package com.jibonai.app;

import android.app.Activity;
import android.os.Bundle;
import android.view.View;
import android.view.Gravity;
import android.graphics.Color;
import android.widget.LinearLayout;
import android.widget.EditText;
import android.widget.Button;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.CookieManager;
import android.os.Build;
import android.net.Uri;
import android.content.Intent;

public class BrowserActivity extends Activity {
    private WebView web;
    private EditText address;
    private String normalize(String raw) {
        String value = raw == null ? "" : raw.trim();
        if (value.isEmpty()) return "https://www.google.com";
        if (!value.matches("(?i)^[a-z][a-z0-9+.-]*://.*")) {
            value = value.contains(".") && !value.contains(" ")
                ? "https://" + value
                : "https://www.google.com/search?q=" + Uri.encode(value);
        }
        Uri uri = Uri.parse(value);
        if (!"http".equalsIgnoreCase(uri.getScheme()) && !"https".equalsIgnoreCase(uri.getScheme())) return "https://www.google.com";
        return uri.toString();
    }
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        LinearLayout root = new LinearLayout(this); root.setOrientation(LinearLayout.VERTICAL); root.setBackgroundColor(Color.WHITE);
        LinearLayout bar = new LinearLayout(this); bar.setPadding(6,6,6,6); bar.setGravity(Gravity.CENTER_VERTICAL); bar.setBackgroundColor(Color.rgb(35,20,55));
        Button back = new Button(this); back.setText("‹"); bar.addView(back,new LinearLayout.LayoutParams(44,48));
        address = new EditText(this); address.setSingleLine(true); address.setTextColor(Color.WHITE); address.setHintTextColor(Color.LTGRAY); address.setHint("ওয়েব ঠিকানা বা সার্চ"); address.setTextSize(14); bar.addView(address,new LinearLayout.LayoutParams(0,48,1));
        Button go = new Button(this); go.setText("Go"); bar.addView(go,new LinearLayout.LayoutParams(52,48));
        Button reload = new Button(this); reload.setText("↻"); bar.addView(reload,new LinearLayout.LayoutParams(40,48));
        Button dark = new Button(this); dark.setText("☾"); dark.setTextSize(13); bar.addView(dark,new LinearLayout.LayoutParams(48,48));
        root.addView(bar,new LinearLayout.LayoutParams(-1,-2));
        web = new WebView(this); WebSettings settings = web.getSettings(); settings.setJavaScriptEnabled(true); settings.setDomStorageEnabled(true); settings.setDatabaseEnabled(true); settings.setMediaPlaybackRequiresUserGesture(false); settings.setSupportMultipleWindows(true); settings.setJavaScriptCanOpenWindowsAutomatically(true); settings.setAllowFileAccess(true); settings.setAllowContentAccess(true); settings.setUseWideViewPort(true); settings.setLoadWithOverviewMode(true); settings.setLoadsImagesAutomatically(true);
        android.content.SharedPreferences browserPrefs = getSharedPreferences("jibon_browser", MODE_PRIVATE);
        final boolean[] darkEnabled = {browserPrefs.getBoolean("dark_mode", false)};
        applyDarkMode(settings, darkEnabled[0]);
        dark.setText(darkEnabled[0] ? "☀" : "☾");
        dark.setOnClickListener(v -> {
            darkEnabled[0] = !darkEnabled[0];
            browserPrefs.edit().putBoolean("dark_mode", darkEnabled[0]).apply();
            applyDarkMode(settings, darkEnabled[0]);
            dark.setText(darkEnabled[0] ? "☀" : "☾");
            web.reload();
        });
        CookieManager cookieManager = CookieManager.getInstance(); cookieManager.setAcceptCookie(true); cookieManager.setAcceptThirdPartyCookies(web, true);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (url == null) return false;
                Uri u = Uri.parse(url); String scheme = u.getScheme();
                if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW,u)); } catch(Exception ignored) {}
                return true;
            }
            @Override public void onPageStarted(WebView view,String url,android.graphics.Bitmap icon){ address.setText(url); }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, android.os.Message resultMsg) {
                WebView popup = new WebView(BrowserActivity.this); popup.getSettings().setJavaScriptEnabled(true);
                popup.setWebViewClient(new WebViewClient(){ @Override public void onPageStarted(WebView view,String url,android.graphics.Bitmap icon){ web.loadUrl(url); view.stopLoading(); view.destroy(); } });
                WebView.WebViewTransport transport=(WebView.WebViewTransport)resultMsg.obj; transport.setWebView(popup); resultMsg.sendToTarget(); return true;
            }
        });
        root.addView(web,new LinearLayout.LayoutParams(-1,0,1)); setContentView(root);
        back.setOnClickListener(v->{if(web.canGoBack())web.goBack();else finish();});
        go.setOnClickListener(v->web.loadUrl(normalize(address.getText().toString())));
        address.setOnEditorActionListener((v,action,event)->{web.loadUrl(normalize(address.getText().toString()));return true;});
        reload.setOnClickListener(v->web.reload());
        String initial=getIntent().getStringExtra("url"); if(state!=null)web.restoreState(state); else web.loadUrl(normalize(initial));
    }
    private void applyDarkMode(WebSettings settings, boolean enabled) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            settings.setForceDark(enabled ? WebSettings.FORCE_DARK_ON : WebSettings.FORCE_DARK_OFF);
            if (Build.VERSION.SDK_INT >= 33) settings.setAlgorithmicDarkeningAllowed(enabled);
        }
    }
    @Override protected void onSaveInstanceState(Bundle out){if(web!=null)web.saveState(out);super.onSaveInstanceState(out);}
    @Override public void onBackPressed(){if(web!=null&&web.canGoBack())web.goBack();else super.onBackPressed();}
    @Override protected void onDestroy(){if(web!=null){web.stopLoading();web.destroy();web=null;}super.onDestroy();}
}