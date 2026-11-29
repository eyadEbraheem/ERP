/** قائمة الصلاحيات. المدير عنده كل شي تلقائياً. */
export const PERMISSIONS: { code: string; module: string; action: string; description: string }[] = [];

function mod(module: string, label: string, actions: [string, string][]) {
  for (const [action, desc] of actions) {
    PERMISSIONS.push({ code: `${module}.${action}`, module, action, description: `${label}: ${desc}` });
  }
}

mod('dashboard', 'لوحة التحكم', [['view', 'عرض']]);
mod('materials', 'المواد', [
  ['view', 'عرض المواد والمخزون'],
  ['create', 'إضافة مادة'],
  ['edit', 'تعديل مادة'],
  ['view_cost', 'عرض التكاليف'],
]);
mod('inventory', 'المخزون والجرد', [
  ['view', 'عرض حركات المخزون'],
  ['opening', 'إدخال رصيد افتتاحي'],
  ['count', 'جرد وتسوية'],
  ['cancel', 'إلغاء افتتاحي أو جرد'],
]);
mod('purchases', 'المشتريات', [
  ['view', 'عرض'],
  ['create', 'إنشاء فاتورة'],
  ['edit', 'تعديل فاتورة'],
  ['cancel', 'إلغاء فاتورة'],
]);
mod('sales', 'المبيعات', [
  ['view', 'عرض'],
  ['create', 'إنشاء فاتورة'],
  ['edit', 'تعديل فاتورة'],
  ['cancel', 'إلغاء فاتورة'],
]);
mod('processing', 'الغربال والجاروشة والخلاط', [
  ['view', 'عرض'],
  ['create', 'إنشاء عملية'],
  ['edit', 'تعديل عملية'],
  ['cancel', 'إلغاء عملية'],
  ['override_price', 'تعديل سعر الخدمة يدوياً'],
]);
mod('wages', 'أجور العمال', [['view', 'عرض الكشوف']]);
mod('operating', 'تكاليف التشغيل', [['view', 'عرض']]);
mod('cash', 'الصندوق', [
  ['view', 'عرض'],
  ['owner', 'إيداع وسحب صاحب المعمل'],
]);
mod('suppliers', 'الموردون', [
  ['view', 'عرض'],
  ['create', 'إضافة'],
  ['edit', 'تعديل'],
]);
mod('customers', 'الزبائن', [
  ['view', 'عرض'],
  ['create', 'إضافة'],
  ['edit', 'تعديل'],
]);
mod('reports', 'التقارير', [
  ['view', 'عرض'],
  ['export', 'تصدير'],
]);
mod('assistant', 'المساعد الذكي', [['use', 'استعمال']]);
mod('settings', 'الإعدادات', [
  ['view', 'عرض'],
  ['edit', 'تعديل الإعدادات وأسعار الخدمات'],
  ['exchange_rate', 'إدخال سعر الدولار الحالي'],
]);
mod('users', 'المستخدمين', [['manage', 'إدارة المستخدمين والأدوار']]);
mod('audit', 'سجل التدقيق', [['view', 'عرض']]);

export const PERMISSION_CODES = new Set(PERMISSIONS.map((p) => p.code));
