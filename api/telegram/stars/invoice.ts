type InvoiceResponse = { status: (code: number) => InvoiceResponse; json: (body: unknown) => void };

// أُلغي هذا المسار: فواتير Stars تُنشأ الآن عبر POST /api/deposits مع سجل الإيداع على الخادم.
export default function handler(_req: unknown, res: InvoiceResponse) {
  res.status(410).json({ message: "حدّث التطبيق ثم أعد المحاولة." });
}
