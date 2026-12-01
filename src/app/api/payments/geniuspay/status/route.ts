import { NextRequest, NextResponse } from "next/server";
import {
  getAgencyGeniusPayConfig,
  fetchGeniusPayPaymentStatus,
} from "@/lib/geniuspayServer";
import { getSupabaseServerClient } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const reference = (req.nextUrl.searchParams.get("ref") || "").trim();
    const receipt = (req.nextUrl.searchParams.get("receipt") || "").trim();
    const companyId = (
      req.nextUrl.searchParams.get("companyId") || "11111111-1111-1111-1111-111111111111"
    ).trim();

    if (!reference && !receipt) {
      return NextResponse.json(
        { ok: false, error: "Paramètre ref ou receipt manquant." },
        { status: 400 }
      );
    }

    const supabase = getSupabaseServerClient();
    let paymentRow: any = null;

    if (supabase) {
      if (reference) {
        const { data } = await supabase
          .from("payments")
          .select("*")
          .eq("external_reference", reference)
          .maybeSingle();
        if (data) paymentRow = data;
      }
      if (!paymentRow && receipt) {
        const { data } = await supabase
          .from("payments")
          .select("*")
          .eq("receipt_number", receipt)
          .maybeSingle();
        if (data) paymentRow = data;
      }
    }

    // Si le webhook a déjà confirmé le paiement en base Supabase
    if (paymentRow && (paymentRow.status === "PAYÉ" || paymentRow.status === "VALIDÉ")) {
      return NextResponse.json({
        ok: true,
        status: "PAYÉ",
        reference: paymentRow.external_reference || reference || receipt,
        receiptNumber: paymentRow.receipt_number || receipt,
        amount: paymentRow.amount,
        paymentDate: paymentRow.payment_date,
        paymentId: paymentRow.id,
        source: "database",
      });
    }

    // Secours temps réel : interroger directement l'API GeniusPay si le webhook a quelques secondes de retard
    const refToCheck = paymentRow?.external_reference || reference;
    if (refToCheck) {
      const config = await getAgencyGeniusPayConfig(companyId);
      if (config.apiKey && config.apiSecret) {
        const liveCheck = await fetchGeniusPayPaymentStatus(config, refToCheck);
        if (liveCheck.ok && liveCheck.status === "PAYÉ") {
          if (supabase && paymentRow?.id) {
            await supabase
              .from("payments")
              .update({ status: "PAYÉ" })
              .eq("id", paymentRow.id);
          }
          return NextResponse.json({
            ok: true,
            status: "PAYÉ",
            reference: refToCheck,
            receiptNumber: paymentRow?.receipt_number || receipt,
            amount: paymentRow?.amount || liveCheck.amount,
            paymentDate: paymentRow?.payment_date || new Date().toISOString().split("T")[0],
            paymentId: paymentRow?.id || null,
            source: "geniuspay_api",
          });
        }

        if (liveCheck.ok && liveCheck.status === "ÉCHOUÉ") {
          if (supabase && paymentRow?.id) {
            await supabase
              .from("payments")
              .update({ status: "ÉCHOUÉ" })
              .eq("id", paymentRow.id);
          }
          return NextResponse.json({
            ok: true,
            status: "ÉCHOUÉ",
            reference: refToCheck,
            receiptNumber: paymentRow?.receipt_number || receipt,
            source: "geniuspay_api",
          });
        }
      }
    }

    return NextResponse.json({
      ok: true,
      status: paymentRow?.status || "EN_ATTENTE",
      reference: refToCheck || receipt,
      receiptNumber: paymentRow?.receipt_number || receipt,
      source: "pending",
    });
  } catch (err: any) {
    console.error("[GET /api/payments/geniuspay/status] Error:", err);
    return NextResponse.json(
      { ok: false, error: err?.message || "Erreur vérification statut paiement." },
      { status: 500 }
    );
  }
}
