-- الفواتير يلي انعملت قبل المرحلة 3 كانت مدفوعة كاملة: منعبّي المدفوع من الدفعات الفعّالة
UPDATE "PurchaseInvoice" p
SET "paidTotal" = COALESCE((SELECT SUM(amount) FROM "Payment" WHERE "purchaseInvoiceId" = p.id AND NOT voided), 0);

UPDATE "SalesInvoice" s
SET "paidTotal" = COALESCE((SELECT SUM(amount) FROM "Payment" WHERE "salesInvoiceId" = s.id AND NOT voided), 0);
