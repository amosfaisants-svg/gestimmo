"use client";

import { useState, useEffect, Suspense } from "react";
import { Badge } from "@/components/ui/Badge";
import { useSearchParams } from "next/navigation";
import { 
  Search, UserMinus, Calendar, Plus, FileText, CheckCircle2, 
  Clock, AlertTriangle, Printer, Download, X, ArrowRight, ShieldCheck, 
  DollarSign, Building2, User, Phone, Wrench, Trash2, Save, Loader2
} from "lucide-react";
import Link from "next/link";
import { usePermissions } from "@/hooks/usePermissions";
import { AccessDeniedCard } from "@/components/ui/AccessDeniedCard";
import { createLeaseNotice, updateLeaseNotice, updateLease, updateUnit, loadAllDataFromDatabase, invalidateDatabaseCache } from "@/lib/dataService";
import { formatUnitDisplay, getLeaseDisplayCode, calculateTenantDelay, parsePaymentDateToTimestamp, formatFCFA, isUUID } from "@/lib/utils";
import { getStoredCompanyInfo } from "@/lib/companyInfo";
import { generateTerminationQrDataUrl } from "@/lib/qrCodeGenerator";

interface WorkDeductionItem {
  id: string;
  label: string;
  amount: number;
}

const PRESET_WORK_CATEGORIES = [
  "Peinture / Remise en état des murs",
  "Plomberie / Sanitaire",
  "Électricité / Prises & Interrupteurs",
  "Serrurerie / Portes & Fenêtres",
  "Nettoyage complet du logement",
  "Factures eau / électricité impayées",
];

const DEDUCTIONS_STORAGE_KEY = "gestimmo_resiliation_deductions";

function readSavedDeductionsMap(): Record<string, { total: number; items: WorkDeductionItem[]; notes?: string; updatedAt?: string }> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(DEDUCTIONS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveDeductionForKey(
  keys: string[],
  entry: { total: number; items: WorkDeductionItem[]; notes?: string }
): void {
  if (typeof window === "undefined") return;
  try {
    const map = readSavedDeductionsMap();
    const record = { ...entry, updatedAt: new Date().toISOString() };
    keys.filter(Boolean).forEach((k) => {
      map[k] = record;
    });
    localStorage.setItem(DEDUCTIONS_STORAGE_KEY, JSON.stringify(map));
  } catch {}
}

const defaultPreavisList = [
  { 
    id: "PRV-1005", 
    leaseId: "L-101", 
    tenant: "Cora Richards", 
    unit: "A-101", 
    property: "Résidence Les Flamboyants", 
    requestDate: "09 oct. 2026", 
    exitDate: "09 janvier 2027", 
    durationMonths: 3, 
    initiatedBy: "LOCATAIRE", 
    reason: "affectation", 
    deposit: 300000, 
    deductions: 0, 
    status: "EN PRÉAVIS",
    notes: "Notification transmise le 09 oct. 2026. Libération des lieux fixée au 09 janvier 2027. Motif : affectation"
  },
  { 
    id: "PRV-1001", 
    leaseId: "BX-007", 
    tenant: "Koffi Mensah", 
    unit: "C-201", 
    property: "Complexe Riviera", 
    requestDate: "01 Sept 2026", 
    exitDate: "30 Nov 2026", 
    durationMonths: 3, 
    initiatedBy: "LOCATAIRE", 
    reason: "Déménagement professionnel", 
    deposit: 900000, 
    deductions: 0, 
    status: "EN PRÉAVIS",
    notes: "État des lieux de sortie prévu fin novembre"
  },
  { 
    id: "PRV-1002", 
    leaseId: "BX-002", 
    tenant: "Lucie Kassi", 
    unit: "V-002", 
    property: "Villa Palmeraie", 
    requestDate: "15 Sept 2026", 
    exitDate: "31 Oct 2026", 
    durationMonths: 2, 
    initiatedBy: "AGENCE", 
    reason: "Rénovation majeure du bien", 
    deposit: 1600000, 
    deductions: 150000, 
    status: "EN PRÉAVIS",
    notes: "Retenue estimée pour remise en peinture"
  },
  { 
    id: "PRV-1000", 
    leaseId: "BX-000", 
    tenant: "Marc Antoine", 
    unit: "A-101", 
    property: "Résidence Les Flamboyants", 
    requestDate: "15 Avril 2026", 
    exitDate: "30 Juin 2026", 
    durationMonths: 2, 
    initiatedBy: "LOCATAIRE", 
    reason: "Achat immobilier", 
    deposit: 330000, 
    deductions: 50000, 
    status: "RÉSILIÉ",
    notes: "Clôturé avec remise des clés et solde de tout compte"
  },
];

function ResiliationsPageInner() {
  const { can } = usePermissions();
  const searchParams = useSearchParams();

  const [preavisList, setPreavisList] = useState<any[]>([]);
  const [leases, setLeases] = useState<any[]>([]);
  const [logements, setLogements] = useState<any[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("Tous statuts");

  // Modal Saisie Préavis
  const [isPreavisModalOpen, setIsPreavisModalOpen] = useState(false);
  const [selectedLeaseId, setSelectedLeaseId] = useState("");
  const [notificationDate, setNotificationDate] = useState(new Date().toISOString().slice(0, 10));
  const [durationMonths, setDurationMonths] = useState(3);
  const [initiatedBy, setInitiatedBy] = useState<"LOCATAIRE" | "AGENCE">("LOCATAIRE");
  const [reason, setReason] = useState("Déménagement personnel");
  const [customExitDate, setCustomExitDate] = useState("");
  const [estimatedDeductions, setEstimatedDeductions] = useState("0");
  const [preavisNotes, setPreavisNotes] = useState("");

  // Modal Clôture & Solde de Tout Compte
  const [isFinalizeModalOpen, setIsFinalizeModalOpen] = useState(false);
  const [selectedPreavis, setSelectedPreavis] = useState<any>(null);
  const [finalDeductions, setFinalDeductions] = useState("0");
  const [finalExitDate, setFinalExitDate] = useState("");
  const [finalNotes, setFinalNotes] = useState("");

  // Modal Gestion des Retenues & Frais de remise en état (Travaux)
  const [isDeductionsModalOpen, setIsDeductionsModalOpen] = useState(false);
  const [deductionTarget, setDeductionTarget] = useState<any>(null);
  const [deductionItems, setDeductionItems] = useState<WorkDeductionItem[]>([]);
  const [deductionNotes, setDeductionNotes] = useState("");
  const [isSavingDeductions, setIsSavingDeductions] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  useEffect(() => {
    const formatDateFr = (raw?: string | null): string => {
      if (!raw || raw === "-") return "-";
      const str = String(raw).trim();
      if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
        const d = new Date(`${str.slice(0, 10)}T12:00:00`);
        if (!isNaN(d.getTime())) {
          return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });
        }
      }
      return str;
    };

    const normalizeNoticeStatus = (raw?: string | null): "EN PRÉAVIS" | "RÉSILIÉ" => {
      const s = String(raw || "").trim().toUpperCase();
      if (s === "EN PRÉAVIS" || s === "EN_PRÉAVIS" || s === "EN PREAVIS") return "EN PRÉAVIS";
      return "RÉSILIÉ";
    };

    const initData = async () => {
      const dbState = await loadAllDataFromDatabase();

      const allBaux: any[] =
        dbState?.leases && dbState.leases.length > 0
          ? dbState.leases
          : (() => {
              try {
                const raw = localStorage.getItem("gestimmo_baux");
                return raw ? JSON.parse(raw) : [];
              } catch {
                return [];
              }
            })();

      const allUnits: any[] =
        dbState?.units && dbState.units.length > 0
          ? dbState.units
          : (() => {
              try {
                const raw = localStorage.getItem("gestimmo_logements");
                return raw ? JSON.parse(raw) : [];
              } catch {
                return [];
              }
            })();

      const allTenants: any[] =
        dbState?.tenants && dbState.tenants.length > 0
          ? dbState.tenants
          : (() => {
              try {
                const raw = localStorage.getItem("gestimmo_locataires");
                return raw ? JSON.parse(raw) : [];
              } catch {
                return [];
              }
            })();

      const allPayments: any[] =
        dbState?.payments && dbState.payments.length > 0
          ? dbState.payments
          : (() => {
              try {
                const raw = localStorage.getItem("gestimmo_paiements");
                return raw ? JSON.parse(raw) : [];
              } catch {
                return [];
              }
            })();

      setLeases(allBaux);
      setLogements(allUnits);

      const resolveTenantPhone = (tenantId?: string | null, tenantName?: string | null, savedPhone?: string | null): string => {
        if (savedPhone && savedPhone.trim() && savedPhone !== "Non renseigné") return savedPhone.trim();
        const normN = String(tenantName || "").trim().toLowerCase();
        const foundT = allTenants.find(
          (t: any) =>
            (tenantId && t.id && String(t.id) === String(tenantId)) ||
            (normN && String(t.name || t.full_name || "").trim().toLowerCase() === normN)
        );
        return foundT?.phone ? String(foundT.phone).trim() : "";
      };

      const computeLeaseCautionDeposit = (leaseObj: any): number => {
        if (!leaseObj) return 0;
        const monthly = (Number(leaseObj.rent) || 0) + (Number(leaseObj.charges) || 0);
        const cautionM = Number(leaseObj.cautionMonths || leaseObj.caution_months || 0);
        if (cautionM > 0 && monthly > 0) return cautionM * monthly;
        if (Number(leaseObj.deposit) > 0) return Number(leaseObj.deposit);
        return monthly > 0 ? monthly * 2 : 0;
      };

      const computeTenantUnpaid = (leaseObj: any, tenantId?: string | null, tenantName?: string | null, exitDateRaw?: string | null): { unpaidAmount: number; unpaidMonths: number } => {
        if (!leaseObj) return { unpaidAmount: 0, unpaidMonths: 0 };
        const normN = String(tenantName || leaseObj.tenant || "").trim().toLowerCase();
        const tidLower = String(tenantId || leaseObj.tenantId || "").trim().toLowerCase();
        const tenantPayments = allPayments.filter((p: any) => {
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
          if (ts) refDate = new Date(ts);
          else {
            const d = new Date(exitDateRaw);
            if (!isNaN(d.getTime())) refDate = d;
          }
        }
        const delay = calculateTenantDelay(
          { id: tenantId || leaseObj.tenantId, name: tenantName || leaseObj.tenant },
          { ...leaseObj, status: "ACTIF" },
          tenantPayments,
          refDate
        );
        return { unpaidAmount: delay.unpaidAmount || 0, unpaidMonths: delay.unpaidMonths || 0 };
      };

      const consolidatedMap = new Map<string, any>();

      // 1. Notices enregistrées dans Supabase (lease_notices)
      const remoteNotices: any[] = Array.isArray(dbState?.leaseNotices) ? dbState.leaseNotices : [];
      remoteNotices.forEach((n: any) => {
        const linkedLease = allBaux.find(
          (b: any) => (n.leaseId && b.id === n.leaseId) || (n.tenantId && b.tenantId === n.tenantId && n.unitId && b.unitId === n.unitId)
        );
        const key = n.leaseId ? `lease-${n.leaseId}` : `notice-${n.id}`;
        const status = normalizeNoticeStatus(n.status);
        const deposit = computeLeaseCautionDeposit(linkedLease) || Number(n.depositRefunded || 0);
        const deductions = Number(n.repairsDeducted || 0);
        const unpaid = computeTenantUnpaid(linkedLease, n.tenantId, n.tenant, n.effectiveExitDate);
        consolidatedMap.set(key, {
          id: n.id,
          leaseId: n.leaseId || linkedLease?.id || "",
          leaseCode: linkedLease ? getLeaseDisplayCode(linkedLease) : n.leaseId ? getLeaseDisplayCode(n.leaseId) : n.id,
          tenantId: n.tenantId || linkedLease?.tenantId || "",
          tenant: n.tenant && n.tenant !== "Inconnu" ? n.tenant : (linkedLease?.tenant || "Locataire"),
          phone: resolveTenantPhone(n.tenantId || linkedLease?.tenantId, n.tenant || linkedLease?.tenant),
          unit: n.unit && n.unit !== "Inconnu" ? n.unit : (linkedLease?.unit || "-"),
          unitId: n.unitId || linkedLease?.unitId || "",
          property: n.property && n.property !== "Inconnu" ? n.property : (linkedLease?.property || "-"),
          requestDate: formatDateFr(n.notificationDate || linkedLease?.terminatedAt || linkedLease?.end),
          exitDate: formatDateFr(n.effectiveExitDate || linkedLease?.terminatedAt || linkedLease?.end),
          durationMonths: Number(n.noticeMonths || 0),
          initiatedBy: n.initiative || "LOCATAIRE",
          reason: n.reason || (status === "RÉSILIÉ" ? "Déménagement / Résiliation du bail" : "Préavis de départ"),
          deposit,
          deductions,
          unpaidAmount: unpaid.unpaidAmount,
          unpaidMonths: unpaid.unpaidMonths,
          status,
          notes: n.reason || "Dossier enregistré dans Supabase",
        });
      });

      // 2. Historique des déménagements locaux (gestimmo_unit_occupancy_history)
      try {
        const rawOcc = localStorage.getItem("gestimmo_unit_occupancy_history");
        const occArr: any[] = rawOcc ? JSON.parse(rawOcc) : [];
        if (Array.isArray(occArr)) {
          occArr.forEach((h: any) => {
            const linkedLease = allBaux.find((b: any) => h.leaseId && b.id === h.leaseId);
            const key = h.leaseId ? `lease-${h.leaseId}` : `occ-${h.id}`;
            const existing = consolidatedMap.get(key);
            const unpaid =
              typeof h.unpaidAmount === "number"
                ? { unpaidAmount: h.unpaidAmount, unpaidMonths: Number(h.unpaidMonths || 0) }
                : computeTenantUnpaid(linkedLease, h.tenantId, h.tenant, h.exitDateIso || h.exitDate);
            if (!existing) {
              consolidatedMap.set(key, {
                id: h.id || `RES-${Date.now()}`,
                leaseId: h.leaseId || "",
                leaseCode: linkedLease ? getLeaseDisplayCode(linkedLease) : h.leaseId ? getLeaseDisplayCode(h.leaseId) : h.id,
                tenantId: h.tenantId || linkedLease?.tenantId || "",
                tenant: h.tenant || linkedLease?.tenant || "Locataire",
                phone: resolveTenantPhone(h.tenantId || linkedLease?.tenantId, h.tenant || linkedLease?.tenant, h.tenantPhone),
                unit: h.unitLabel || linkedLease?.unit || "-",
                unitId: h.unitId || linkedLease?.unitId || "",
                property: h.property || linkedLease?.property || "-",
                requestDate: formatDateFr(h.exitDate || h.exitDateIso),
                exitDate: formatDateFr(h.exitDate || h.exitDateIso),
                durationMonths: 0,
                initiatedBy: "LOCATAIRE",
                reason: "Déménagement du locataire",
                deposit: computeLeaseCautionDeposit(linkedLease),
                deductions: 0,
                unpaidAmount: unpaid.unpaidAmount,
                unpaidMonths: unpaid.unpaidMonths,
                status: "RÉSILIÉ",
                notes: h.note || "Déménagement effectué et logement libéré",
              });
            } else {
              consolidatedMap.set(key, {
                ...existing,
                phone: existing.phone || resolveTenantPhone(h.tenantId, h.tenant, h.tenantPhone),
                unpaidAmount: existing.unpaidAmount || unpaid.unpaidAmount,
                unpaidMonths: existing.unpaidMonths || unpaid.unpaidMonths,
                notes: h.note || existing.notes,
              });
            }
          });
        }
      } catch {}

      // 3. Préavis stockés localement (gestimmo_preavis) — hors anciennes lignes de démo orphelines
      const LEGACY_DEMO_IDS = new Set(["PRV-1005", "PRV-1001", "PRV-1002", "PRV-1000"]);
      try {
        const storedPreavis = localStorage.getItem("gestimmo_preavis");
        const localPreavis: any[] = storedPreavis ? JSON.parse(storedPreavis) : [];
        if (Array.isArray(localPreavis)) {
          localPreavis.forEach((p: any) => {
            if (!p || LEGACY_DEMO_IDS.has(String(p.id))) return;
            const key = p.leaseId ? `lease-${p.leaseId}` : `local-${p.id}`;
            if (!consolidatedMap.has(key)) {
              const linkedLease = allBaux.find((b: any) => p.leaseId && b.id === p.leaseId);
              const status = normalizeNoticeStatus(p.status);
              const unpaid = computeTenantUnpaid(linkedLease, p.tenantId || linkedLease?.tenantId, p.tenant, p.effectiveExitDate || p.exitDate);
              consolidatedMap.set(key, {
                ...p,
                leaseCode: linkedLease ? getLeaseDisplayCode(linkedLease) : p.leaseId ? getLeaseDisplayCode(p.leaseId) : p.id,
                tenantId: p.tenantId || linkedLease?.tenantId || "",
                phone: resolveTenantPhone(p.tenantId || linkedLease?.tenantId, p.tenant, p.phone),
                deposit: Number(p.deposit || 0) || computeLeaseCautionDeposit(linkedLease),
                deductions: Number(p.deductions || 0),
                unpaidAmount: typeof p.unpaidAmount === "number" ? p.unpaidAmount : unpaid.unpaidAmount,
                unpaidMonths: typeof p.unpaidMonths === "number" ? p.unpaidMonths : unpaid.unpaidMonths,
                status,
              });
            }
          });
        }
      } catch {}

      // 4. TOUS les baux RÉSILIÉS ou EN PRÉAVIS dans la base (garantit que toute résiliation apparaît ici !)
      allBaux.forEach((b: any) => {
        if (!b) return;
        const stUpper = String(b.status || "").trim().toUpperCase();
        const isTerminated = stUpper === "RÉSILIÉ" || stUpper === "RESILIE";
        const isInNotice = stUpper === "EN PRÉAVIS" || stUpper === "EN_PRÉAVIS" || stUpper === "EN PREAVIS";
        if (!isTerminated && !isInNotice) return;

        const key = `lease-${b.id}`;
        if (consolidatedMap.has(key)) return;

        const exitRaw = b.terminatedAt || b.preavisExitDate || b.end || b.endDate || "-";
        const unpaid = computeTenantUnpaid(b, b.tenantId, b.tenant, b.endDate || b.terminatedAt || b.end);

        consolidatedMap.set(key, {
          id: `RES-${String(b.id).slice(0, 6).toUpperCase()}`,
          leaseId: b.id,
          leaseCode: getLeaseDisplayCode(b),
          tenantId: b.tenantId || "",
          tenant: b.tenant || "Locataire",
          phone: resolveTenantPhone(b.tenantId, b.tenant),
          unit: b.unit || "-",
          unitId: b.unitId || "",
          property: b.property || "-",
          requestDate: formatDateFr(b.terminatedAt || b.end || b.start),
          exitDate: formatDateFr(exitRaw),
          durationMonths: 0,
          initiatedBy: "LOCATAIRE",
          reason: b.moveOutReason || (isTerminated ? "Résiliation du contrat de bail" : "Préavis de départ en cours"),
          deposit: computeLeaseCautionDeposit(b),
          deductions: 0,
          unpaidAmount: unpaid.unpaidAmount,
          unpaidMonths: unpaid.unpaidMonths,
          status: isInNotice ? "EN PRÉAVIS" : "RÉSILIÉ",
          notes: b.moveOutReason
            ? `${b.moveOutReason}${b.start ? ` (Bail débuté le ${b.start})` : ""}`
            : `Contrat ${getLeaseDisplayCode(b)} résilié${b.start ? ` (entré le ${b.start})` : ""}`,
        });
      });

      const savedDeductionsMap = readSavedDeductionsMap();
      const mergedList = Array.from(consolidatedMap.values()).map((item: any) => {
        const savedDed =
          (item.leaseId && savedDeductionsMap[`lease-${item.leaseId}`]) ||
          savedDeductionsMap[item.id] ||
          null;
        if (savedDed) {
          return {
            ...item,
            deductions: Number(savedDed.total || 0),
            deductionItems: Array.isArray(savedDed.items) ? savedDed.items : [],
            notes: savedDed.notes !== undefined && savedDed.notes !== "" ? savedDed.notes : item.notes,
          };
        }
        return item;
      });
      setPreavisList(mergedList);
    };

    initData();

    const handleRefresh = () => {
      initData();
    };
    window.addEventListener("storage", handleRefresh);
    window.addEventListener("gestimmo_baux_updated", handleRefresh);
    window.addEventListener("gestimmo_preavis_updated", handleRefresh);

    return () => {
      window.removeEventListener("storage", handleRefresh);
      window.removeEventListener("gestimmo_baux_updated", handleRefresh);
      window.removeEventListener("gestimmo_preavis_updated", handleRefresh);
    };
  }, []);

  // Listen to URL status filter (preavis, etc.)
  useEffect(() => {
    const rawStatus = searchParams.get("status") || searchParams.get("statut");
    if (rawStatus) {
      const lower = rawStatus.toLowerCase().trim();
      if (lower.includes("preavis") || lower.includes("préavis") || lower.includes("actif")) {
        setStatusFilter("En préavis");
      } else if (lower.includes("termin") || lower.includes("clotur") || lower.includes("resili")) {
        setStatusFilter("Terminé");
      }
    }
  }, [searchParams]);

  const savePreavisList = (newList: any[]) => {
    setPreavisList(newList);
    localStorage.setItem("gestimmo_preavis", JSON.stringify(newList));
  };

  // Auto calculate exit date based on notification date + duration in months
  const calculateExitDate = (notifDateStr: string, months: number) => {
    if (!notifDateStr) return "";
    const dt = new Date(notifDateStr);
    dt.setMonth(dt.getMonth() + months);
    return dt.toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" });
  };

  // Open modal to declare notice
  const handleOpenNewPreavisModal = () => {
    setSelectedLeaseId("");
    setNotificationDate(new Date().toISOString().slice(0, 10));
    setDurationMonths(3);
    setInitiatedBy("LOCATAIRE");
    setReason("Déménagement personnel");
    setCustomExitDate("");
    setEstimatedDeductions("0");
    setPreavisNotes("");
    setIsPreavisModalOpen(true);
  };

  // Save new notice of departure (Préavis)
  const handleCreatePreavis = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLeaseId) {
      alert("Veuillez sélectionner un bail / locataire en cours.");
      return;
    }

    const targetLease = leases.find((l: any) => l.id === selectedLeaseId) || {
      id: selectedLeaseId,
      tenant: "Locataire",
      unit: "Unité",
      property: "Bien",
      rent: 150000
    };

    const calculatedExit = customExitDate 
      ? new Date(customExitDate).toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" })
      : calculateExitDate(notificationDate, durationMonths);

    const notifFormatted = new Date(notificationDate).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });

    const depositAmount = Number(targetLease.deposit || targetLease.rent * 2) || (targetLease.rent ? targetLease.rent * 2 : 300000);

    const newPreavisItem = {
      id: `PRV-${Math.floor(1000 + Math.random() * 9000)}`,
      leaseId: targetLease.id,
      tenant: targetLease.tenant,
      unit: targetLease.unit,
      property: targetLease.property || "Bien Immobilier",
      requestDate: notifFormatted,
      exitDate: calculatedExit,
      durationMonths,
      initiatedBy,
      reason,
      deposit: depositAmount,
      deductions: Number(estimatedDeductions) || 0,
      status: "EN PRÉAVIS",
      notes: preavisNotes || "Préavis de départ en cours de traitement"
    };

    const updatedPreavisList = [newPreavisItem, ...preavisList];
    savePreavisList(updatedPreavisList);

    // Update lease status in gestimmo_baux to "EN PRÉAVIS"
    const storedBaux = localStorage.getItem("gestimmo_baux");
    if (storedBaux) {
      try {
        let bauxArr: any[] = JSON.parse(storedBaux);
        bauxArr = bauxArr.map((b: any) => {
          if (b.id === targetLease.id || b.unit === targetLease.unit) {
            return { ...b, status: "EN PRÉAVIS", preavisExitDate: calculatedExit };
          }
          return b;
        });
        localStorage.setItem("gestimmo_baux", JSON.stringify(bauxArr));
        setLeases(bauxArr);
      } catch (e) {}
    }

    // Update logement status in gestimmo_logements to "EN PRÉAVIS"
    const storedLogements = localStorage.getItem("gestimmo_logements");
    if (storedLogements) {
      try {
        let logArr: any[] = JSON.parse(storedLogements);
        logArr = logArr.map((l: any) => {
          if (l.id === targetLease.unit) {
            return { ...l, status: "EN PRÉAVIS", preavisExitDate: calculatedExit };
          }
          return l;
        });
        localStorage.setItem("gestimmo_logements", JSON.stringify(logArr));
        setLogements(logArr);
      } catch (e) {}
    }

    // Persist to Supabase DB
    createLeaseNotice({
      lease_id: targetLease.id && !targetLease.id.startsWith("BX-") && !targetLease.id.startsWith("L-") ? targetLease.id : null,
      tenant_id: targetLease.tenantId || null,
      unit_id: targetLease.unitId || null,
      notification_date: notificationDate || new Date().toISOString().split("T")[0],
      effective_exit_date: customExitDate || notificationDate || new Date().toISOString().split("T")[0],
      notice_months: durationMonths,
      initiative: initiatedBy,
      reason: reason || null,
      repairs_deducted: Number(estimatedDeductions) || 0,
      status: "EN PRÉAVIS",
    }).catch(console.error);

    if (targetLease.id && !targetLease.id.startsWith("BX-") && !targetLease.id.startsWith("L-")) {
      updateLease(targetLease.id, { status: "EN PRÉAVIS" }).catch(console.error);
    }
    if (targetLease.unitId) {
      updateUnit(targetLease.unitId, { status: "EN PRÉAVIS" }).catch(console.error);
    }

    setIsPreavisModalOpen(false);
    alert(`Le préavis de départ pour ${targetLease.tenant} (Appartement ${targetLease.unit}) a été enregistré avec succès ! Date de sortie prévue : ${calculatedExit}.`);
  };

  // Open modal to finalize lease departure & settlement
  const handleOpenFinalizeModal = (prv: any) => {
    setSelectedPreavis(prv);
    setFinalDeductions(String(prv.deductions || 0));
    setFinalExitDate(new Date().toISOString().slice(0, 10));
    setFinalNotes(prv.notes || "Remise des clés effectuée. État des lieux vérifié.");
    setIsFinalizeModalOpen(true);
  };

  // Confirm finalization (Clôture & Résiliation effective)
  const handleConfirmFinalize = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPreavis) return;

    const notifFormatted = new Date(finalExitDate).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });

    // Update preavis status to RÉSILIÉ
    const updatedPreavisList = preavisList.map((item: any) => {
      if (item.id === selectedPreavis.id) {
        return {
          ...item,
          status: "RÉSILIÉ",
          deductions: Number(finalDeductions) || 0,
          effectiveExitDate: notifFormatted,
          notes: finalNotes
        };
      }
      return item;
    });

    savePreavisList(updatedPreavisList);

    // Update lease status to RÉSILIÉ
    const storedBaux = localStorage.getItem("gestimmo_baux");
    if (storedBaux) {
      try {
        let bauxArr: any[] = JSON.parse(storedBaux);
        bauxArr = bauxArr.map((b: any) => {
          if (b.id === selectedPreavis.leaseId || b.unit === selectedPreavis.unit) {
            return { ...b, status: "RÉSILIÉ", endDate: notifFormatted };
          }
          return b;
        });
        localStorage.setItem("gestimmo_baux", JSON.stringify(bauxArr));
        setLeases(bauxArr);
      } catch (e) {}
    }

    // Update logement status to VACANT
    const storedLogements = localStorage.getItem("gestimmo_logements");
    if (storedLogements) {
      try {
        let logArr: any[] = JSON.parse(storedLogements);
        logArr = logArr.map((l: any) => {
          if (l.id === selectedPreavis.unit) {
            return { ...l, status: "VACANT", tenant: "-" };
          }
          return l;
        });
        localStorage.setItem("gestimmo_logements", JSON.stringify(logArr));
        setLogements(logArr);
      } catch (e) {}
    }

    // Persist finalized notice to Supabase DB
    if (selectedPreavis.id && !selectedPreavis.id.startsWith("PRV-")) {
      updateLeaseNotice(selectedPreavis.id, {
        status: "RÉSILIÉ",
        repairs_deducted: Number(finalDeductions) || 0,
        effective_exit_date: finalExitDate || new Date().toISOString().split("T")[0]
      }).catch(console.error);
    }
    if (selectedPreavis.leaseId && !selectedPreavis.leaseId.startsWith("BX-") && !selectedPreavis.leaseId.startsWith("L-")) {
      updateLease(selectedPreavis.leaseId, {
        status: "RÉSILIÉ",
        end_date: finalExitDate || new Date().toISOString().split("T")[0]
      }).catch(console.error);
    }
    if (selectedPreavis.unitId) {
      updateUnit(selectedPreavis.unitId, { status: "VACANT" }).catch(console.error);
    }

    setIsFinalizeModalOpen(false);
    alert(`Le bail de ${selectedPreavis.tenant} (Logement ${selectedPreavis.unit}) a été résilié et clôturé. Le logement est désormais répertorié VACANT.`);
  };

  // Print settlement document (Solde de Tout Compte)
  // Ouvrir la modale de gestion détaillée des retenues / travaux
  const handleOpenDeductionsModal = (term: any) => {
    setDeductionTarget(term);
    if (Array.isArray(term.deductionItems) && term.deductionItems.length > 0) {
      setDeductionItems(
        term.deductionItems.map((it: any) => ({
          id: it.id || `W-${Date.now()}-${Math.random()}`,
          label: String(it.label || ""),
          amount: Number(it.amount || 0),
        }))
      );
    } else if (Number(term.deductions || 0) > 0) {
      setDeductionItems([
        {
          id: `W-${Date.now()}`,
          label: "Frais de remise en état / travaux",
          amount: Number(term.deductions || 0),
        },
      ]);
    } else {
      setDeductionItems([
        {
          id: `W-${Date.now()}`,
          label: "Peinture / Remise en état des murs",
          amount: 0,
        },
      ]);
    }
    setDeductionNotes(term.notes || "");
    setIsDeductionsModalOpen(true);
  };

  const handleAddWorkItem = (presetLabel = "") => {
    setDeductionItems((prev) => [
      ...prev,
      {
        id: `W-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        label: presetLabel,
        amount: 0,
      },
    ]);
  };

  const handleUpdateWorkItem = (id: string, field: "label" | "amount", value: string) => {
    setDeductionItems((prev) =>
      prev.map((it) =>
        it.id === id
          ? {
              ...it,
              [field]: field === "amount" ? Math.max(0, Number(value.replace(/\D/g, "")) || 0) : value,
            }
          : it
      )
    );
  };

  const handleRemoveWorkItem = (id: string) => {
    setDeductionItems((prev) => prev.filter((it) => it.id !== id));
  };

  const handleSaveDeductions = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deductionTarget || isSavingDeductions) return;
    setIsSavingDeductions(true);

    try {
      const cleanedItems = deductionItems
        .map((it) => ({
          id: it.id,
          label: it.label.trim() || "Travaux / Remise en état",
          amount: Math.max(0, Number(it.amount) || 0),
        }))
        .filter((it) => it.amount > 0);

      const totalWorks = cleanedItems.reduce((sum, it) => sum + it.amount, 0);
      const depositVal = Number(deductionTarget.deposit || 0);
      const unpaidVal = Number(deductionTarget.unpaidAmount || 0);
      const netRefundVal = Math.max(0, depositVal - totalWorks - unpaidVal);

      const summaryNote =
        deductionNotes.trim() ||
        (cleanedItems.length > 0
          ? `Travaux retenus : ${cleanedItems.map((i) => `${i.label} (${formatFCFA(i.amount)})`).join(", ")}`
          : deductionTarget.notes || "Aucune retenue pour travaux");

      saveDeductionForKey(
        [deductionTarget.leaseId ? `lease-${deductionTarget.leaseId}` : "", deductionTarget.id],
        { total: totalWorks, items: cleanedItems, notes: summaryNote }
      );

      const updatedList = preavisList.map((item: any) => {
        const isSame =
          item.id === deductionTarget.id ||
          (deductionTarget.leaseId && item.leaseId === deductionTarget.leaseId);
        if (isSame) {
          return {
            ...item,
            deductions: totalWorks,
            deductionItems: cleanedItems,
            notes: summaryNote,
          };
        }
        return item;
      });
      savePreavisList(updatedList);

      try {
        if (isUUID(deductionTarget.id)) {
          await updateLeaseNotice(deductionTarget.id, {
            repairs_deducted: totalWorks,
            deposit_refunded: netRefundVal,
            reason: deductionTarget.reason || summaryNote,
          });
        } else if (isUUID(deductionTarget.leaseId)) {
          const todayIso = new Date().toISOString().slice(0, 10);
          await createLeaseNotice({
            lease_id: deductionTarget.leaseId,
            tenant_id: isUUID(deductionTarget.tenantId) ? deductionTarget.tenantId : null,
            unit_id: isUUID(deductionTarget.unitId) ? deductionTarget.unitId : null,
            initiative: deductionTarget.initiatedBy === "AGENCE" ? "AGENCE" : "LOCATAIRE",
            notification_date: todayIso,
            effective_exit_date: todayIso,
            notice_months: Number(deductionTarget.durationMonths || 0),
            reason: deductionTarget.reason || summaryNote,
            status: deductionTarget.status === "EN PRÉAVIS" ? "EN_PRÉAVIS" : "CLÔTURÉ",
            repairs_deducted: totalWorks,
            deposit_refunded: netRefundVal,
          });
        }
        invalidateDatabaseCache();
      } catch (err) {
        console.warn("Supabase save deductions warning:", err);
      }

      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("gestimmo_preavis_updated"));
      }

      setIsDeductionsModalOpen(false);
      showToast(
        totalWorks > 0
          ? `Retenues enregistrées (${formatFCFA(totalWorks)}) pour ${deductionTarget.tenant}.`
          : `Aucune retenue travaux enregistrée pour ${deductionTarget.tenant}.`
      );
    } finally {
      setIsSavingDeductions(false);
    }
  };

  const handlePrintSettlement = (item: any) => {
    const company = getStoredCompanyInfo();
    const depositVal = Number(item.deposit || 0);
    const worksVal = Number(item.deductions || 0);
    const unpaidVal = Number(item.unpaidAmount || 0);
    const rawBalance = depositVal - worksVal - unpaidVal;
    const isOwedByTenant = rawBalance < 0;
    const netAmountAbs = Math.abs(rawBalance);

    const qrDataUrl = generateTerminationQrDataUrl({
      reference: item.leaseCode || item.id,
      agencyName: company.name || "GESTIMMO",
      tenantName: item.tenant || "Locataire",
      tenantPhone: item.phone || "",
      unitDisplay: formatUnitDisplay(item.unit),
      propertyName: item.property || "",
      notificationDate: item.requestDate || "",
      exitDate: item.exitDate || "",
      status: item.status || "RÉSILIÉ",
      depositAmount: depositVal,
      worksDeductions: worksVal,
      unpaidAmount: unpaidVal,
      netBalance: rawBalance,
      reason: item.reason || "",
    });

    const workItemsHtml =
      Array.isArray(item.deductionItems) && item.deductionItems.length > 0
        ? item.deductionItems
            .map(
              (w: WorkDeductionItem) => `
                <tr class="border-b">
                  <td class="p-3 pl-6 text-red-700">• Travaux / Remise en état : ${w.label}</td>
                  <td class="p-3 text-right font-semibold text-red-600">-${formatFCFA(w.amount)}</td>
                </tr>`
            )
            .join("")
        : `<tr class="border-b">
            <td class="p-3 text-red-700">Retenues estimées / Frais de remise en état (travaux)</td>
            <td class="p-3 text-right font-semibold text-red-600">-${formatFCFA(worksVal)}</td>
          </tr>`;

    const unpaidRowHtml =
      unpaidVal > 0
        ? `<tr class="border-b bg-red-50/40">
            <td class="p-3 text-red-800 font-medium">Loyers impayés restant dus (${item.unpaidMonths || 1} mois)</td>
            <td class="p-3 text-right font-bold text-red-700">-${formatFCFA(unpaidVal)}</td>
          </tr>`
        : "";

    const printWindow = window.open("", "", "height=900,width=1100");
    if (printWindow) {
      printWindow.document.write(`
        <!DOCTYPE html>
        <html>
          <head>
            <title>Solde de Tout Compte - ${item.tenant}</title>
            <script src="https://cdn.tailwindcss.com"></script>
            <style>
              @media print {
                body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                @page { margin: 1.5cm; }
              }
            </style>
          </head>
          <body class="p-8 bg-white font-sans text-gray-900 max-w-4xl mx-auto">
            <div class="border-b-2 border-primary pb-4 mb-6 flex justify-between items-end">
              <div>
                <h1 class="text-2xl font-bold text-gray-900">${company.name || "GESTIMMO"}</h1>
                <p class="text-xs text-gray-600 mt-0.5">${[company.phone, company.email].filter(Boolean).join(" • ")}</p>
                <p class="text-xs text-gray-500 mt-1">Attestation de Décompte de Fin de Bail & Solde de Tout Compte</p>
              </div>
              <div class="text-right text-xs text-gray-500">
                <p>Édité le ${new Date().toLocaleDateString('fr-FR')}</p>
                <p class="font-bold text-gray-700 mt-0.5">Réf : ${item.leaseCode || item.id}</p>
              </div>
            </div>

            <div class="bg-gray-50 p-4 rounded-xl border border-gray-200 mb-6 grid grid-cols-2 gap-4 text-xs">
              <div>
                <p class="text-gray-500">Locataire sortant :</p>
                <p class="text-sm font-bold text-gray-900">${item.tenant}</p>
                ${item.phone ? `<p class="text-gray-600 mt-0.5">Tél : ${item.phone}</p>` : ""}
                <p class="text-gray-600 mt-1">Logement : <strong>${formatUnitDisplay(item.unit)}</strong> (${item.property})</p>
              </div>
              <div class="text-right">
                <p class="text-gray-500">Dates du dossier :</p>
                <p class="text-xs font-semibold text-gray-900">Notification : ${item.requestDate}</p>
                <p class="text-xs font-bold text-primary">Date d'effet / Sortie : ${item.exitDate}</p>
                <p class="text-[11px] text-gray-500 mt-0.5">Initiative : ${item.initiatedBy === 'LOCATAIRE' ? 'Du Locataire' : 'De l\'Agence'}</p>
              </div>
            </div>

            <h3 class="text-sm font-bold text-gray-900 mb-3 uppercase tracking-wide">Décompte Financier de la Caution</h3>
            <table class="w-full text-left text-xs border-collapse border border-gray-300 mb-6">
              <thead>
                <tr class="bg-gray-100 text-gray-800">
                  <th class="p-3 font-bold border-b">Libellé</th>
                  <th class="p-3 font-bold border-b text-right">Montant (FCFA)</th>
                </tr>
              </thead>
              <tbody>
                <tr class="border-b">
                  <td class="p-3 text-gray-800">Dépôt de garantie / Caution initiale versée</td>
                  <td class="p-3 text-right font-semibold text-gray-900">${formatFCFA(depositVal)}</td>
                </tr>
                ${workItemsHtml}
                ${unpaidRowHtml}
              </tbody>
              <tfoot>
                <tr class="${isOwedByTenant ? "bg-red-50 text-red-950" : "bg-emerald-50 text-emerald-950"} font-bold">
                  <td class="p-3 text-base">${isOwedByTenant ? "Reste dû par le locataire à l'agence :" : "Net à restituer au locataire :"}</td>
                  <td class="p-3 text-right text-base ${isOwedByTenant ? "text-red-700" : "text-emerald-700"}">${formatFCFA(netAmountAbs)}</td>
                </tr>
              </tfoot>
            </table>

            <div class="flex items-stretch justify-between gap-4 mb-6">
              <div class="flex-1 border border-gray-200 rounded-xl p-4 text-xs text-gray-600 bg-white">
                <p class="font-bold text-gray-900 mb-1">Motif & Observations :</p>
                <p>${item.reason} - ${item.notes || 'Aucune observation particulière.'}</p>
              </div>
              ${
                qrDataUrl
                  ? `<div class="border border-gray-200 rounded-xl p-3 bg-gray-50 flex flex-col items-center justify-center shrink-0 w-36 text-center">
                      <img src="${qrDataUrl}" alt="QR Code Attestation de Résiliation" style="width: 104px; height: 104px; image-rendering: pixelated;" class="rounded bg-white p-1 border border-gray-200" />
                      <p class="text-[9px] font-bold text-gray-700 mt-1.5 uppercase tracking-wide">Vérification QR</p>
                      <p class="text-[8px] text-gray-500 leading-tight">Scanner pour vérifier l'attestation</p>
                    </div>`
                  : ""
              }
            </div>

            <div class="grid grid-cols-2 gap-8 pt-6 border-t border-gray-200 text-xs">
              <div class="text-center">
                <p class="font-bold text-gray-800 mb-12">Signature du Locataire :</p>
                <p class="text-gray-400 font-serif italic">(Lu et approuvé)</p>
              </div>
              <div class="text-center">
                <p class="font-bold text-gray-800 mb-12">Pour l'Agence ${company.name || "GESTIMMO"} :</p>
                <p class="text-gray-400 font-serif italic">(Cachet et signature)</p>
              </div>
            </div>
          </body>
        </html>
      `);
      printWindow.document.close();
      printWindow.focus();
      setTimeout(() => {
        printWindow.print();
      }, 500);
    }
  };

  if (!can("baux", "view")) {
    return <AccessDeniedCard moduleName="Baux & Résiliations" />;
  }

  // Filter calculations
  const filteredPreavis = preavisList.filter((item: any) => {
    if (statusFilter === "En préavis") return item.status === "EN PRÉAVIS";
    if (statusFilter === "Terminé") return item.status === "RÉSILIÉ" || item.status === "TERMINÉ";
    return true;
  }).filter((item: any) => {
    if (!searchTerm) return true;
    const q = searchTerm.toLowerCase();
    return (
      item.tenant?.toLowerCase().includes(q) ||
      item.unit?.toLowerCase().includes(q) ||
      item.property?.toLowerCase().includes(q) ||
      item.reason?.toLowerCase().includes(q)
    );
  });

  // Active notice count & monthly rent value soon released
  const activeNoticeCount = preavisList.filter(p => p.status === "EN PRÉAVIS").length;
  const terminatedCount = preavisList.filter(p => p.status === "RÉSILIÉ" || p.status === "TERMINÉ").length;
  const totalNetDepositToRefund = preavisList
    .filter(p => p.status === "EN PRÉAVIS")
    .reduce((sum, p) => sum + Math.max(0, Number(p.deposit || 0) - Number(p.deductions || 0)), 0);

  return (
    <div className="space-y-6 pt-12 md:pt-0 pb-12 relative">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 bg-gray-900 text-white px-5 py-3 rounded-xl shadow-2xl flex items-center gap-3 border border-gray-700 animate-in fade-in slide-in-from-bottom-4 duration-200">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          <span className="text-sm font-medium">{toastMessage}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Résiliations & Préavis de Départ</h1>
          <p className="text-sm text-gray-500 mt-1">
            Suivi des congés de bail, baux en préavis, états des lieux de sortie et solde de tout compte.
          </p>
        </div>

        {can("baux", "edit") && (
          <button
            onClick={handleOpenNewPreavisModal}
            className="bg-primary text-white px-4 py-2 rounded-xl text-sm font-medium hover:bg-primary/90 transition-colors shadow-sm flex items-center justify-center gap-2"
          >
            <Plus className="w-4 h-4" /> Saisir un préavis de départ
          </button>
        )}
      </div>

      {/* KPI Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white p-6 rounded-2xl border border-app-border shadow-sm flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold text-amber-600 uppercase tracking-wider">Baux en Préavis Actif</span>
            <p className="text-2xl font-bold text-gray-900 mt-1">{activeNoticeCount}</p>
            <p className="text-xs text-gray-500 mt-0.5">Dossiers de départ en cours</p>
          </div>
          <div className="w-12 h-12 bg-amber-50 rounded-2xl flex items-center justify-center text-amber-600 shrink-0">
            <Clock className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-6 rounded-2xl border border-app-border shadow-sm flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold text-emerald-600 uppercase tracking-wider">Départs Clôturés</span>
            <p className="text-2xl font-bold text-gray-900 mt-1">{terminatedCount}</p>
            <p className="text-xs text-gray-500 mt-0.5">Clés remises & unités libérées</p>
          </div>
          <div className="w-12 h-12 bg-emerald-50 rounded-2xl flex items-center justify-center text-emerald-600 shrink-0">
            <CheckCircle2 className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-6 rounded-2xl border border-app-border shadow-sm flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold text-blue-600 uppercase tracking-wider">Cautions à Restituer</span>
            <p className="text-xl font-bold text-gray-900 mt-1">{formatFCFA(totalNetDepositToRefund)}</p>
            <p className="text-xs text-gray-500 mt-0.5">Net estimé après retenues</p>
          </div>
          <div className="w-12 h-12 bg-blue-50 rounded-2xl flex items-center justify-center text-blue-600 shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* Main Table Container */}
      <div className="bg-white rounded-2xl border border-app-border shadow-sm overflow-hidden flex flex-col">
        {/* Table Filter Header */}
        <div className="p-6 border-b border-app-border">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="relative w-full sm:w-80">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
              <input 
                type="text" 
                placeholder="Rechercher locataire, bien, motif..." 
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9 pr-4 py-2 border border-app-border rounded-xl text-xs text-gray-900 w-full outline-none focus:ring-2 focus:ring-primary/20"
              />
            </div>
            <div className="flex items-center space-x-2">
              <span className="text-xs font-semibold text-gray-600">Statut :</span>
              <select 
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="border border-app-border rounded-xl px-3 py-2 text-xs bg-white font-semibold text-gray-900 outline-none focus:ring-2 focus:ring-primary/20 cursor-pointer"
              >
                <option value="Tous statuts">Tous les dossiers</option>
                <option value="En préavis">En préavis (Actifs)</option>
                <option value="Terminé">Clôturés / Résiliés</option>
              </select>
            </div>
          </div>
        </div>

        {/* Data Table */}
        <div className="overflow-x-auto w-full flex-1">
          <table className="w-full text-left border-collapse min-w-[900px]">
            <thead>
              <tr className="bg-primary-50/30 text-xs text-gray-500 uppercase tracking-wider border-b border-app-border">
                <th className="px-4 py-3.5 md:px-6 md:py-4 font-medium">Locataire Concerné</th>
                <th className="px-4 py-3.5 md:px-6 md:py-4 font-medium">Logement & Bien</th>
                <th className="px-4 py-3.5 md:px-6 md:py-4 font-medium text-center">Dates du Préavis</th>
                <th className="px-4 py-3.5 md:px-6 md:py-4 font-medium text-center">Initiative & Motif</th>
                <th className="px-4 py-3.5 md:px-6 md:py-4 font-medium text-center">Caution Net</th>
                <th className="px-4 py-3.5 md:px-6 md:py-4 font-medium text-center">Statut</th>
                <th className="px-4 py-3.5 md:px-6 md:py-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-app-border text-xs">
              {filteredPreavis.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-12 text-gray-400">
                    Aucun préavis ou résiliation ne correspond à vos critères.
                  </td>
                </tr>
              ) : (
                filteredPreavis.map((term) => {
                  const rawBalance = Number(term.deposit || 0) - Number(term.deductions || 0) - Number(term.unpaidAmount || 0);
                  const netRefund = Math.max(0, rawBalance);
                  const tenantOwes = rawBalance < 0 ? Math.abs(rawBalance) : 0;
                  const isPending = term.status === "EN PRÉAVIS";
                  return (
                    <tr key={term.id} className="hover:bg-gray-50/50 transition-colors group">
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center">
                          <div className="w-8 h-8 rounded-full bg-amber-100 text-amber-800 flex items-center justify-center mr-3 font-bold shrink-0">
                            <UserMinus className="h-4 w-4" />
                          </div>
                          <div>
                            {term.tenantId ? (
                              <Link
                                href={`/app/locataires/${term.tenantId}`}
                                className="text-sm font-semibold text-gray-900 hover:text-primary hover:underline"
                              >
                                {term.tenant}
                              </Link>
                            ) : (
                              <span className="text-sm font-semibold text-gray-900">{term.tenant}</span>
                            )}
                            <div className="flex items-center gap-2 text-[11px] text-gray-500 mt-0.5">
                              <span>{term.leaseCode || term.id}</span>
                              {term.phone && (
                                <a
                                  href={`tel:${String(term.phone).replace(/\s+/g, "")}`}
                                  className="inline-flex items-center gap-1 text-gray-600 hover:text-primary font-medium"
                                >
                                  <Phone className="w-3 h-3 text-gray-400" />
                                  {term.phone}
                                </a>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-6 py-4 whitespace-nowrap">
                        <p className="text-sm font-bold text-gray-900">{formatUnitDisplay(term.unit).toLowerCase().startsWith("studio") || formatUnitDisplay(term.unit).toLowerCase().startsWith("appartement") || formatUnitDisplay(term.unit).toLowerCase().startsWith("villa") || formatUnitDisplay(term.unit).toLowerCase().startsWith("magasin") ? formatUnitDisplay(term.unit) : `Appartement ${formatUnitDisplay(term.unit)}`}</p>
                        <p className="text-xs text-gray-500">{term.property}</p>
                      </td>

                      <td className="px-6 py-4 whitespace-nowrap text-center">
                        <div className="inline-flex flex-col items-center">
                          <span className="text-gray-500 text-[11px]">Notifié : {term.requestDate}</span>
                          <span className="text-xs font-bold text-amber-700 flex items-center gap-1 mt-0.5">
                            <Calendar className="w-3.5 h-3.5 text-amber-600" /> Sortie : {term.exitDate}
                          </span>
                        </div>
                      </td>

                      <td className="px-6 py-4 whitespace-nowrap text-center">
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-gray-100 text-gray-700">
                          {term.initiatedBy === "LOCATAIRE" ? "Locataire" : "Agence"}
                        </span>
                        <p className="text-xs text-gray-600 mt-1 truncate max-w-[160px]" title={term.reason}>
                          {term.reason}
                        </p>
                      </td>

                      <td className="px-6 py-4 whitespace-nowrap text-center">
                        {tenantOwes > 0 ? (
                          <div className="inline-flex flex-col items-center gap-0.5">
                            <Badge dot variant="danger">
                              Reste dû : {formatFCFA(tenantOwes)}
                            </Badge>
                            <span className="text-[10px] text-gray-500">
                              Caution : {formatFCFA(term.deposit || 0)}
                            </span>
                          </div>
                        ) : (
                          <p className="text-xs font-bold text-gray-900">{formatFCFA(netRefund)}</p>
                        )}
                        {Number(term.deductions || 0) > 0 && (
                          <span
                            className="block text-[10px] text-amber-700 font-medium mt-0.5"
                            title={
                              Array.isArray(term.deductionItems) && term.deductionItems.length > 0
                                ? term.deductionItems.map((i: WorkDeductionItem) => `${i.label}: ${formatFCFA(i.amount)}`).join(" | ")
                                : ""
                            }
                          >
                            Travaux : -{formatFCFA(term.deductions)}
                          </span>
                        )}
                        {Number(term.unpaidAmount || 0) > 0 && (
                          <span className="block text-[10px] text-red-600 font-semibold mt-0.5">
                            Impayés : -{formatFCFA(term.unpaidAmount)}
                          </span>
                        )}
                      </td>

                      <td className="px-6 py-4 whitespace-nowrap text-center">
                        <Badge dot variant={isPending ? "warning" : "danger"}>
                          {term.status}
                        </Badge>
                      </td>

                      <td className="px-6 py-4 whitespace-nowrap text-right">
                        <div className="flex items-center justify-end gap-2">
                          {can("baux", "edit") && (
                            <button
                              type="button"
                              onClick={() => handleOpenDeductionsModal(term)}
                              title="Gérer les retenues et frais de remise en état (travaux)"
                              className="text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200 px-2.5 py-1.5 rounded-lg hover:bg-amber-100 transition-colors flex items-center gap-1.5 cursor-pointer"
                            >
                              <Wrench className="w-3.5 h-3.5" /> Travaux / Retenues
                            </button>
                          )}
                          {term.leaseId && (
                            <Link
                              href={`/app/baux/${term.leaseId}`}
                              title="Consulter le bail résilié"
                              className="p-1.5 text-gray-600 hover:text-primary hover:bg-gray-100 rounded-lg transition-colors border border-app-border"
                            >
                              <FileText className="w-4 h-4" />
                            </Link>
                          )}
                          <button
                            onClick={() => handlePrintSettlement(term)}
                            title="Imprimer l'attestation de décompte"
                            className="p-1.5 text-gray-600 hover:text-primary hover:bg-gray-100 rounded-lg transition-colors border border-app-border"
                          >
                            <Printer className="w-4 h-4" />
                          </button>

                          {isPending && can("baux", "edit") && (
                            <button
                              onClick={() => handleOpenFinalizeModal(term)}
                              className="text-xs font-semibold bg-emerald-600 text-white px-3 py-1.5 rounded-lg hover:bg-emerald-700 transition-colors shadow-sm flex items-center gap-1"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> Clôturer le bail
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* -------------------------------------------------------------------------- */}
      {/* MODAL 1 : SAISIR UN PRÉAVIS DE DÉPART */}
      {/* -------------------------------------------------------------------------- */}
      {isPreavisModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-app-border overflow-hidden flex flex-col">
            <div className="p-5 bg-amber-50 border-b border-app-border flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock className="w-5 h-5 text-amber-600" />
                <h3 className="text-base font-bold text-amber-950">Déclarer un Préavis de Départ</h3>
              </div>
              <button onClick={() => setIsPreavisModalOpen(false)} className="p-1 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-200">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreatePreavis} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Bail / Locataire Occupant *</label>
                <select
                  required
                  value={selectedLeaseId}
                  onChange={(e) => setSelectedLeaseId(e.target.value)}
                  className="w-full px-3 py-2 border border-app-border rounded-xl text-xs font-semibold bg-white text-gray-900 focus:ring-2 focus:ring-primary/20"
                >
                  <option value="">-- Sélectionner un bail / logement --</option>
                  {leases.filter(l => l.status === "ACTIF" || l.status === "OCCUPÉ").map(b => (
                    <option key={b.id} value={b.id}>
                      {b.tenant} - Logement {b.unit} ({b.property}) - {formatFCFA(b.rent)}
                    </option>
                  ))}
                  {/* Fallback if no active leases in state */}
                  {leases.length === 0 && (
                    <>
                      <option value="B-2026-084">Cora Richards - Logement A-101 (Résidence Les Flamboyants)</option>
                      <option value="B-2026-085">Alistair Dunlap - Logement B-204 (Résidence Les Flamboyants)</option>
                      <option value="B-2026-086">Bibi Shelton - Logement A-102 (Résidence Les Flamboyants)</option>
                    </>
                  )}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Date de notification *</label>
                  <input
                    type="date"
                    required
                    value={notificationDate}
                    onChange={(e) => setNotificationDate(e.target.value)}
                    className="w-full px-3 py-2 border border-app-border rounded-xl text-xs text-gray-900 focus:ring-2 focus:ring-primary/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Durée du préavis *</label>
                  <select
                    value={durationMonths}
                    onChange={(e) => setDurationMonths(Number(e.target.value))}
                    className="w-full px-3 py-2 border border-app-border rounded-xl text-xs font-semibold bg-white text-gray-900 focus:ring-2 focus:ring-primary/20"
                  >
                    <option value={1}>1 Mois</option>
                    <option value={2}>2 Mois</option>
                    <option value={3}>3 Mois (Standard)</option>
                  </select>
                </div>
              </div>

              <div className="p-3 bg-amber-50/60 rounded-xl border border-amber-200 text-xs">
                <span className="text-amber-900 font-semibold">Date de sortie calculée : </span>
                <strong className="text-amber-700 font-bold ml-1">
                  {calculateExitDate(notificationDate, durationMonths)}
                </strong>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Initiative *</label>
                  <select
                    value={initiatedBy}
                    onChange={(e) => setInitiatedBy(e.target.value as any)}
                    className="w-full px-3 py-2 border border-app-border rounded-xl text-xs font-semibold bg-white text-gray-900"
                  >
                    <option value="LOCATAIRE">Du Locataire</option>
                    <option value="AGENCE">De l'Agence / Bailleur</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Motif du départ *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Déménagement, Achat..."
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    className="w-full px-3 py-2 border border-app-border rounded-xl text-xs text-gray-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Retenues sur caution prévues (FCFA)</label>
                <input
                  type="number"
                  min="0"
                  placeholder="0"
                  value={estimatedDeductions}
                  onChange={(e) => setEstimatedDeductions(e.target.value)}
                  className="w-full px-3 py-2 border border-app-border rounded-xl text-xs text-gray-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Observations & Notes</label>
                <textarea
                  rows={2}
                  placeholder="Précisions sur l'état des lieux ou la remise des clés..."
                  value={preavisNotes}
                  onChange={(e) => setPreavisNotes(e.target.value)}
                  className="w-full px-3 py-2 border border-app-border rounded-xl text-xs text-gray-900 resize-none"
                />
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-app-border">
                <button
                  type="button"
                  onClick={() => setIsPreavisModalOpen(false)}
                  className="px-4 py-2 bg-gray-100 text-gray-700 rounded-xl text-xs font-semibold hover:bg-gray-200"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-amber-600 text-white rounded-xl text-xs font-semibold hover:bg-amber-700 shadow-sm"
                >
                  Enregistrer le Préavis
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* -------------------------------------------------------------------------- */}
      {/* MODAL 2 : CLÔTURER ET RÉSILIER LE BAIL (SOLDE DE TOUT COMPTE) */}
      {/* -------------------------------------------------------------------------- */}
      {isFinalizeModalOpen && selectedPreavis && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-app-border overflow-hidden flex flex-col">
            <div className="p-5 bg-emerald-50 border-b border-app-border flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                <h3 className="text-base font-bold text-emerald-950">Clôturer le Bail & Restitution</h3>
              </div>
              <button onClick={() => setIsFinalizeModalOpen(false)} className="p-1 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-200">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmFinalize} className="p-6 space-y-4">
              <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 text-xs">
                <p className="font-bold text-gray-900">{selectedPreavis.tenant}</p>
                <p className="text-gray-500 mt-0.5">{formatUnitDisplay(selectedPreavis.unit)} ({selectedPreavis.property})</p>
                <p className="text-gray-500">Caution initiale : <strong>{formatFCFA(selectedPreavis.deposit)}</strong></p>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Date effective d'état des lieux & sortie *</label>
                <input
                  type="date"
                  required
                  value={finalExitDate}
                  onChange={(e) => setFinalExitDate(e.target.value)}
                  className="w-full px-3 py-2 border border-app-border rounded-xl text-xs text-gray-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Retenues finales travaux / impayés (FCFA)</label>
                <input
                  type="number"
                  min="0"
                  value={finalDeductions}
                  onChange={(e) => setFinalDeductions(e.target.value)}
                  className="w-full px-3 py-2 border border-app-border rounded-xl text-xs text-gray-900"
                />
              </div>

              <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 text-xs flex justify-between items-center">
                <span className="font-bold text-emerald-950">Solde Net à restituer :</span>
                <span className="text-base font-bold text-emerald-700">
                  {formatFCFA(Math.max(0, Number(selectedPreavis.deposit || 0) - Number(finalDeductions || 0)))}
                </span>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Notes de clôture</label>
                <textarea
                  rows={2}
                  value={finalNotes}
                  onChange={(e) => setFinalNotes(e.target.value)}
                  className="w-full px-3 py-2 border border-app-border rounded-xl text-xs text-gray-900 resize-none"
                />
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-app-border">
                <button
                  type="button"
                  onClick={() => setIsFinalizeModalOpen(false)}
                  className="px-4 py-2 bg-gray-100 text-gray-700 rounded-xl text-xs font-semibold hover:bg-gray-200"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-600 text-white rounded-xl text-xs font-semibold hover:bg-emerald-700 shadow-sm"
                >
                  Confirmer la Résiliation
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* -------------------------------------------------------------------------- */}
      {/* MODAL 3 : GESTION DES RETENUES & FRAIS DE REMISE EN ÉTAT (TRAVAUX) */}
      {/* -------------------------------------------------------------------------- */}
      {isDeductionsModalOpen && deductionTarget && (() => {
        const totalWorks = deductionItems.reduce((sum, it) => sum + (Number(it.amount) || 0), 0);
        const depositVal = Number(deductionTarget.deposit || 0);
        const unpaidVal = Number(deductionTarget.unpaidAmount || 0);
        const finalBalance = depositVal - totalWorks - unpaidVal;

        return (
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-150">
            <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-app-border overflow-hidden flex flex-col max-h-[90vh]">
              <div className="p-5 bg-amber-50/80 border-b border-app-border flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-amber-100 text-amber-700 rounded-xl shrink-0">
                    <Wrench className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-gray-900">
                      Retenues & Frais de remise en état (Travaux)
                    </h3>
                    <p className="text-xs text-gray-500">
                      {deductionTarget.tenant} • {formatUnitDisplay(deductionTarget.unit)} ({deductionTarget.property})
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsDeductionsModalOpen(false)}
                  disabled={isSavingDeductions}
                  className="p-1.5 text-gray-400 hover:text-gray-700 rounded-lg hover:bg-gray-200/70 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveDeductions} className="p-6 space-y-5 overflow-y-auto flex-1">
                {/* Raccourcis postes fréquents */}
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-gray-700">
                    Ajouter rapidement un poste de travaux :
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {PRESET_WORK_CATEGORIES.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => handleAddWorkItem(preset)}
                        className="text-xs bg-gray-100 hover:bg-primary/10 hover:text-primary text-gray-700 px-2.5 py-1 rounded-lg border border-gray-200 transition-colors cursor-pointer"
                      >
                        + {preset}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Liste des postes de travaux */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-gray-700 uppercase tracking-wider">
                      Détail des frais de remise en état
                    </label>
                    <button
                      type="button"
                      onClick={() => handleAddWorkItem("")}
                      className="text-xs font-medium bg-primary/10 text-primary px-3 py-1 rounded-md hover:bg-primary hover:text-white transition-colors flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Ajouter une ligne
                    </button>
                  </div>

                  {deductionItems.length === 0 ? (
                    <div className="p-4 border border-dashed border-gray-300 rounded-xl text-center text-xs text-gray-500">
                      Aucun frais de travaux saisi (0 F CFA de retenue). Cliquez sur « Ajouter une ligne » ou sur un poste ci-dessus.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {deductionItems.map((it) => (
                        <div key={it.id} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                          <input
                            type="text"
                            value={it.label}
                            onChange={(e) => handleUpdateWorkItem(it.id, "label", e.target.value)}
                            placeholder="Description du travail ou dommage (ex: Réfection peinture salon)"
                            className="flex-1 px-3 py-2 border border-app-border rounded-lg text-xs text-gray-900 outline-none focus:ring-2 focus:ring-primary/20"
                          />
                          <div className="flex items-center gap-2">
                            <div className="relative w-40">
                              <input
                                type="number"
                                min="0"
                                step="500"
                                value={it.amount || ""}
                                onChange={(e) => handleUpdateWorkItem(it.id, "amount", e.target.value)}
                                placeholder="Montant"
                                className="w-full pl-3 pr-14 py-2 border border-app-border rounded-lg text-xs font-semibold text-gray-900 outline-none focus:ring-2 focus:ring-primary/20"
                              />
                              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-gray-400 font-semibold pointer-events-none">
                                F CFA
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRemoveWorkItem(it.id)}
                              className="p-2 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                              title="Supprimer cette ligne"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Récapitulatif financier en direct */}
                <div className="bg-gray-50 border border-app-border rounded-xl p-4 space-y-2 text-xs">
                  <div className="flex justify-between items-center text-gray-700">
                    <span>Caution initiale versée</span>
                    <span className="font-semibold text-gray-900">{formatFCFA(depositVal)}</span>
                  </div>
                  <div className="flex justify-between items-center text-amber-800">
                    <span>Total frais de remise en état (travaux)</span>
                    <span className="font-semibold">- {formatFCFA(totalWorks)}</span>
                  </div>
                  {unpaidVal > 0 && (
                    <div className="flex justify-between items-center text-red-700">
                      <span>Loyers impayés ({deductionTarget.unpaidMonths || 1} mois)</span>
                      <span className="font-semibold">- {formatFCFA(unpaidVal)}</span>
                    </div>
                  )}
                  <div
                    className={`flex justify-between items-center pt-2.5 border-t border-app-border text-sm font-bold ${
                      finalBalance < 0 ? "text-red-700" : "text-emerald-700"
                    }`}
                  >
                    <span>
                      {finalBalance < 0
                        ? "Reste dû par le locataire à l'agence :"
                        : "Solde net à restituer au locataire :"}
                    </span>
                    <span className="text-base">{formatFCFA(Math.abs(finalBalance))}</span>
                  </div>
                </div>

                {/* Observations état des lieux */}
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                    Observations / État des lieux de sortie
                  </label>
                  <textarea
                    rows={2}
                    value={deductionNotes}
                    onChange={(e) => setDeductionNotes(e.target.value)}
                    placeholder="Ex: Constat établi le jour de la remise des clés..."
                    className="w-full px-3 py-2 border border-app-border rounded-lg text-xs text-gray-900 resize-none outline-none focus:ring-2 focus:ring-primary/20"
                  />
                </div>

                <div className="pt-3 flex justify-end gap-2 border-t border-app-border">
                  <button
                    type="button"
                    onClick={() => setIsDeductionsModalOpen(false)}
                    disabled={isSavingDeductions}
                    className="bg-white border border-app-border text-gray-700 px-4 py-2 rounded-lg text-sm font-medium hover:bg-gray-50 transition-colors"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingDeductions}
                    className="bg-primary text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors shadow-sm flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    {isSavingDeductions ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Enregistrement...
                      </>
                    ) : (
                      <>
                        <Save className="w-4 h-4" /> Enregistrer les retenues
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

export default function ResiliationsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-gray-500">Chargement des préavis et résiliations...</div>}>
      <ResiliationsPageInner />
    </Suspense>
  );
}
