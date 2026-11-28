package ar.com.bedtime.btscinv;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.Bundle;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;

/**
 * Lector integrado de las Zebra TC20 (DataWedge).
 * - configure(): crea/actualiza el perfil "BTSCINV" de DataWedge para esta app: lector activo, salida por
 *   intent (broadcast) y salida por teclado apagada. Así no hay que configurar cada equipo a mano.
 * - Cada lectura llega a JS como el evento "scan" { data, labelType }.
 * - softTrigger(): arranca/corta la lectura desde un botón en pantalla.
 * Equipos que no son Zebra: el broadcast a DataWedge no tiene receptor y no pasa nada (la app usa el teclado).
 */
@CapacitorPlugin(name = "DataWedge")
public class DataWedgePlugin extends Plugin {
    static final String PROFILE = "BTSCINV";
    static final String SCAN_ACTION = "ar.com.bedtime.btscinv.SCAN";
    private static final String DW_ACTION = "com.symbol.datawedge.api.ACTION";

    private BroadcastReceiver receiver;

    @Override
    public void load() {
        receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                String data = intent.getStringExtra("com.symbol.datawedge.data_string");
                if (data == null) return;
                JSObject ev = new JSObject();
                ev.put("data", data);
                String type = intent.getStringExtra("com.symbol.datawedge.label_type");
                ev.put("labelType", type == null ? "" : type);
                notifyListeners("scan", ev);
            }
        };
        IntentFilter filter = new IntentFilter(SCAN_ACTION);
        filter.addCategory(Intent.CATEGORY_DEFAULT);
        if (Build.VERSION.SDK_INT >= 33) {
            getContext().registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED);
        } else {
            getContext().registerReceiver(receiver, filter);
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (receiver != null) getContext().unregisterReceiver(receiver);
    }

    private void sendToDataWedge(String extra, Object value) {
        Intent i = new Intent(DW_ACTION);
        if (value instanceof Bundle) i.putExtra(extra, (Bundle) value);
        else i.putExtra(extra, String.valueOf(value));
        i.setPackage("com.symbol.datawedge");
        getContext().sendBroadcast(i);
    }

    @PluginMethod
    public void configure(PluginCall call) {
        Bundle profile = new Bundle();
        profile.putString("PROFILE_NAME", PROFILE);
        profile.putString("PROFILE_ENABLED", "true");
        profile.putString("CONFIG_MODE", "CREATE_IF_NOT_EXIST");

        Bundle app = new Bundle();
        app.putString("PACKAGE_NAME", getContext().getPackageName());
        app.putStringArray("ACTIVITY_LIST", new String[]{"*"});
        profile.putParcelableArray("APP_LIST", new Bundle[]{app});

        ArrayList<Bundle> plugins = new ArrayList<>();

        Bundle barcode = new Bundle();
        barcode.putString("PLUGIN_NAME", "BARCODE");
        barcode.putString("RESET_CONFIG", "true");
        Bundle barcodeParams = new Bundle();
        barcodeParams.putString("scanner_selection", "auto");
        barcodeParams.putString("scanner_input_enabled", "true");
        barcode.putBundle("PARAM_LIST", barcodeParams);
        plugins.add(barcode);

        Bundle intentOut = new Bundle();
        intentOut.putString("PLUGIN_NAME", "INTENT");
        intentOut.putString("RESET_CONFIG", "true");
        Bundle intentParams = new Bundle();
        intentParams.putString("intent_output_enabled", "true");
        intentParams.putString("intent_action", SCAN_ACTION);
        intentParams.putString("intent_category", Intent.CATEGORY_DEFAULT);
        intentParams.putInt("intent_delivery", 2); // 2 = broadcast
        intentOut.putBundle("PARAM_LIST", intentParams);
        plugins.add(intentOut);

        Bundle keystroke = new Bundle();
        keystroke.putString("PLUGIN_NAME", "KEYSTROKE");
        keystroke.putString("RESET_CONFIG", "true");
        Bundle keyParams = new Bundle();
        keyParams.putString("keystroke_output_enabled", "false");
        keystroke.putBundle("PARAM_LIST", keyParams);
        plugins.add(keystroke);

        profile.putParcelableArrayList("PLUGIN_CONFIG", plugins);
        sendToDataWedge("com.symbol.datawedge.api.SET_CONFIG", profile);
        call.resolve();
    }

    @PluginMethod
    public void softTrigger(PluginCall call) {
        sendToDataWedge("com.symbol.datawedge.api.SOFT_SCAN_TRIGGER", "TOGGLE_SCANNING");
        call.resolve();
    }
}
