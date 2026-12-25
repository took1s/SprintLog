package com.took1s.sprintlog;

import android.os.Bundle;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Zurück-Taste/-Geste: erst fragt Android die Web-App (frontend/src/lib/androidBack.ts), ob sie etwas zu
        // schließen hat. Sonst geht die App in den Hintergrund - nie beenden, eine laufende Einheit bleibt offen.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() == null || getBridge().getWebView() == null) {
                    moveTaskToBack(true);
                    return;
                }
                getBridge().getWebView().evaluateJavascript("!!(window.sprintlogBack && window.sprintlogBack())", (handled) -> {
                    if (!"true".equals(handled)) moveTaskToBack(true);
                });
            }
        });
    }
}
