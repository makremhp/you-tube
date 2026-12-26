import { neon } from "@neondatabase/serverless";
import { ensureSchema } from "../../server/db.js";
import { canPayWheel, settlePaidSpin } from "../../server/wheel.js";

const bot = (method, body) => fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});

// ويبهوك المدفوعات: يقبل فقط الطلبات التي تحمل السر المضبوط في setWebhook.
async function webhook(request, response) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || request.headers["x-telegram-bot-api-secret-token"] !== secret) {
    return response.status(401).json({ ok: false });
  }
  const { pre_checkout_query: checkout, message } = request.body ?? {};
  if (checkout) {
    let allowed = checkout.invoice_payload.startsWith("vidreward:"); // فواتير الإيداع الحالية
    if (checkout.invoice_payload.startsWith("wheel:")) {
      await ensureSchema();
      allowed = checkout.currency === "XTR" && checkout.invoice_payload.length > 6
        && await canPayWheel(checkout.invoice_payload.slice(6), checkout.from.id, checkout.total_amount);
    }
    await bot("answerPreCheckoutQuery", {
      pre_checkout_query_id: checkout.id, ok: allowed,
      ...(allowed ? {} : { error_message: "انتهت هذه الفاتورة، أنشئ فاتورة جديدة." }),
    });
  }
  const payment = message?.successful_payment;
  if (payment?.invoice_payload.startsWith("wheel:")) {
    await ensureSchema();
    const settled = await settlePaidSpin(payment.invoice_payload.slice(6), message.from.id, payment.telegram_payment_charge_id);
    if (!settled) {
      await bot("refundStarPayment", { user_id: message.from.id, telegram_payment_charge_id: payment.telegram_payment_charge_id });
    }
  }
  return response.status(200).json({ ok: true });
}

export default async function handler(request, response) {
  if (request.method === "POST") return webhook(request, response);
  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");
    return response.status(405).json({ ok: false, message: "Method not allowed" });
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    return response.status(503).json({
      ok: false,
      message: "Database is not configured",
    });
  }

  try {
    const sql = neon(databaseUrl);
    await sql`SELECT 1`;
    return response.status(200).json({ ok: true, database: "connected" });
  } catch {
    return response.status(503).json({
      ok: false,
      database: "disconnected",
    });
  }
}
