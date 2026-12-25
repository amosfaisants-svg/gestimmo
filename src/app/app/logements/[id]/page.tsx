"use client";

import { useState, useEffect } from "react";
import { Badge } from "@/components/ui/Badge";
import { ArrowLeft, MapPin, Pencil, Trash2, Home, FileText, Calendar, Key, X, Save, Phone } from "lucide-react";
import Link from "next/link";
import { formatUnitDisplay, getLeaseDisplayCode, calculateTenantDelay, parsePaymentDateToTimestamp, formatFCFA } from "@/lib/utils";
import { updateUnit, loadAllDataFromDatabase } from "@/lib/dataService";

const defaultUnits = [
  { id: "A-101", property: "Résidence Les Flamboyants", propertyId: "B-001", type: "3 Pièces", floor: "RDC", rent: 150000, charges: 15000, status: "OCCUPÉ", description: "Magnifique appartement de 3 pièces situé au RDC, avec une cour privative et accès direct à la piscine." },
  { id: "A-102", property: "Résidence Les Flamboyants", propertyId: "B-001", type: "4 Pièces", floor: "RDC", rent: 200000, charges: 20000, status: "OCCUPÉ", description: "Grand appartement 4 pièces." },
];

const defaultTenant = {
  id: "T-892",
  name: "Cora Richards",
  phone: "+225 01 02 03 04 05",
  email: "cora.richards@email.com",
};

const defaultHistory = [
  { id: 1, type: "Entrée", tenant: "Cora Richards", date: "12 Août 2026", note: "Bail de 1 an" },
  { id: 2, type: "Sortie", tenant: "Marc Antoine", date: "30 Juin 2026", note: "Fin de bail" },
  { id: 3, type: "Entrée", tenant: "Marc Antoine", date: "01 Juillet 2024", note: "Bail de 2 ans" },
];

export default function UnitDetailsPage({ params }: { params: { id: string } }) {
  const [activeTab, setActiveTab] = useState("overview");
  const [unit, setUnit] = useState<any>(null);
  const [activeLease, setActiveLease] = useState<any>(null);
  const [tenant, setTenant] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);

  // Modal states
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editType, setEditType] = useState("");
  const [editRent, setEditRent] = useState("");
  const [editCharges, setEditCharges] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editImage, setEditImage] = useState("");

  useEffect(() => {
    const loadUnitData = async () => {
      await loadAllDataFromDatabase();

      const decodedParam = decodeURIComponent(params.id || "").trim();
      const normParam = decodedParam.toUpperCase();

      const stored = localStorage.getItem("gestimmo_logements");
      const all = stored ? JSON.parse(stored) : defaultUnits;
      const found = all.find((u: any) => {
        const uId = String(u.id || "").trim().toUpperCase();
        const uLabel = String(u.unit || "").trim().toUpperCase();
        const uNum = String(u.unit_number || "").trim().toUpperCase();
        return uId === normParam || uLabel === normParam || uNum === normParam;
      });

      const matchIdentifiers = new Set<string>([normParam]);
      if (found?.id) matchIdentifiers.add(String(found.id).trim().toUpperCase());
      if (found?.unit) matchIdentifiers.add(String(found.unit).trim().toUpperCase());
      if (found?.unit_number) matchIdentifiers.add(String(found.unit_number).trim().toUpperCase());

      const matchesThisUnit = (candidateUnitId?: string | null, candidateUnitLabel?: string | null) => {
        const cId = String(candidateUnitId || "").trim().toUpperCase();
        const cLabel = String(candidateUnitLabel || "").trim().toUpperCase();
        return (cId && matchIdentifiers.has(cId)) || (cLabel && matchIdentifiers.has(cLabel));
      };

      const storedBaux = localStorage.getItem("gestimmo_baux");
      const allBaux: any[] = storedBaux ? JSON.parse(storedBaux) : [];
      const unitBaux = allBaux.filter((b: any) => matchesThisUnit(b.unitId, b.unit));

      const storedTenants = localStorage.getItem("gestimmo_locataires");
      const allTenants: any[] = storedTenants ? JSON.parse(storedTenants) : [];

      const storedPaiements = localStorage.getItem("gestimmo_paiements");
      const allPaiements: any[] = storedPaiements ? JSON.parse(storedPaiements) : [];

      const resolveTenantPhone = (tenantId?: string | null, tenantName?: string | null, savedPhone?: string | null): string => {
        if (savedPhone && savedPhone.trim() && savedPhone !== "Non renseigné") return savedPhone.trim();
        const normN = String(tenantName || "").trim().toLowerCase();
        const tMatch = allTenants.find(
          (t: any) =>
            (tenantId && t.id && String(t.id) === String(tenantId)) ||
            (normN && String(t.name || t.full_name || "").trim().toLowerCase() === normN)
        );
        return tMatch?.phone ? String(tMatch.phone).trim() : "";
      };

      const computeUnpaidForHistoryItem = (
        leaseObj: any,
        tenantId?: string | null,
        tenantName?: string | null,
        exitDateRaw?: string | null,
        savedAmount?: number,
        savedMonths?: number,
        savedPeriods?: string[]
      ): { unpaidAmount: number; unpaidMonths: number; unpaidPeriods: string[] } => {
        if (typeof savedAmount === "number") {
          return {
            unpaidAmount: savedAmount,
            unpaidMonths: typeof savedMonths === "number" ? savedMonths : 0,
            unpaidPeriods: Array.isArray(savedPeriods) ? savedPeriods : [],
          };
        }
        if (!leaseObj) {
          return { unpaidAmount: 0, unpaidMonths: 0, unpaidPeriods: [] };
        }
        const normN = String(tenantName || leaseObj.tenant || "").trim().toLowerCase();
        const tidLower = String(tenantId || leaseObj.tenantId || "").trim().toLowerCase();
        const tenantOnlyPayments = allPaiements.filter((p: any) => {
          if (!p) return false;
          const pLeaseId = String(p.leaseId || p.lease_id || "").trim();
          const pTid = String(p.tenantId || p.tenant_id || "").trim().toLowerCase();
          const pName = String(p.tenant || "").trim().toLowerCase();
          return (
            (leaseObj.id && pLeaseId && pLeaseId === String(leaseObj.id)) ||
            (tidLower && pTid && pTid === tidLower) ||
            (normN && pName && pName === normN)
          );
        });

        let refDate = new Date();
        if (exitDateRaw) {
          const ts = parsePaymentDateToTimestamp(exitDateRaw);
          if (ts) {
            refDate = new Date(ts);
          } else {
            const parsed = new Date(exitDateRaw);
            if (!isNaN(parsed.getTime())) refDate = parsed;
          }
        }

        const delay = calculateTenantDelay(
          { id: tenantId || leaseObj.tenantId, name: tenantName || leaseObj.tenant },
          { ...leaseObj, status: "ACTIF" },
          tenantOnlyPayments,
          refDate
        );
        return {
          unpaidAmount: delay.unpaidAmount || 0,
          unpaidMonths: delay.unpaidMonths || 0,
          unpaidPeriods: delay.unpaidPeriods || [],
        };
      };

      // Charger l'historique explicite d'occupation (déménagements enregistrés)
      let explicitOccupancyHistory: any[] = [];
      try {
        const rawOcc = localStorage.getItem("gestimmo_unit_occupancy_history");
        if (rawOcc) {
          const parsedOcc = JSON.parse(rawOcc);
          if (Array.isArray(parsedOcc)) {
            explicitOccupancyHistory = parsedOcc.filter((h: any) => matchesThisUnit(h.unitId, h.unitLabel));
          }
        }
      } catch {}

      // Construire l'historique d'occupation consolidé (sans doublons)
      const historyMap = new Map<string, any>();

      explicitOccupancyHistory.forEach((h: any) => {
        const key = h.leaseId ? `moveout-${h.leaseId}` : h.id;
        const linkedLease = unitBaux.find((b: any) => h.leaseId && b.id === h.leaseId);
        const phone = resolveTenantPhone(h.tenantId, h.tenant, h.tenantPhone);
        const unpaidInfo = computeUnpaidForHistoryItem(
          linkedLease,
          h.tenantId,
          h.tenant,
          h.exitDateIso || h.exitDate || h.date,
          h.unpaidAmount,
          h.unpaidMonths,
          h.unpaidPeriods
        );
        historyMap.set(key, {
          id: h.id || key,
          type: h.type || "Déménagement",
          tenant: h.tenant || "Ancien locataire",
          phone,
          unpaidAmount: unpaidInfo.unpaidAmount,
          unpaidMonths: unpaidInfo.unpaidMonths,
          unpaidPeriods: unpaidInfo.unpaidPeriods,
          date: h.exitDate || h.date || "-",
          note:
            h.note ||
            (h.entryDate ? `Entré le ${h.entryDate} • Déménagement` : "Déménagement (compte désactivé)"),
          tenantId: h.tenantId,
        });
      });

      unitBaux.forEach((b: any) => {
        const isActiveStatus = b.status === "ACTIF" || b.status === "Actif" || b.status === "EN PRÉAVIS" || b.status === "EN_PRÉAVIS";
        const phone = resolveTenantPhone(b.tenantId, b.tenant);
        if (isActiveStatus) {
          const currentUnpaid = computeUnpaidForHistoryItem(b, b.tenantId, b.tenant, null);
          historyMap.set(`active-${b.id}`, {
            id: `active-${b.id}`,
            type: "Entrée",
            tenant: b.tenant,
            phone,
            unpaidAmount: currentUnpaid.unpaidAmount,
            unpaidMonths: currentUnpaid.unpaidMonths,
            unpaidPeriods: currentUnpaid.unpaidPeriods,
            date: b.start || "-",
            note: b.status === "ACTIF" || b.status === "Actif" ? "Bail en cours" : "Bail en préavis",
            tenantId: b.tenantId,
          });
        } else if (!historyMap.has(`moveout-${b.id}`)) {
          const exitUnpaid = computeUnpaidForHistoryItem(
            b,
            b.tenantId,
            b.tenant,
            b.endDate || b.terminatedAt || b.end
          );
          historyMap.set(`ended-${b.id}`, {
            id: `ended-${b.id}`,
            type: b.moveOutReason ? "Déménagement" : "Sortie",
            tenant: b.tenant,
            phone,
            unpaidAmount: exitUnpaid.unpaidAmount,
            unpaidMonths: exitUnpaid.unpaidMonths,
            unpaidPeriods: exitUnpaid.unpaidPeriods,
            date: b.terminatedAt || b.end || b.start || "-",
            note: b.moveOutReason
              ? `${b.moveOutReason}${b.start ? ` (entré le ${b.start})` : ""}`
              : `Bail résilié${b.start ? ` (entré le ${b.start})` : ""}`,
            tenantId: b.tenantId,
          });
        }
      });

      setHistory(Array.from(historyMap.values()));

      const active = unitBaux.find(
        (b: any) => b.status === "ACTIF" || b.status === "Actif" || b.status === "actif" || b.status === "EN PRÉAVIS" || b.status === "EN_PRÉAVIS"
      );

      let foundTenant: any = null;
      if (active) {
        foundTenant = allTenants.find(
          (t: any) =>
            (active.tenantId && t.id === active.tenantId) ||
            (t.name && active.tenant && t.name.trim().toUpperCase() === active.tenant.trim().toUpperCase())
        );
      }

      if (active) {
        const activeTenantName = foundTenant?.name || active.tenant;
        setActiveLease(active);
        setTenant(
          foundTenant || {
            name: activeTenantName,
            phone: "Non renseigné",
            email: "Non renseigné",
            id: active.tenantId || "T-GEN",
          }
        );
        if (found) {
          setUnit({ ...found, status: "OCCUPÉ", tenant: activeTenantName });
        } else {
          setUnit({
            id: decodedParam,
            property: active.property || "-",
            propertyId: active.propertyId || "",
            type: "Appartement",
            floor: "-",
            rent: active.rent || 0,
            charges: active.charges || 0,
            status: "OCCUPÉ",
            tenant: activeTenantName,
            description: `Logement ${decodedParam}`,
          });
        }
      } else {
        // Aucun bail actif => appartement LIBRE / disponible immédiatement à la location
        setActiveLease(null);
        setTenant(null);
        if (found) {
          setUnit({ ...found, status: "NON OCCUPÉ", tenant: "-" });
        } else {
          setUnit({
            id: decodedParam,
            property: "-",
            propertyId: "",
            type: "Appartement",
            floor: "-",
            rent: 0,
            charges: 0,
            status: "NON OCCUPÉ",
            tenant: "-",
            description: `Logement ${decodedParam}`,
          });
        }
      }
    };

    loadUnitData();
  }, [params.id]);

  if (!unit) return <div className="p-8 text-center text-gray-500">Logement introuvable ou en cours de chargement...</div>;

  const openEditModal = () => {
    setEditType(unit.type || "");
    setEditRent(unit.rent?.toString() || "0");
    setEditCharges(unit.charges?.toString() || "0");
    setEditDescription(unit.description || "");
    setEditImage(unit.image || "");
    setIsEditModalOpen(true);
  };

  const handleUpdateUnit = async () => {
    let dbType: 'APPARTEMENT' | 'STUDIO' | 'VILLA' | 'MAGASIN' | 'BUREAU' = 'APPARTEMENT';
    const tUpper = editType.toUpperCase();
    if (tUpper.includes('STUDIO')) dbType = 'STUDIO';
    else if (tUpper.includes('VILLA')) dbType = 'VILLA';
    else if (tUpper.includes('MAGASIN') || tUpper.includes('LOCAL') || tUpper.includes('BOUTIQUE')) dbType = 'MAGASIN';
    else if (tUpper.includes('BUREAU')) dbType = 'BUREAU';
    else dbType = 'APPARTEMENT';

    const parsedRent = parseInt(editRent) || 0;
    const parsedCharges = parseInt(editCharges) || 0;

    const rawDesc = (editDescription || "").replace(/^\[TYPE:\s*[^\]]+\]\s*/, '').trim();
    const encodedDesc = rawDesc ? `[TYPE:${editType}] ${rawDesc}` : `[TYPE:${editType}]`;

    const updatedUnit = {
      ...unit,
      type: editType,
      rent: parsedRent,
      charges: parsedCharges,
      description: rawDesc,
      image: editImage
    };
    setUnit(updatedUnit);

    const stored = localStorage.getItem("gestimmo_logements");
    if (stored) {
      try {
        const all = JSON.parse(stored);
        const updatedAll = all.map((u: any) => u.id === unit.id ? updatedUnit : u);
        localStorage.setItem("gestimmo_logements", JSON.stringify(updatedAll));
      } catch (e) {
        console.error(e);
      }
    }

    try {
      await updateUnit(unit.id, {
        type: dbType,
        rent_amount: parsedRent,
        charges_amount: parsedCharges,
        description: encodedDesc
      });
      await loadAllDataFromDatabase();
    } catch (e) {
      console.error("Error updating unit in Supabase:", e);
    }

    window.dispatchEvent(new Event("storage"));
    window.dispatchEvent(new Event("gestimmo_logements_updated"));
    setIsEditModalOpen(false);
  };

  if (!unit) return <div className="p-8 text-center text-gray-500">Logement introuvable ou en cours de chargement...</div>;

  return (
    <div className="space-y-6 pt-12 md:pt-0 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <Link href="/app/logements">
            <button className="p-2 bg-white border border-app-border rounded-lg text-gray-500 hover:text-gray-900 hover:bg-gray-50 transition-colors">
              <ArrowLeft className="w-5 h-5" />
            </button>
          </Link>
          <div>
            <div className="flex items-center gap-3 mb-1">
              <h1 className="text-2xl font-bold text-gray-900">{formatUnitDisplay(unit.unit || unit.name || unit.id, 1, unit.type || "Appartement")}</h1>
              <Badge dot variant={unit.status === "OCCUPÉ" ? "success" : "default"} className={unit.status === "NON OCCUPÉ" ? "bg-gray-100 text-gray-600 hover:bg-gray-200 border-none" : ""}>
                {unit.status}
              </Badge>
            </div>
            <div className="flex items-center text-sm text-gray-500 gap-4">
              <span className="flex items-center">
                <Home className="w-4 h-4 mr-1.5" /> 
                <Link href={`/app/biens/${unit.propertyId}`} className="hover:text-primary hover:underline">{unit.property}</Link>
              </span>
              <span className="flex items-center"><MapPin className="w-4 h-4 mr-1.5" /> Étage: {unit.floor}</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {unit.status === "NON OCCUPÉ" && (
            <Link href={`/app/baux?unit=${unit.id}`}>
              <button type="button" className="bg-primary text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors flex items-center">
                <Key className="h-4 w-4 mr-2" /> Louer
              </button>
            </Link>
          )}
          <button type="button" onClick={openEditModal} className="bg-white border border-app-border text-gray-700 px-4 py-2 rounded-lg text-sm font-medium hover:bg-gray-50 transition-colors flex items-center">
            <Pencil className="h-4 w-4 mr-2" /> Modifier
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-app-border overflow-x-auto scrollbar-none">
        <button 
          onClick={() => setActiveTab("overview")}
          className={`px-4 py-3 text-sm font-semibold whitespace-nowrap transition-colors ${activeTab === "overview" ? "text-primary border-b-2 border-primary" : "text-gray-500 hover:text-gray-900"}`}
        >
          Vue d'ensemble
        </button>
        <button 
          onClick={() => setActiveTab("tenant")}
          className={`px-4 py-3 text-sm font-semibold whitespace-nowrap transition-colors ${activeTab === "tenant" ? "text-primary border-b-2 border-primary" : "text-gray-500 hover:text-gray-900"}`}
        >
          Contrat & Locataire
        </button>
        <button 
          onClick={() => setActiveTab("history")}
          className={`px-4 py-3 text-sm font-semibold whitespace-nowrap transition-colors ${activeTab === "history" ? "text-primary border-b-2 border-primary" : "text-gray-500 hover:text-gray-900"}`}
        >
          Historique d'occupation
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Left Column */}
        <div className={`${activeTab === "history" ? "xl:col-span-3" : "xl:col-span-2"} space-y-6`}>
          
          {activeTab !== "history" && (
          <div className="bg-white p-6 rounded-2xl border border-app-border shadow-sm">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Détails financiers</h2>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              <div className="bg-gray-50 p-4 rounded-xl border border-app-border">
                <p className="text-xs text-gray-500 mb-1">Loyer de base</p>
                <p className="text-xl font-bold text-gray-900">{formatFCFA(unit.rent || 0)}</p>
              </div>
              <div className="bg-gray-50 p-4 rounded-xl border border-app-border">
                <p className="text-xs text-gray-500 mb-1">Charges forfaitaires</p>
                <p className="text-xl font-bold text-gray-900">{formatFCFA(unit.charges || 0)}</p>
              </div>
              <div className="bg-gray-50 p-4 rounded-xl border border-app-border">
                <p className="text-xs text-gray-500 mb-1">Total Mensuel</p>
                <p className="text-xl font-bold text-primary">{formatFCFA((unit.rent || 0) + (unit.charges || 0))}</p>
              </div>
            </div>
          </div>
          )}

          {/* Historique Table */}
          {activeTab !== "tenant" && (
          <div className="bg-white rounded-2xl border border-app-border shadow-sm overflow-hidden flex flex-col">
            <div className="p-6 border-b border-app-border">
              <h2 className="text-lg font-semibold text-gray-900">Historique d'occupation</h2>
            </div>
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-primary-50/30 text-xs text-gray-500 uppercase tracking-wider border-b border-app-border">
                    <th className="px-6 py-4 font-medium">Type</th>
                    <th className="px-6 py-4 font-medium text-center">Date</th>
                    <th className="px-6 py-4 font-medium">Locataire</th>
                    <th className="px-6 py-4 font-medium text-center">Téléphone</th>
                    <th className="px-6 py-4 font-medium text-center">Impayés</th>
                    <th className="px-6 py-4 font-medium">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-app-border">
                  {history.length > 0 ? history.map((item) => (
                    <tr key={item.id} className="hover:bg-gray-50/50 transition-colors">
                      <td className="px-6 py-4 whitespace-nowrap text-sm">
                        <Badge
                          dot
                          variant={
                            item.type === "Entrée"
                              ? "success"
                              : item.type === "Déménagement"
                              ? "warning"
                              : "danger"
                          }
                        >
                          {item.type}
                        </Badge>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-600 text-center">
                        {item.date}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">
                        {item.tenantId ? (
                          <Link href={`/app/locataires/${item.tenantId}`} className="hover:text-primary hover:underline">
                            {item.tenant}
                          </Link>
                        ) : (
                          item.tenant
                        )}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-600 text-center">
                        {item.phone ? (
                          <a
                            href={`tel:${item.phone.replace(/\s+/g, "")}`}
                            className="inline-flex items-center gap-1.5 text-gray-700 hover:text-primary font-medium transition-colors"
                          >
                            <Phone className="h-3.5 w-3.5 text-gray-400 shrink-0" />
                            <span>{item.phone}</span>
                          </a>
                        ) : (
                          <span className="text-gray-400">—</span>
                        )}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-center">
                        {item.unpaidAmount > 0 ? (
                          <div className="inline-flex flex-col items-center gap-1">
                            <Badge dot variant="danger">
                              {formatFCFA(item.unpaidAmount)}
                            </Badge>
                            {item.unpaidMonths > 0 && (
                              <span
                                className="text-[11px] text-red-600 font-medium max-w-[180px] truncate"
                                title={Array.isArray(item.unpaidPeriods) ? item.unpaidPeriods.join(", ") : ""}
                              >
                                {item.unpaidMonths} mois impayé{item.unpaidMonths > 1 ? "s" : ""}
                              </span>
                            )}
                          </div>
                        ) : (
                          <Badge dot variant="success">
                            {item.type === "Entrée" ? "À jour" : "Soldé (0 F CFA)"}
                          </Badge>
                        )}
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-500 min-w-[220px] max-w-xs">
                        {item.note}
                      </td>
                    </tr>
                  )) : (
                    <tr>
                      <td colSpan={6} className="px-6 py-8 text-center text-gray-500 text-sm">
                        Aucun historique pour ce logement.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
          )}

        </div>

        {/* Right Column */}
        <div className="space-y-6">
          {/* Locataire Actuel */}
          {activeTab !== "history" && (
          <div className="bg-white p-6 rounded-2xl border border-app-border shadow-sm">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Locataire actuel</h2>
            {unit.status === "OCCUPÉ" && tenant ? (
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold text-lg">
                    {tenant?.name?.split(' ').map((n: string) => n[0]).join('')}
                  </div>
                  <div>
                    <Link href={`/app/locataires/${tenant?.id}`} className="text-base font-bold text-gray-900 hover:text-primary hover:underline">
                      {tenant?.name}
                    </Link>
                    <Link href={`/app/baux/${activeLease?.id}`} className="block text-sm font-medium text-primary hover:underline mt-0.5">
                      Bail N° {getLeaseDisplayCode(activeLease)}
                    </Link>
                  </div>
                </div>
                <div className="pt-4 border-t border-app-border space-y-2">
                  <p className="text-sm text-gray-600 flex items-center"><span className="w-20 text-gray-400">Téléphone:</span> {tenant?.phone}</p>
                  <p className="text-sm text-gray-600 flex items-center"><span className="w-20 text-gray-400">Email:</span> {tenant?.email}</p>
                </div>
                <Link href={`/app/locataires/${tenant?.id}/contrat`}>
                  <button type="button" className="w-full bg-white border border-app-border text-gray-700 px-4 py-2 rounded-lg text-sm font-medium hover:bg-gray-50 transition-colors flex items-center justify-center mt-2">
                    <FileText className="h-4 w-4 mr-2" /> Voir le contrat
                  </button>
                </Link>
              </div>
            ) : (
              <div className="text-center py-6">
                <p className="text-sm text-gray-500 mb-4">Ce logement est actuellement inoccupé.</p>
                <Link href={`/app/baux?unit=${unit.id}`}>
                  <button type="button" className="bg-primary text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors">
                    Créer un bail
                  </button>
                </Link>
              </div>
            )}
          </div>
          )}

          {/* Info Card */}
          {activeTab !== "tenant" && (
          <div className="bg-white p-6 rounded-2xl border border-app-border shadow-sm">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Informations</h2>
            {unit.image && (
              <div className="mb-4 h-48 w-full rounded-xl overflow-hidden border border-app-border">
                <img src={unit.image} alt="Logement" className="w-full h-full object-cover" />
              </div>
            )}
            <div className="space-y-4">
              <div>
                <p className="text-xs text-gray-500 mb-1">Type de bien</p>
                <p className="text-sm font-medium text-gray-900">{unit.type}</p>
              </div>
              <div className="pt-3 border-t border-app-border">
                <p className="text-xs text-gray-500 mb-1">Description</p>
                <p className="text-sm text-gray-900">{unit.description || "Aucune description"}</p>
              </div>
            </div>
          </div>
          )}
        </div>
      </div>

      {/* Modal d'édition */}
      {isEditModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-xl overflow-hidden flex flex-col">
            <div className="p-6 border-b border-app-border flex justify-between items-center bg-gray-50/50">
              <h2 className="text-xl font-bold text-gray-900">Modifier le logement {formatUnitDisplay(unit.unit || unit.name || unit.id, 1, unit.type || "Appartement")}</h2>
              <button onClick={() => setIsEditModalOpen(false)} className="p-2 hover:bg-gray-200 rounded-full text-gray-500 transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Type de bien *</label>
                <select 
                  className="w-full px-3 py-2 border border-app-border rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/20"
                  value={editType}
                  onChange={(e) => setEditType(e.target.value)}
                >
                  <option value="Studio">Studio</option>
                  <option value="Appartement">Appartement</option>
                  <option value="2 Pièces">2 Pièces</option>
                  <option value="3 Pièces">3 Pièces</option>
                  <option value="4 Pièces">4 Pièces</option>
                  <option value="Villa">Villa</option>
                  <option value="Bureau">Bureau</option>
                  <option value="Boutique">Boutique</option>
                  <option value="Magasin">Magasin</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Loyer de base *</label>
                  <input 
                    type="number" 
                    className="w-full px-3 py-2 border border-app-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20" 
                    value={editRent}
                    onChange={(e) => setEditRent(e.target.value)}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Charges</label>
                  <input 
                    type="number" 
                    className="w-full px-3 py-2 border border-app-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20" 
                    value={editCharges}
                    onChange={(e) => setEditCharges(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
                <textarea 
                  className="w-full px-3 py-2 border border-app-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 min-h-[100px]" 
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                ></textarea>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Image du logement</label>
                <input 
                  type="file" 
                  accept="image/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      const reader = new FileReader();
                      reader.onloadend = () => {
                        setEditImage(reader.result as string);
                      };
                      reader.readAsDataURL(file);
                    }
                  }}
                  className="w-full px-3 py-2 border border-app-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 file:mr-4 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-sm file:font-semibold file:bg-primary/10 file:text-primary hover:file:bg-primary/20" 
                />
                {editImage && (
                  <div className="mt-2 h-32 w-full rounded-lg overflow-hidden border border-app-border relative group">
                    <img src={editImage} alt="Aperçu" className="w-full h-full object-cover" />
                    <button type="button" onClick={() => setEditImage("")} className="absolute top-2 right-2 p-1.5 bg-red-500/80 text-white rounded-lg hover:bg-red-600 transition-colors opacity-0 group-hover:opacity-100">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            </div>
            <div className="p-6 border-t border-app-border bg-gray-50/50 flex justify-end gap-3">
              <button 
                onClick={() => setIsEditModalOpen(false)} 
                className="bg-white border border-app-border text-gray-700 px-4 py-2 rounded-lg text-sm font-medium hover:bg-gray-50 transition-colors"
              >
                Annuler
              </button>
              <button 
                onClick={handleUpdateUnit}
                className="bg-primary text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors flex items-center shadow-sm"
              >
                <Save className="h-4 w-4 mr-2" /> Enregistrer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
