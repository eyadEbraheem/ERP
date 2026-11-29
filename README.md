# FeedMaster ERP

نظام إدارة معمل أعلاف: المخزون والمواد، المشتريات والمبيعات، التصنيع وتكاليفه، أجور العمال والمازوت، والخدمات.
وثيقة التصميم الكاملة: [`docs/00-design.md`](docs/00-design.md).

| الجزء | التقنية | المجلد |
|---|---|---|
| Backend | NestJS 12.6.3 + Prisma 7.10.1 + PostgreSQL 18 | `api/` |
| Frontend | Next.js 16.4.6 (App Router) + TypeScript 6.0.3 + Tailwind 4.3.5 | `web/` |

## حالة المراحل

| المرحلة | المحتوى | الحالة |
|---|---|---|
| 1 | قاعدة البيانات، المخزون، المشتريات، المبيعات | ✅ جاهزة |
| 2 | الغربال والجاروشة والخلاط وتكلفة الإنتاج | ✅ جاهزة (مواد المعمل) |
| 3 | أجور العمال والمازوت والخدمات | ⏳ |
| 4 | التقارير ولوحة التحكم الكاملة | ⏳ |
| 5 | تعدد الأجهزة والنسخ الاحتياطي والاختبارات | ⏳ |
| 6 | المساعد الذكي | ⏳ |

---

## التشغيل على Windows (أول مرة)

المطلوب على الجهاز: Node.js 24.19.0، PostgreSQL 18، Git.

### 1. قاعدة البيانات

افتح **SQL Shell (psql)** أو pgAdmin واعمل قاعدتين (وحدة للنظام ووحدة للاختبارات):

```sql
CREATE DATABASE feedmaster;
CREATE DATABASE feedmaster_test;
```

### 2. الـ Backend

```bash
cd api
```

```bash
copy .env.example .env
```

افتح `api\.env` وعدّل:
- `DATABASE_URL` و `TEST_DATABASE_URL`: حط كلمة سر مستخدم `postgres` بدل `CHANGE_ME`.
- `ADMIN_USERNAME` و `ADMIN_PASSWORD`: اسم وكلمة سر المدير (8 أحرف على الأقل، فيها أحرف وأرقام).

```bash
npm install
```

```bash
npm run db:migrate
```

```bash
npm run db:seed
```

```bash
npm run build
```

### 3. الواجهة

```bash
cd ..\web
```

```bash
copy .env.example .env.local
```

```bash
npm install
```

```bash
npm run build
```

## التشغيل اليومي

بنافذتين منفصلتين:

```bash
cd api && npm start
```

```bash
cd web && npm start
```

وبعدها افتح من المتصفح:
- على نفس الجهاز: `http://localhost:3000`
- من أي جهاز على شبكة المعمل: `http://<عنوان-الجهاز-الرئيسي>:3000` (العنوان بتعرفه بأمر `ipconfig`، مثلاً `192.168.1.10`)

> إذا ما فتح من الأجهزة التانية، اسمح للمنفذ 3000 بجدار حماية Windows.
> التشغيل التلقائي مع إقلاع الجهاز والنسخ الاحتياطي بالمرحلة 5.

## الاختبارات

بتشتغل على `feedmaster_test` بس، وبتمسحها قبل كل تشغيل. ما بتلمس بياناتك الحقيقية.

```bash
cd api && npm test
```

## بعد كل تحديث للكود

```bash
cd api && npm install && npm run db:migrate && npm run build
```

```bash
cd web && npm install && npm run build
```
