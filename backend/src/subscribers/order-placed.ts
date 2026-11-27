import { SubscriberArgs, SubscriberConfig } from "@medusajs/framework";
import { orderPlacedNotificationWorkflow } from "../workflows/order-placed-notification";
import axios from "axios";

async function syncOrderNumberToRazorpay(container: any, orderId: string) {
  const keyId = process.env.RAZORPAY_TEST_KEY_ID || process.env.RAZORPAY_ID || "";
  const keySecret = process.env.RAZORPAY_TEST_KEY_SECRET || process.env.RAZORPAY_SECRET || "";
  if (!keyId || !keySecret) return;

  try {
    const query = container.resolve("query") as any;
    const { data: orders } = await query.graph({
      entity: "order",
      fields: ["id", "display_id", "metadata", "payment_collections.payments.*"],
      filters: { id: orderId },
    });
    const order = orders?.[0];
    if (!order) return;

    const payment = order.payment_collections?.[0]?.payments?.[0];
    const pData = (payment?.data || {}) as Record<string, any>;
    const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");

    let rzpPaymentId: string | undefined =
      pData.razorpay_payment_id ||
      (typeof pData.id === "string" && pData.id.startsWith("pay_") ? pData.id : undefined);

    const rzpOrderId: string | undefined = pData.razorpayOrder?.id || pData.order_id;
    if (!rzpPaymentId && rzpOrderId) {
      const { data: list } = await axios.get(
        `https://api.razorpay.com/v1/orders/${encodeURIComponent(rzpOrderId)}/payments`,
        { headers: { Authorization: `Basic ${auth}` }, timeout: 10000 }
      );
      const paid = (list?.items || []).find(
        (p: any) => p.status === "captured" || p.status === "authorized"
      );
      rzpPaymentId = paid?.id;
    }

    if (!rzpPaymentId) return;

    await axios.patch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(rzpPaymentId)}`,
      {
        notes: {
          order_number: `#${order.display_id}`,
          order_id: order.id,
          payment_mode: String(order.metadata?.payment_split_mode || "prepaid"),
        },
      },
      {
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
        },
        timeout: 10000,
      }
    );
  } catch (err: any) {
    console.warn("[Razorpay Notes Sync] Warning:", err?.message || err);
  }
}

export default async function orderPlacedHandler({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>) {
  console.log("🔔 order.placed subscriber triggered for order", data.id);
  try {
    const { result } = await orderPlacedNotificationWorkflow(container).run({
      input: data,
    });
    console.log("✅ Slack workflow finished", result);
  } catch (err) {
    console.error("❌ Slack workflow failed", err);
  }

  await syncOrderNumberToRazorpay(container, data.id);
}

export const config: SubscriberConfig = {
  event: "order.placed",
}; 