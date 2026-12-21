package com.azcade.qa.fixture;

import android.app.Activity;
import android.os.Bundle;
import android.widget.TextView;

/** Offline installation fixture. No SDK integration or reward eligibility. */
public final class MainActivity extends Activity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        TextView message = new TextView(this);
        message.setText("AZCADE QA fixture launched.\n\nInstallation test only. No gameplay, wallet, rewards or SDK integration.");
        setContentView(message);
    }
}
