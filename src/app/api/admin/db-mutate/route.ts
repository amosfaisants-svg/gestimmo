import { NextRequest, NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabaseAdmin";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (val?: string | null): val is string =>
  Boolean(val && typeof val === "string" && UUID_REGEX.test(val.trim()));

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ ok: false, error: "Requête JSON invalide." }, { status: 400 });
    }

    const { action, id, updates } = body as {
      action?: string;
      id?: string;
      updates?: Record<string, any>;
    };

    if (!action || !id) {
      return NextResponse.json({ ok: false, error: "Paramètres action et id requis." }, { status: 400 });
    }

    const supabase = getSupabaseServerClient();
    if (!supabase) {
      return NextResponse.json({ ok: false, error: "Supabase non configuré côté serveur." }, { status: 503 });
    }

    // Si l'ID n'est pas un UUID Supabase (ex: ancien ID local O-123 / M-001), rien à supprimer côté SQL
    if (!isUuid(id)) {
      return NextResponse.json({ ok: true, skippedNonUuid: true });
    }

    switch (action) {
      case "delete_owner": {
        // 1. Détacher les biens et reversements liés à ce propriétaire pour éviter toute violation de clé étrangère
        await (supabase.from("properties") as any).update({ owner_id: null }).eq("owner_id", id);
        await (supabase.from("payouts") as any).update({ owner_id: null }).eq("owner_id", id);

        // 2. Supprimer le propriétaire
        const { error } = await (supabase.from("owners") as any).delete().eq("id", id);
        if (error) {
          console.error("[db-mutate] delete_owner error:", error);
          return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
        }
        return NextResponse.json({ ok: true });
      }

      case "update_owner": {
        const { error } = await (supabase.from("owners") as any).update(updates || {}).eq("id", id);
        if (error) {
          console.error("[db-mutate] update_owner error:", error);
          return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
        }
        return NextResponse.json({ ok: true });
      }

      case "delete_profile": {
        // 1. Détacher un éventuel locataire référençant profile_id
        await (supabase.from("tenants") as any).update({ profile_id: null }).eq("profile_id", id);

        // 2. Supprimer le profil collaborateur / gérant
        const { error } = await (supabase.from("profiles") as any).delete().eq("id", id);
        if (error) {
          console.error("[db-mutate] delete_profile error:", error);
          return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
        }
        return NextResponse.json({ ok: true });
      }

      case "update_profile": {
        const { error } = await (supabase.from("profiles") as any).update(updates || {}).eq("id", id);
        if (error) {
          console.error("[db-mutate] update_profile error:", error);
          return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
        }
        return NextResponse.json({ ok: true });
      }

      case "delete_company": {
        // 1. Collecter les IDs enfants de cette agence pour gérer les lignes où company_id serait NULL
        const [propsRes, tenantsRes, ownersRes] = await Promise.all([
          (supabase.from("properties") as any).select("id").eq("company_id", id),
          (supabase.from("tenants") as any).select("id").eq("company_id", id),
          (supabase.from("owners") as any).select("id").eq("company_id", id),
        ]);
        const propIds: string[] = (propsRes.data || []).map((r: any) => r.id).filter(Boolean);
        const tenantIds: string[] = (tenantsRes.data || []).map((r: any) => r.id).filter(Boolean);
        const ownerIds: string[] = (ownersRes.data || []).map((r: any) => r.id).filter(Boolean);

        let unitIds: string[] = [];
        if (propIds.length > 0) {
          const { data: uRows } = await (supabase.from("units") as any).select("id").in("property_id", propIds);
          unitIds = (uRows || []).map((r: any) => r.id).filter(Boolean);
        }

        let leaseIds: string[] = [];
        if (unitIds.length > 0) {
          const { data: lRows } = await (supabase.from("leases") as any).select("id").in("unit_id", unitIds);
          leaseIds.push(...(lRows || []).map((r: any) => r.id).filter(Boolean));
        }
        if (tenantIds.length > 0) {
          const { data: lRows2 } = await (supabase.from("leases") as any).select("id").in("tenant_id", tenantIds);
          leaseIds.push(...(lRows2 || []).map((r: any) => r.id).filter(Boolean));
        }
        leaseIds = Array.from(new Set(leaseIds));

        // 2. Supprimer les enregistrements liés par clés étrangères parentales
        if (leaseIds.length > 0) {
          await (supabase.from("payments") as any).delete().in("lease_id", leaseIds);
          await (supabase.from("lease_notices") as any).delete().in("lease_id", leaseIds);
        }
        if (unitIds.length > 0) {
          await (supabase.from("incidents") as any).delete().in("unit_id", unitIds);
          await (supabase.from("leases") as any).delete().in("unit_id", unitIds);
        }
        if (tenantIds.length > 0) {
          await (supabase.from("incidents") as any).delete().in("tenant_id", tenantIds);
          await (supabase.from("leases") as any).delete().in("tenant_id", tenantIds);
        }
        if (ownerIds.length > 0) {
          await (supabase.from("payouts") as any).delete().in("owner_id", ownerIds);
        }
        if (propIds.length > 0) {
          await (supabase.from("units") as any).delete().in("property_id", propIds);
        }

        // 3. Supprimer les enregistrements restants par company_id dans l'ordre inverse des clés étrangères
        const childTables = [
          "payments",
          "lease_notices",
          "incidents",
          "payouts",
          "leases",
          "units",
          "properties",
          "tenants",
          "owners",
          "profiles",
          "agency_payment_configs",
        ];

        for (const table of childTables) {
          const { error: childErr } = await (supabase.from(table) as any).delete().eq("company_id", id);
          if (childErr) {
            // Ignorer uniquement si la table ou colonne n'existe pas encore
            console.warn(`[db-mutate] delete_company cleanup ${table}:`, childErr.message);
          }
        }

        const { error } = await (supabase.from("companies") as any).delete().eq("id", id);
        if (error) {
          console.error("[db-mutate] delete_company error:", error);
          return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
        }
        return NextResponse.json({ ok: true });
      }

      case "update_company": {
        const { error } = await (supabase.from("companies") as any).update(updates || {}).eq("id", id);
        if (error) {
          console.error("[db-mutate] update_company error:", error);
          return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
        }
        return NextResponse.json({ ok: true });
      }

      case "delete_property": {
        // Supprimer d'abord les unités liées si nécessaire ou les détacher
        const { data: propUnits } = await (supabase.from("units") as any).select("id").eq("property_id", id);
        if (Array.isArray(propUnits) && propUnits.length > 0) {
          const unitIds = propUnits.map((u: any) => u.id);
          await (supabase.from("payments") as any).update({ unit_id: null }).in("unit_id", unitIds);
          await (supabase.from("lease_notices") as any).update({ unit_id: null }).in("unit_id", unitIds);
          await (supabase.from("incidents") as any).update({ unit_id: null }).in("unit_id", unitIds);
          await (supabase.from("leases") as any).update({ unit_id: null }).in("unit_id", unitIds);
          await (supabase.from("units") as any).delete().in("id", unitIds);
        }
        const { error } = await (supabase.from("properties") as any).delete().eq("id", id);
        if (error) {
          console.error("[db-mutate] delete_property error:", error);
          return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
        }
        return NextResponse.json({ ok: true });
      }

      case "delete_unit": {
        await (supabase.from("payments") as any).update({ unit_id: null }).eq("unit_id", id);
        await (supabase.from("lease_notices") as any).update({ unit_id: null }).eq("unit_id", id);
        await (supabase.from("incidents") as any).update({ unit_id: null }).eq("unit_id", id);
        await (supabase.from("leases") as any).update({ unit_id: null }).eq("unit_id", id);
        const { error } = await (supabase.from("units") as any).delete().eq("id", id);
        if (error) {
          console.error("[db-mutate] delete_unit error:", error);
          return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
        }
        return NextResponse.json({ ok: true });
      }

      case "delete_tenant": {
        await (supabase.from("payments") as any).update({ tenant_id: null }).eq("tenant_id", id);
        await (supabase.from("lease_notices") as any).update({ tenant_id: null }).eq("tenant_id", id);
        await (supabase.from("incidents") as any).update({ tenant_id: null }).eq("tenant_id", id);
        await (supabase.from("leases") as any).update({ tenant_id: null }).eq("tenant_id", id);
        const { error } = await (supabase.from("tenants") as any).delete().eq("id", id);
        if (error) {
          console.error("[db-mutate] delete_tenant error:", error);
          return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
        }
        return NextResponse.json({ ok: true });
      }

      case "delete_lease": {
        await (supabase.from("payments") as any).update({ lease_id: null }).eq("lease_id", id);
        await (supabase.from("lease_notices") as any).update({ lease_id: null }).eq("lease_id", id);
        const { error } = await (supabase.from("leases") as any).delete().eq("id", id);
        if (error) {
          console.error("[db-mutate] delete_lease error:", error);
          return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
        }
        return NextResponse.json({ ok: true });
      }

      default:
        return NextResponse.json({ ok: false, error: `Action non reconnue: ${action}` }, { status: 400 });
    }
  } catch (err: any) {
    console.error("[db-mutate] unexpected error:", err);
    return NextResponse.json({ ok: false, error: err?.message || "Erreur serveur." }, { status: 500 });
  }
}
