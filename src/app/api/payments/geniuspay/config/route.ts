import { NextRequest, NextResponse } from "next/server";
import {
  getAgencyGeniusPayConfig,
  saveAgencyGeniusPayConfig,
  toMaskedConfig,
  GeniusPayEnvironment,
} from "@/lib/geniuspayServer";
import { hasServiceRoleKey } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

function resolveAppOrigin(req: NextRequest): string {
  const configured = (process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "localhost:3000";
  const proto = req.headers.get("x-forwarded-proto") || (host.includes("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function GET(req: NextRequest) {
  try {
    const companyId =
      req.nextUrl.searchParams.get("companyId") || "11111111-1111-1111-1111-111111111111";

    const config = await getAgencyGeniusPayConfig(companyId);
    const origin = resolveAppOrigin(req);
    const webhookUrl = `${origin}/api/payments/geniuspay/webhook?companyId=${encodeURIComponent(
      config.companyId
    )}`;

    return NextResponse.json({
      ok: true,
      config: toMaskedConfig(config),
      webhookUrl,
      hasServiceRoleKey: hasServiceRoleKey(),
    });
  } catch (err: any) {
    console.error("[GET /api/payments/geniuspay/config] Error:", err);
    return NextResponse.json(
      { ok: false, error: err?.message || "Erreur lecture configuration GeniusPay." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const companyId = String(body?.companyId || "11111111-1111-1111-1111-111111111111").trim();

    const environment: GeniusPayEnvironment =
      body?.environment === "production" ? "production" : "sandbox";

    const result = await saveAgencyGeniusPayConfig(companyId, {
      enabled: body?.enabled !== undefined ? Boolean(body.enabled) : true,
      environment,
      baseUrl: typeof body?.baseUrl === "string" ? body.baseUrl : undefined,
      apiKey: typeof body?.apiKey === "string" ? body.apiKey : undefined,
      apiSecret: typeof body?.apiSecret === "string" ? body.apiSecret : undefined,
      webhookSecret: typeof body?.webhookSecret === "string" ? body.webhookSecret : undefined,
    });

    const origin = resolveAppOrigin(req);
    const webhookUrl = `${origin}/api/payments/geniuspay/webhook?companyId=${encodeURIComponent(
      result.config.companyId
    )}`;

    return NextResponse.json({
      ok: true,
      config: toMaskedConfig(result.config),
      savedTo: result.savedTo,
      warning: result.warning,
      webhookUrl,
    });
  } catch (err: any) {
    console.error("[POST /api/payments/geniuspay/config] Error:", err);
    return NextResponse.json(
      { ok: false, error: err?.message || "Erreur lors de l'enregistrement de la configuration." },
      { status: 500 }
    );
  }
}
