import QRCode from "qrcode";
import { formatUnitDisplay, getPaymentDisplayCode } from "@/lib/utils";

export interface ReceiptQrInput {
  receiptNumber?: string;
  tenantName?: string;
  period?: string;
  unit?: string;
  unitType?: string;
  property?: string;
  amount?: number | string;
  paymentDate?: string;
  paymentObj?: any;
}

const formatAmountFCFA = (amount: number | string | undefined): string => {
  if (amount === undefined || amount === null || amount === "") return "0 F CFA";
  let formatted = "";
  if (typeof amount === "string") {
    const cleaned = Number(amount.replace(/[^0-9.-]+/g, ""));
    if (!isNaN(cleaned) && cleaned > 0) {
      formatted = `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(cleaned)} F CFA`;
    } else {
      formatted = amount.includes("CFA") ? amount : `${amount} F CFA`;
    }
  } else {
    formatted = `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(amount)} F CFA`;
  }
  return formatted.replace(/[\u202f\u00a0]/g, " ");
};

const toCleanAscii = (str: string): string => {
  return (str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u202f\u00a0]/g, " ")
    .replace(/[^\x20-\x7E\n]/g, "")
    .trim();
};

export interface ResolvedApartmentInfo {
  characteristics: string;
  property: string;
  fullLabel: string;
}

/**
 * Résout automatiquement les caractéristiques de l'appartement (type, référence, bien/immeuble)
 * à partir des données fournies et du cache local (gestimmo_logements / gestimmo_baux).
 */
export function resolveApartmentCharacteristics(input: ReceiptQrInput): ResolvedApartmentInfo {
  const p = input.paymentObj || {};
  const rawUnit = input.unit || p.unit || p.unitId || p.unit_id || "";
  let unitType = input.unitType || p.unitType || p.typeLogement || "";
  let propertyName = input.property || p.property || p.bien || "";
  let extraDetails = "";
  let resolvedUnitTarget: any = rawUnit;

  if (typeof window !== "undefined") {
    try {
      const normTenant = String(input.tenantName || p.tenant || p.locataire || "").trim().toLowerCase();
      const normUnit = String(rawUnit).trim().toLowerCase();

      const storedLogements = localStorage.getItem("gestimmo_logements");
      if (storedLogements) {
        const logements: any[] = JSON.parse(storedLogements);
        let foundUnit = logements.find(
          (l: any) =>
            normUnit &&
            ((l.id && String(l.id).trim().toLowerCase() === normUnit) ||
              (l.unit && String(l.unit).trim().toLowerCase() === normUnit) ||
              (l.name && String(l.name).trim().toLowerCase() === normUnit) ||
              (l.unit_number && String(l.unit_number).trim().toLowerCase() === normUnit))
        );
        if (!foundUnit && normTenant) {
          foundUnit = logements.find(
            (l: any) => l.tenant && String(l.tenant).trim().toLowerCase() === normTenant
          );
        }
        if (foundUnit) {
          resolvedUnitTarget = foundUnit;
          if (!unitType && foundUnit.type) unitType = foundUnit.type;
          if (!propertyName && (foundUnit.property || foundUnit.bien)) {
            propertyName = foundUnit.property || foundUnit.bien;
          }
          const parts: string[] = [];
          if (foundUnit.rooms || foundUnit.pieces) parts.push(`${foundUnit.rooms || foundUnit.pieces} piece(s)`);
          if (foundUnit.surface) parts.push(`${foundUnit.surface} m2`);
          if (foundUnit.floor || foundUnit.etage) parts.push(`Etage ${foundUnit.floor || foundUnit.etage}`);
          if (parts.length > 0) extraDetails = parts.join(", ");
        }
      }

      const storedBaux = localStorage.getItem("gestimmo_baux");
      if (storedBaux) {
        const baux: any[] = JSON.parse(storedBaux);
        const foundLease = baux.find(
          (b: any) =>
            (normTenant && b.tenant && String(b.tenant).trim().toLowerCase() === normTenant) ||
            (normUnit && b.unit && String(b.unit).trim().toLowerCase() === normUnit)
        );
        if (foundLease) {
          if (!propertyName && foundLease.property) propertyName = foundLease.property;
          if (!unitType && foundLease.unitType) unitType = foundLease.unitType;
          if (typeof resolvedUnitTarget === "string" && foundLease.unit) {
            resolvedUnitTarget = foundLease.unit;
          }
        }
      }
    } catch {
      // Ignore storage parsing errors
    }
  }

  const formattedUnit = resolvedUnitTarget
    ? formatUnitDisplay(resolvedUnitTarget, 1, unitType || "Appartement")
    : "Logement";
  const unitLower = formattedUnit.toLowerCase();
  const typeLower = (unitType || "").trim().toLowerCase();

  let unitDesc = formattedUnit;
  if (unitType && !unitLower.includes(typeLower)) {
    unitDesc = `${formattedUnit} (${unitType})`;
  } else if (
    !unitLower.startsWith("studio") &&
    !unitLower.startsWith("appartement") &&
    !unitLower.startsWith("villa") &&
    !unitLower.startsWith("magasin") &&
    !unitLower.startsWith("duplex") &&
    !unitLower.startsWith("logement")
  ) {
    unitDesc = `Appartement ${formattedUnit}`;
  }

  if (extraDetails) {
    unitDesc += ` (${extraDetails})`;
  }

  const cleanProp = propertyName && propertyName !== "-" && propertyName !== "Inconnu" ? propertyName : "";
  const fullLabel = cleanProp ? `${unitDesc} - ${cleanProp}` : unitDesc;

  return {
    characteristics: unitDesc,
    property: cleanProp,
    fullLabel,
  };
}

/**
 * Construit le texte lisible affiché lorsqu'on scanne le QR code d'une quittance.
 */
export function buildReceiptQrPayload(input: ReceiptQrInput): string {
  const p = input.paymentObj || {};
  const receiptNo = toCleanAscii(
    String(
      input.receiptNumber ||
        p.receiptNumber ||
        p.receipt_number ||
        (p.id || p.code ? getPaymentDisplayCode(p) : "REC-OFFICIEL")
    )
  );
  const tenant = toCleanAscii(String(input.tenantName || p.tenant || p.locataire || "Locataire"));
  const period = toCleanAscii(String(input.period || p.period || p.periode || p.period_month || "-"));
  const aptInfo = resolveApartmentCharacteristics(input);
  const aptLabel = toCleanAscii(aptInfo.fullLabel);
  const amountStr = toCleanAscii(
    formatAmountFCFA(input.amount !== undefined ? input.amount : (p.amount ?? p.montant ?? 0))
  );
  const dateStr = toCleanAscii(
    String(input.paymentDate || p.date || p.payment_date || new Date().toLocaleDateString("fr-FR"))
  );

  return [
    "QUITTANCE DE LOYER",
    `Quittance : ${receiptNo}`,
    `Locataire : ${tenant}`,
    `Periode : ${period}`,
    `Appartement : ${aptLabel}`,
    `Montant : ${amountStr}`,
    `Date : ${dateStr}`,
  ].join("\n");
}

/**
 * Rend un texte arbitraire en QR Code PNG (navigateur) ou SVG (fallback) de façon synchrone.
 */
function renderQrTextToDataUrl(text: string, pixelSize: number = 240): string {
  try {
    const qr = QRCode.create(text, { errorCorrectionLevel: "L" });
    const modules = qr.modules;
    const moduleCount = modules.size;
    // Quiet zone de 4 modules obligatoire (norme ISO/IEC 18004) pour lecture instantanée sur smartphone
    const margin = 4;
    const totalModules = moduleCount + margin * 2;

    if (typeof document !== "undefined") {
      const canvas = document.createElement("canvas");
      const scale = Math.max(8, Math.ceil(pixelSize / totalModules));
      const canvasSize = totalModules * scale;
      canvas.width = canvasSize;
      canvas.height = canvasSize;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.imageSmoothingEnabled = false;
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, canvasSize, canvasSize);
        ctx.fillStyle = "#000000";
        for (let r = 0; r < moduleCount; r++) {
          for (let c = 0; c < moduleCount; c++) {
            if (modules.get(r, c)) {
              ctx.fillRect((c + margin) * scale, (r + margin) * scale, scale, scale);
            }
          }
        }
        return canvas.toDataURL("image/png");
      }
    }

    // Fallback SVG Data URL
    let path = "";
    for (let r = 0; r < moduleCount; r++) {
      for (let c = 0; c < moduleCount; c++) {
        if (modules.get(r, c)) {
          path += `M${c + margin},${r + margin}h1v1h-1z`;
        }
      }
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalModules} ${totalModules}" width="${pixelSize}" height="${pixelSize}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#FFFFFF"/><path d="${path}" fill="#000000"/></svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  } catch (err) {
    console.error("Erreur génération QR code:", err);
    return "";
  }
}

/**
 * Génère de manière 100% synchrone une image Data URL (PNG sur navigateur, SVG en fallback)
 * représentant le QR code de la quittance, compatible avec html2pdf.js et window.print().
 */
export function generateReceiptQrDataUrl(input: ReceiptQrInput, pixelSize: number = 240): string {
  const text = buildReceiptQrPayload(input);
  return renderQrTextToDataUrl(text, pixelSize);
}

export interface ReminderQrInput {
  reminderRef: string;
  propertyName: string;
  propertyAddress?: string;
  ownerName?: string;
  unitDisplay: string;
  tenantName: string;
  tenantPhone?: string;
  periodDue: string;
  lastPaymentRef?: string;
  lastPaymentAmount?: number;
  lastPaymentPeriod?: string;
  lastPaymentDate?: string;
}

/**
 * Construit le texte lisible affiché au scan du QR code d'un avis de rappel de loyer :
 * informations du bien, du locataire, référence et montant du dernier loyer payé.
 */
export function buildReminderQrPayload(input: ReminderQrInput): string {
  const propFull = [input.propertyName, input.propertyAddress]
    .filter(Boolean)
    .join(" - ");

  const hasLastPayment = Boolean(
    input.lastPaymentRef &&
      input.lastPaymentRef !== "Aucun" &&
      input.lastPaymentRef !== "-"
  );

  const lines: string[] = [
    "AVIS OFFICIEL DE RAPPEL LOYER",
    `Ref avis : ${toCleanAscii(input.reminderRef)}`,
    `Bien : ${toCleanAscii(propFull || "-")}`,
    `Logement : ${toCleanAscii(input.unitDisplay)}`,
  ];

  if (input.ownerName) {
    lines.push(`Bailleur : ${toCleanAscii(input.ownerName)}`);
  }

  lines.push(`Locataire : ${toCleanAscii(input.tenantName)}`);
  if (input.tenantPhone) {
    lines.push(`Tel : ${toCleanAscii(input.tenantPhone)}`);
  }

  lines.push(`Echeance due : ${toCleanAscii(input.periodDue)}`);

  if (hasLastPayment) {
    lines.push(`Ref dernier loyer paye : ${toCleanAscii(input.lastPaymentRef || "-")}`);
    lines.push(
      `Montant dernier loyer : ${toCleanAscii(
        formatAmountFCFA(input.lastPaymentAmount || 0)
      )}`
    );
    if (input.lastPaymentPeriod) {
      lines.push(`Periode dernier loyer : ${toCleanAscii(input.lastPaymentPeriod)}`);
    }
    if (input.lastPaymentDate) {
      lines.push(`Date dernier paiement : ${toCleanAscii(input.lastPaymentDate)}`);
    }
  } else {
    lines.push("Ref dernier loyer paye : Aucun");
    lines.push("Montant dernier loyer : 0 F CFA");
  }

  return lines.join("\n");
}

/**
 * Génère de manière synchrone l'image PNG/SVG Data URL du QR code d'avis de rappel.
 */
export function generateReminderQrDataUrl(
  input: ReminderQrInput,
  pixelSize: number = 220
): string {
  const text = buildReminderQrPayload(input);
  return renderQrTextToDataUrl(text, pixelSize);
}

export interface TerminationQrInput {
  reference: string;
  agencyName?: string;
  tenantName: string;
  tenantPhone?: string;
  unitDisplay: string;
  propertyName?: string;
  notificationDate?: string;
  exitDate?: string;
  status?: string;
  depositAmount: number;
  worksDeductions: number;
  unpaidAmount: number;
  netBalance: number; // positif = net à restituer au locataire, négatif = reste dû par le locataire
  reason?: string;
}

/**
 * Construit le texte lisible affiché au scan du QR code d'une attestation de résiliation / solde de tout compte.
 */
export function buildTerminationQrPayload(input: TerminationQrInput): string {
  const locationLabel = [input.unitDisplay, input.propertyName]
    .filter((v) => v && v !== "-" && v !== "Inconnu")
    .join(" - ");

  const lines: string[] = [
    "ATTESTATION DE RESILIATION DE BAIL",
    `Ref : ${toCleanAscii(input.reference || "-")}`,
  ];

  if (input.agencyName) {
    lines.push(`Agence : ${toCleanAscii(input.agencyName)}`);
  }

  lines.push(`Locataire : ${toCleanAscii(input.tenantName || "Locataire")}`);
  if (input.tenantPhone) {
    lines.push(`Tel : ${toCleanAscii(input.tenantPhone)}`);
  }
  if (locationLabel) {
    lines.push(`Logement : ${toCleanAscii(locationLabel)}`);
  }
  if (input.notificationDate && input.notificationDate !== "-") {
    lines.push(`Date notification : ${toCleanAscii(input.notificationDate)}`);
  }
  if (input.exitDate && input.exitDate !== "-") {
    lines.push(`Date sortie : ${toCleanAscii(input.exitDate)}`);
  }
  if (input.status) {
    lines.push(`Statut : ${toCleanAscii(input.status)}`);
  }

  lines.push(`Caution initiale : ${toCleanAscii(formatAmountFCFA(input.depositAmount || 0))}`);
  lines.push(`Retenues travaux : ${toCleanAscii(formatAmountFCFA(input.worksDeductions || 0))}`);
  if ((input.unpaidAmount || 0) > 0) {
    lines.push(`Loyers impayes : ${toCleanAscii(formatAmountFCFA(input.unpaidAmount))}`);
  }

  if (input.netBalance < 0) {
    lines.push(`Reste du par locataire : ${toCleanAscii(formatAmountFCFA(Math.abs(input.netBalance)))}`);
  } else {
    lines.push(`Net a restituer : ${toCleanAscii(formatAmountFCFA(input.netBalance))}`);
  }

  if (input.reason) {
    lines.push(`Motif : ${toCleanAscii(input.reason).slice(0, 80)}`);
  }

  return lines.join("\n");
}

/**
 * Génère de manière synchrone l'image PNG/SVG Data URL du QR code d'une attestation de résiliation.
 */
export function generateTerminationQrDataUrl(
  input: TerminationQrInput,
  pixelSize: number = 220
): string {
  const text = buildTerminationQrPayload(input);
  return renderQrTextToDataUrl(text, pixelSize);
}
