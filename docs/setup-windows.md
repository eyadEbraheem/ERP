# تشغيل FeedMaster على لابتوب Windows فاضي

دليل كامل من الصفر: شو بتنزّل، وأي إصدار، وكيف بتشغّل النظام.

## الخلاصة: شو لازم تنزّل

| البرنامج | الإصدار | بيفرق الإصدار؟ |
|---|---|---|
| **Node.js** | **24.19.0** (LTS، نسخة Windows 64-bit) | **نعم.** المشروع مكتوب ومجرّب على Node 24. أي إصدار أقدم من 24.19.0 ممكن ما يشتغل. إذا ما لقيت 24.19.0 بالضبط، نزّل أحدث 24.x. **لا تنزّل 22 أو أقدم.** |
| **npm** | بيجي مع Node.js تلقائياً | لا، ما بتنزّله لحاله. |
| **PostgreSQL** | **18** (يلي عندك 18.6) | **نعم، لازم 18 على كل الأجهزة.** النسخ الاحتياطية (المرحلة 5) يلي بتنعمل على PostgreSQL 18 ما بتنرجع على إصدار أقدم. أي 18.x ماشي، والأفضل 18.6 متل جهازك. |
| **Git** | أي إصدار حديث (يلي عندك 2.55) | لا. بس لتنزيل الكود وتحديثه. |
| **متصفح** | Chrome أو Edge حديث | لا. |
| **مكتبات المشروع** (NestJS، Prisma، Next.js…) | **ما بتنزّلها بإيدك** | `npm install` بينزّلها **بنفس الإصدارات بالضبط** من ملف `package-lock.json`. |

**الجهاز:** Windows 10 أو 11 بـ 64-bit، وذاكرة 8GB أو أكتر، و5GB فاضيين على الأقل.

---

## 1. تنزيل البرامج

### 1.1 Git
1. من الموقع الرسمي **git-scm.com** ← Download for Windows.
2. شغّل الملف، واضغط Next على كل الخيارات الافتراضية لآخر شي.

### 1.2 Node.js
1. من الموقع الرسمي **nodejs.org** ← Download ← اختار **v24.19.0 (LTS)** ← **Windows Installer (.msi)** ← **x64**.
   - إذا مو ظاهر بالصفحة الرئيسية، من «Previous Releases» أو «All releases».
2. شغّل الملف واضغط Next على الخيارات الافتراضية.
   - خيار «Tools for Native Modules» **ما بتحتاجه**، اتركه بدون إشارة.

### 1.3 PostgreSQL 18
1. من الموقع الرسمي **postgresql.org** ← Download ← Windows ← «Download the installer» ← اختار **18.x** لـ Windows x86-64.
2. شغّل الملف:
   - المكوّنات: خلّي **PostgreSQL Server** و **Command Line Tools** و **pgAdmin 4**. **Stack Builder** ما بتحتاجه.
   - **كلمة سر المستخدم `postgres`:** اكتبها وانتبه عليها منيح، رح تحتاجها بالخطوة 4.
     الأفضل تكون **أحرف إنجليزية وأرقام بس** (بدون `@ # % / :`)، مشان ما تعمل مشكلة برابط الاتصال.
   - المنفذ (Port): خلّيه **5432**.
   - اللغة (Locale): الافتراضي.
3. بآخر التثبيت، شيل إشارة «Launch Stack Builder» واضغط Finish.

### 1.4 التأكد من التثبيت
افتح **Command Prompt** (اكتب `cmd` بقائمة ابدأ). **هالدليل كله مكتوب لـ Command Prompt.**
كل أمر لحاله:

```bash
node -v
```

لازم يطلع `v24.19.0` أو أحدث من 24.

```bash
npm -v
```

```bash
git --version
```

```bash
"C:\Program Files\PostgreSQL\18\bin\psql" --version
```

لازم يطلع `psql (PostgreSQL) 18.x`.

> إذا طلع «is not recognized» بعد ما نزّلت البرنامج، سكّر نافذة Command Prompt وافتح وحدة جديدة.

---

## 2. تنزيل الكود

اختار وين بدك المشروع، مثلاً `C:\FeedMaster`:

```bash
cd C:\
```

```bash
git clone https://github.com/eyadEbraheem/ERP.git FeedMaster
```

إذا طلب منك تسجّل دخول على GitHub، سجّل بحسابك (الريبو خاص).

```bash
cd C:\FeedMaster
```

الشغل لسا على فرع التطوير، فلازم تنتقل عليه:

```bash
git checkout claude/funny-hopper-lye7rg
```

---

## 3. إنشاء قواعد البيانات

افتح **SQL Shell (psql)** من قائمة ابدأ (بينزل مع PostgreSQL):
- اضغط Enter على Server و Database و Port و Username (القيم الافتراضية).
- اكتب كلمة سر `postgres` (ما رح تشوف الأحرف وانت عم تكتب، هاد طبيعي).

لما يصير السطر بيبلّش بـ `postgres=#`، اكتب كل أمر لحاله:

```sql
CREATE DATABASE feedmaster;
```

```sql
CREATE DATABASE feedmaster_test;
```

```sql
CREATE DATABASE feedmaster_trial;
```

كل أمر لازم يطبع `CREATE DATABASE`. بعدين اطلع:

```sql
\q
```

| القاعدة | لشو |
|---|---|
| `feedmaster` | الشغل الحقيقي |
| `feedmaster_trial` | التجربة والتدريب |
| `feedmaster_test` | للاختبارات التلقائية بس، وبتنمسح كل مرة |

---

## 4. تجهيز الـ Backend (`api`)

ارجع لـ Command Prompt:

```bash
cd C:\FeedMaster\api
```

```bash
copy .env.example .env
```

```bash
notepad .env
```

بالملف يلي فتح، غيّر:
1. **`DATABASE_URL`:** حط كلمة سر `postgres` بدل `CHANGE_ME`. وإذا بدك تبلّش بالتجربة، غيّر `feedmaster` لـ `feedmaster_trial`.
2. **`TEST_DATABASE_URL`:** حط كلمة السر بدل `CHANGE_ME`.
3. **`ADMIN_USERNAME`:** اسم دخول المدير (أحرف إنجليزية).
4. **`ADMIN_PASSWORD`:** كلمة سر المدير، 8 أحرف على الأقل وفيها أحرف وأرقام.

مثال:

```
DATABASE_URL="postgresql://postgres:MyPass123@localhost:5432/feedmaster?schema=public"
TEST_DATABASE_URL="postgresql://postgres:MyPass123@localhost:5432/feedmaster_test?schema=public"
ADMIN_USERNAME="admin"
ADMIN_PASSWORD="Factory2026"
```

احفظ (Ctrl+S) وسكّر Notepad. بعدين كل أمر لحاله:

```bash
npm install
```

بياخد كم دقيقة أول مرة، وبينزّل كل مكتبات الـ Backend بإصداراتها المضبوطة.

```bash
npm run db:migrate
```

لازم يطبع `All migrations have been successfully applied`.

```bash
npm run db:seed
```

لازم يطبع «انعمل حساب المدير» و«البيانات الأساسية جاهزة».

```bash
npm run build
```

**اختياري، للتأكد إنو كل شي سليم:**

```bash
npm test
```

لازم يطلع بالآخر `# fail 0`.

---

## 5. تجهيز الواجهة (`web`)

```bash
cd C:\FeedMaster\web
```

```bash
copy .env.example .env.local
```

ما في شي لازم يتغيّر بهالملف.

```bash
npm install
```

```bash
npm run build
```

لازم يطبع `Compiled successfully` وقائمة بالصفحات.

---

## 6. التشغيل

بدك **نافذتين Command Prompt** مفتوحين طول ما النظام شغّال.

**النافذة الأولى (الـ Backend):**

```bash
cd C:\FeedMaster\api
```

```bash
npm start
```

لازم يطبع `FeedMaster API: http://127.0.0.1:4000`.

**النافذة التانية (الواجهة):**

```bash
cd C:\FeedMaster\web
```

```bash
npm start
```

بعدين افتح المتصفح على:

```
http://localhost:3000
```

وسجّل دخول باسم وكلمة سر المدير يلي حطيتهن بالخطوة 4.

**للإيقاف:** بكل نافذة اضغط **Ctrl+C**.

> التشغيل التلقائي مع إقلاع الجهاز (بدون نوافذ) جاي بالمرحلة 5.

---

## 7. الفتح من أجهزة تانية على شبكة المعمل (اختياري هلق)

1. اعرف عنوان الجهاز الرئيسي:

```bash
ipconfig
```

دوّر على **IPv4 Address**، مثلاً `192.168.1.10`.

2. افتح المنفذ 3000 بجدار الحماية: افتح **Command Prompt كمسؤول** (كبسة يمين ← Run as administrator):

```bash
netsh advfirewall firewall add rule name="FeedMaster" dir=in action=allow protocol=TCP localport=3000
```

3. من أي جهاز أو موبايل على نفس الشبكة:

```
http://192.168.1.10:3000
```

---

## 8. تحديث الكود لاحقاً

لما ينضاف شي جديد على GitHub، وقّف النافذتين (Ctrl+C)، وبعدين:

```bash
cd C:\FeedMaster
```

```bash
git pull
```

```bash
cd api
```

```bash
npm install
```

```bash
npm run db:migrate
```

```bash
npm run build
```

```bash
cd ..\web
```

```bash
npm install
```

```bash
npm run build
```

وشغّل النافذتين من جديد (الخطوة 6).

---

## 9. مشاكل شائعة

| الرسالة | السبب | الحل |
|---|---|---|
| `'node' is not recognized` | النافذة انفتحت قبل التثبيت | سكّر Command Prompt وافتح وحدة جديدة |
| `P1001: Can't reach database server` | PostgreSQL مو شغّال | قائمة ابدأ ← `services.msc` ← **postgresql-x64-18** ← Start |
| `password authentication failed` | كلمة السر بـ `.env` غلط | صحّحها بـ `notepad .env` |
| `P3018` أو `P3009` بـ `db:migrate` | القاعدة فيها جداول قديمة | احذف القاعدة واعملها من جديد بـ SQL Shell: `DROP DATABASE feedmaster WITH (FORCE);` وبعدين `CREATE DATABASE feedmaster;` ⚠️ **هاد بيمسح كل بياناتها** |
| `ADMIN_PASSWORD ...` بـ `db:seed` | كلمة سر المدير ضعيفة أو ما تغيّرت | 8 أحرف على الأقل، فيها أحرف وأرقام |
| `EADDRINUSE` أو `port 3000 is already in use` | النظام شغّال بنافذة تانية | سكّر النافذة القديمة أو اضغط فيها Ctrl+C |
| الصفحة فاتحة بس فيها «الخادم مو شغّال» | نافذة `api` مسكّرة | شغّل `npm start` بمجلد `api` |
| `EPERM` أو `EBUSY` وقت `npm install` | النظام شغّال وعم يستعمل الملفات | وقّف النافذتين وأعد الأمر |
| بعد التحديث الصفحات قديمة | ما انعمل `build` أو ما انعاد التشغيل | الخطوة 8 كاملة، وبعدين أعد التشغيل |
| كلمة سر `postgres` فيها رموز متل `@` أو `#` | الرموز بتخرّب رابط الاتصال | بـ `.env` اكتب `@` كـ `%40` و `#` كـ `%23` و `%` كـ `%25` |
