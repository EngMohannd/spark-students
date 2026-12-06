# سجل طلاب مؤسسة سبارك

- `web/` : واجهة التطبيق (يقرأها التطبيق تلقائياً). عند رفع نسخة أعلى في `web/version.txt` يحمّلها التطبيق بنفسه وتظهر للموظفين شريطاً «يوجد تحديث جديد».
- `server/Code.gs` : كود Google Apps Script (الخادم).
- `android/` : مصدر تطبيق الأندرويد (بدون مفتاح التوقيع).
- `spark.apk` : آخر نسخة من التطبيق للتثبيت.
- `register/` : صفحة التسجيل الإلكتروني العامة للأهالي (`register/index.html`، تُبنى من `register/src.html` بالأمر `node build-register.js <رابط الخادم>`). تُنشر عبر GitHub Pages على:
  https://engmohannd.github.io/spark-students/register/
  التفعيل مرة واحدة: Settings ← Pages ← Source: Deploy from a branch ← `main` / `(root)` ← Save.
  رابط برنامج محدد: `.../register/?p=<معرف البرنامج>` ، وتتبّع الطلب: `.../register/?track`
- `vendor/qrcode.js` : مكتبة توليد رموز QR (MIT) تُدمج في التطبيق عند البناء.
