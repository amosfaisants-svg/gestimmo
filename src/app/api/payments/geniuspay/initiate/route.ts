import { NextRequest, NextResponse } from "next/server";
import {
  getAgencyGeniusPayConfig,
  createGeniusPayCheckout,
  mapOperatorToGeniusPayMethod,
  mapOperatorToDbMethod,
  normalizeIvoryCoastPhone,
} from "@/lib/geniuspayServer";
import { getSupabaseServerClient } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const toValidUuid = (val?: string | null): string | null =>
  val && UUID_REGEX.test(val.trim()) ? val.trim() : null;

function resolveAppOrigin(req: NextRequest): string {
  const configured = (process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "localhost:3000";
  const proto = req.headers.get("x-forwarded-proto") || (host.includes("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    const companyId = String(body?.companyId || "11111111-1111-1111-1111-111111111111").trim();
    const amount = Number(body?.amount || 0);
    const period = String(body?.period || "").trim();
    const tenantName = String(body?.tenantName || "Locataire").trim();
    const tenantEmail = String(body?.tenantEmail || "").trim();
    const phone = String(body?.phone || "").trim();
    const propertyName = String(body?.propertyName || "").trim();
    const unitDisplay = String(body?.unitDisplay || "").trim();
    const operator = String(body?.method || "").trim();

    if (!amount || isNaN(amount) || amount < 200) {
      return NextResponse.json(
        { ok: false, error: "Le montant du loyer doit être d'au moins 200 F CFA." },
        { status: 400 }
      );
    }

    if (!phone || phone.replace(/\D/g, "").length < 8) {
      return NextResponse.json(
        { ok: false, error: "Veuillez renseigner un numéro de téléphone Mobile Money valide." },
        { status: 400 }
      );
    }

    // 1. Charger la configuration GeniusPay de l'agence
    const config = await getAgencyGeniusPayConfig(companyId);

    if (!config.enabled) {
      return NextResponse.json(
        {
          ok: false,
          error: "Le paiement en ligne GeniusPay est actuellement désactivé par votre agence gestionnaire.",
        },
        { status: 403 }
      );
    }

    if (!config.apiKey || !config.apiSecret) {
      return NextResponse.json(
        {
          ok: false,
          code: "GENIUSPAY_NOT_CONFIGURED",
          error:
            "La passerelle GeniusPay n'est pas encore configurée par l'administrateur de votre agence (Paramètres → Portails & Accès → GeniusPay).",
        },
        { status: 400 }
      );
    }

    const now = new Date();
    const receiptNumber = `REC-${now.getFullYear()}-${Math.floor(100000 + Math.random() * 899999)}`;
    const origin = resolveAppOrigin(req);

    const successUrl = `${origin}/locataire?payment=success&receipt=${encodeURIComponent(
      receiptNumber
    )}&companyId=${encodeURIComponent(companyId)}`;
    const errorUrl = `${origin}/locataire?payment=error&receipt=${encodeURIComponent(
      receiptNumber
    )}&companyId=${encodeURIComponent(companyId)}`;

    const description = `Loyer ${period}${unitDisplay ? ` - ${unitDisplay}` : ""}${
      propertyName ? ` (${propertyName})` : ""
    }`;

    const leaseUuid = toValidUuid(body?.leaseId);
    const tenantUuid = toValidUuid(body?.tenantId);
    const unitUuid = toValidUuid(body?.unitId);
    const companyUuid = toValidUuid(companyId);

    // 2. Appeler l'API GeniusPay côté serveur
    const gpMethod = mapOperatorToGeniusPayMethod(operator);
    const gpResult = await createGeniusPayCheckout(config, {
      amount,
      currency: "XOF",
      paymentMethod: gpMethod,
      description,
      customer: {
        name: tenantName,
        email: tenantEmail || undefined,
        phone,
      },
      successUrl,
      errorUrl,
      metadata: {
        company_id: companyId,
        lease_id: leaseUuid || body?.leaseId || null,
        tenant_id: tenantUuid || body?.tenantId || null,
        unit_id: unitUuid || body?.unitId || null,
        tenant_name: tenantName,
        property_name: propertyName,
        unit_display: unitDisplay,
        period,
        receipt_number: receiptNumber,
        operator,
      },
    });

    if (!gpResult.ok || !gpResult.checkoutUrl) {
      return NextResponse.json(
        {
          ok: false,
          error: gpResult.errorMessage || "Impossible d'initialiser le paiement GeniusPay.",
          details: gpResult.raw,
        },
        { status: gpResult.httpStatus && gpResult.httpStatus >= 400 ? gpResult.httpStatus : 502 }
      );
    }

    const externalReference = gpResult.reference || receiptNumber;

    // 3. Créer la transaction EN_ATTENTE dans Supabase
    let paymentRecordId: string | null = null;
    const supabase = getSupabaseServerClient();
    if (supabase) {
      const dbMethod = mapOperatorToDbMethod(operator);
      const baseRow: Record<string, any> = {
        company_id: companyUuid,
        lease_id: leaseUuid,
        tenant_id: tenantUuid,
        unit_id: unitUuid,
        amount: Math.round(amount),
        payment_date: now.toISOString().split("T")[0],
        payment_method: dbMethod,
        period_month: period,
        receipt_number: receiptNumber,
        status: "EN_ATTENTE",
      };

      const extendedRow: Record<string, any> = {
        ...baseRow,
        provider: "GENIUSPAY",
        external_reference: externalReference,
        checkout_url: gpResult.checkoutUrl,
        phone_number: normalizeIvoryCoastPhone(phone),
      };

      const { data: inserted, error: insertErr } = await supabase
        .from("payments")
        .insert(extendedRow)
        .select("id")
        .maybeSingle();

      if (insertErr) {
        // Fallback si les colonnes additionnelles n'ont pas encore été migrées dans Supabase
        const { data: fallbackInserted, error: fallbackErr } = await supabase
          .from("payments")
          .insert(baseRow)
          .select("id")
          .maybeSingle();
        if (!fallbackErr && fallbackInserted?.id) {
          paymentRecordId = fallbackInserted.id;
        } else {
          console.warn("[GeniusPay initiate] Insert payments warning:", insertErr.message, fallbackErr?.message);
        }
      } else if (inserted?.id) {
        paymentRecordId = inserted.id;
      }
    }

    return NextResponse.json({
      ok: true,
      reference: externalReference,
      checkoutUrl: gpResult.checkoutUrl,
      receiptNumber,
      paymentId: paymentRecordId,
      environment: config.environment,
    });
  } catch (err: any) {
    console.error("[POST /api/payments/geniuspay/initiate] Error:", err);
    return NextResponse.json(
      { ok: false, error: err?.message || "Erreur serveur lors de l'initiation du paiement." },
      { status: 500 }
    );
  }
}
