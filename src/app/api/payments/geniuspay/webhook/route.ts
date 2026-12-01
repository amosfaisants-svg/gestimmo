import { NextRequest, NextResponse } from "next/server";
import {
  getAgencyGeniusPayConfig,
  verifyGeniusPayWebhookSignature,
  mapOperatorToDbMethod,
} from "@/lib/geniuspayServer";
import { getSupabaseServerClient } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const toValidUuid = (val?: string | null): string | null =>
  val && UUID_REGEX.test(val.trim()) ? val.trim() : null;

export async function POST(req: NextRequest) {
  try {
    // 1. Lire le corps brut (INDISPENSABLE pour la vérification HMAC SHA-256)
    const rawBody = await req.text();
    const signature = req.headers.get("x-webhook-signature") || "";
    const timestamp = req.headers.get("x-webhook-timestamp") || "";
    const headerEvent = req.headers.get("x-webhook-event") || "";

    let payload: any = null;
    try {
      payload = rawBody ? JSON.parse(rawBody) : null;
    } catch {
      return NextResponse.json({ ok: false, error: "Payload JSON invalide." }, { status: 400 });
    }

    const dataObj = payload?.data || payload || {};
    const metadata = dataObj?.metadata || payload?.metadata || {};

    const companyId = String(
      req.nextUrl.searchParams.get("companyId") ||
        metadata?.company_id ||
        "11111111-1111-1111-1111-111111111111"
    ).trim();

    // 2. Charger la config GeniusPay de l'agence et vérifier la signature HMAC SHA-256
    const config = await getAgencyGeniusPayConfig(companyId);

    if (config.webhookSecret) {
      const isValid = verifyGeniusPayWebhookSignature(
        rawBody,
        timestamp,
        signature,
        config.webhookSecret
      );
      if (!isValid) {
        console.warn("[GeniusPay Webhook] Signature HMAC invalide pour companyId:", companyId);
        return NextResponse.json(
          { ok: false, error: "Signature webhook invalide." },
          { status: 401 }
        );
      }
    }

    const eventId = String(payload?.id || dataObj?.event_id || "").trim();
    const eventType = String(headerEvent || payload?.event || payload?.type || "").toLowerCase();
    const paymentStatusRaw = String(dataObj?.status || "").toLowerCase();
    const externalReference = String(
      dataObj?.reference || dataObj?.payment_reference || dataObj?.transaction_id || ""
    ).trim();
    const receiptNumber = String(metadata?.receipt_number || "").trim();

    const isSuccessEvent =
      eventType.includes("success") ||
      eventType.includes("completed") ||
      eventType.includes("paid") ||
      ["success", "succeeded", "completed", "paid", "approved"].includes(paymentStatusRaw);

    const isFailureEvent =
      eventType.includes("fail") ||
      eventType.includes("cancel") ||
      eventType.includes("expire") ||
      ["failed", "cancelled", "canceled", "expired", "rejected"].includes(paymentStatusRaw);

    const supabase = getSupabaseServerClient();
    if (!supabase) {
      return NextResponse.json({ received: true, processed: false, reason: "supabase_not_configured" });
    }

    // 3. Idempotence : vérifier si cet événement webhook (id) a déjà été traité
    if (eventId) {
      const { data: alreadyProcessed } = await supabase
        .from("payments")
        .select("id, status")
        .eq("webhook_event_id", eventId)
        .maybeSingle();

      if (alreadyProcessed) {
        return NextResponse.json({
          received: true,
          idempotent: true,
          paymentId: alreadyProcessed.id,
        });
      }
    }

    // 4. Retrouver la ligne de paiement existante (par external_reference ou receipt_number)
    let existingPayment: any = null;

    if (externalReference) {
      const { data } = await supabase
        .from("payments")
        .select("*")
        .eq("external_reference", externalReference)
        .maybeSingle();
      if (data) existingPayment = data;
    }

    if (!existingPayment && receiptNumber) {
      const { data } = await supabase
        .from("payments")
        .select("*")
        .eq("receipt_number", receiptNumber)
        .maybeSingle();
      if (data) existingPayment = data;
    }

    const targetStatus = isSuccessEvent ? "PAYÉ" : isFailureEvent ? "ÉCHOUÉ" : null;

    if (existingPayment && targetStatus) {
      // Ne jamais rétrograder un paiement déjà PAYÉ
      if (existingPayment.status === "PAYÉ" && targetStatus !== "PAYÉ") {
        return NextResponse.json({ received: true, skipped: "already_paid" });
      }

      const updateFields: Record<string, any> = {
        status: targetStatus,
      };
      if (eventId) updateFields.webhook_event_id = eventId;
      if (externalReference && !existingPayment.external_reference) {
        updateFields.external_reference = externalReference;
      }

      const { error: updErr } = await supabase
        .from("payments")
        .update(updateFields)
        .eq("id", existingPayment.id);

      if (updErr) {
        // Fallback sans colonnes additionnelles
        await supabase
          .from("payments")
          .update({ status: targetStatus })
          .eq("id", existingPayment.id);
      }
    } else if (!existingPayment && isSuccessEvent) {
      // Créer la ligne de paiement si elle n'avait pas encore été enregistrée
      const now = new Date();
      const amount = Number(dataObj?.amount || 0) || 0;
      const newReceipt =
        receiptNumber || `REC-${now.getFullYear()}-${Math.floor(100000 + Math.random() * 899999)}`;

      const baseRow: Record<string, any> = {
        company_id: toValidUuid(companyId),
        lease_id: toValidUuid(metadata?.lease_id),
        tenant_id: toValidUuid(metadata?.tenant_id),
        unit_id: toValidUuid(metadata?.unit_id),
        amount: Math.round(amount),
        payment_date: now.toISOString().split("T")[0],
        payment_method: mapOperatorToDbMethod(dataObj?.payment_method || metadata?.operator),
        period_month: String(metadata?.period || ""),
        receipt_number: newReceipt,
        status: "PAYÉ",
      };

      const { error: insErr } = await supabase.from("payments").insert({
        ...baseRow,
        provider: "GENIUSPAY",
        external_reference: externalReference || newReceipt,
        webhook_event_id: eventId || null,
      });

      if (insErr) {
        await supabase.from("payments").insert(baseRow);
      }
    }

    // 5. Réponse rapide 200 OK (< 5 secondes)
    return NextResponse.json({
      received: true,
      event: eventType || "unknown",
      reference: externalReference || receiptNumber,
      status: targetStatus || "ignored",
    });
  } catch (err: any) {
    console.error("[POST /api/payments/geniuspay/webhook] Error:", err);
    return NextResponse.json(
      { ok: false, error: err?.message || "Erreur traitement webhook." },
      { status: 500 }
    );
  }
}
