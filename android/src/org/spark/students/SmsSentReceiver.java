package org.spark.students;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.telephony.SmsManager;

/** Receives the "sent" result of an SMS and forwards it to the web layer. */
public class SmsSentReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String id = intent.getStringExtra("id");
        int rc = getResultCode();
        String err = "";
        if (rc != Activity.RESULT_OK) {
            if (rc == SmsManager.RESULT_ERROR_NO_SERVICE) err = "لا توجد تغطية شبكة";
            else if (rc == SmsManager.RESULT_ERROR_RADIO_OFF) err = "وضع الطيران مفعّل";
            else if (rc == SmsManager.RESULT_ERROR_NULL_PDU) err = "رقم أو نص غير صالح";
            else err = "فشل الإرسال من الشريحة (رمز " + rc + ")";
        }
        MainActivity a = MainActivity.instance;
        if (a != null && id != null) a.smsResult(id, rc == Activity.RESULT_OK, err);
    }
}
