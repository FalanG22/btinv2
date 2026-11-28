package ar.com.bedtime.btscinv;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DataWedgePlugin.class); // antes de super.onCreate
        super.onCreate(savedInstanceState);
    }
}
