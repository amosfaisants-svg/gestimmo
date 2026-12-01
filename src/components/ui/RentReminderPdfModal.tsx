"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import {
  X,
  FileText,
  Printer,
  Download,
  Building2,
  User,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Calendar,
  Filter,
  Users,
  CheckSquare,
  Square,
  PenTool,
  Upload,
  Trash2,
  ClipboardCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import {
  formatFCFA,
  formatUnitDisplay,
  formatPaymentDateDisplay,
  getPaymentDisplayCode,
  MONTH_NAMES_FR,
  parsePaymentDateToTimestamp,
  parsePeriodScore,
} from "@/lib/utils";
import { loadAllDataFromDatabase } from "@/lib/dataService";
import {
  getStoredCompanyInfo,
  fetchCompanyFromSupabase,
  CompanyInfo,
  defaultCompanyInfo,
} from "@/lib/companyInfo";
import { generateReminderQrDataUrl } from "@/lib/qrCodeGenerator";
import { getPortalSession } from "@/lib/authSession";

interface RentReminderPdfModalProps {
  isOpen: boolean;
  onClose: () => void;
  onGenerated?: (message: string) => void;
}

interface OwnerOption {
  id: string;
  name: string;
}

interface PropertyOption {
  id: string;
  name: string;
  address: string;
  city: string;
  ownerId: string;
  ownerName: string;
}

interface ReminderTenantItem {
  key: string;
  tenantId: string;
  fullName: string;
  phone: string;
  email: string;
  unitId: string;
  unitDisplay: string;
  propertyId: string;
  propertyName: string;
  propertyAddress: string;
  ownerId: string;
  ownerName: string;
  leaseId: string;
  leaseCode: string;
  monthlyRent: number;
  hasPaidCurrentMonth: boolean;
  lastPaymentRef: string;
  lastPaymentAmount: number;
  lastPaymentPeriod: string;
  lastPaymentDate: string;
}

const CUSTOM_SIGNATURE_STORAGE_KEY = "gestimmo_electronic_signature_image";

/**
 * Traite une image de signature importée (photo/scan/PNG) :
 * - Supprime proprement le fond papier (blanc/gris) pour la rendre transparente
 * - Renforce légèrement le contraste de l'encre tout en conservant sa couleur naturelle
 * - Recadre automatiquement autour du tracé de la signature
 */
async function processUploadedSignatureImage(file: File): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Impossible de lire le fichier image."));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Format d'image invalide."));
    image.src = rawDataUrl;
  });

  const maxDim = 900;
  let w = img.naturalWidth || img.width;
  let h = img.naturalHeight || img.height;
  if (w > maxDim || h > maxDim) {
    const ratio = Math.min(maxDim / w, maxDim / h);
    w = Math.max(1, Math.round(w * ratio));
    h = Math.max(1, Math.round(h * ratio));
  }

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return rawDataUrl;

  ctx.drawImage(img, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;

  // Vérifier si l'image dispose déjà d'un fond transparent (PNG détouré)
  let transparentCount = 0;
  const totalPixels = w * h;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 200) transparentCount++;
  }
  const alreadyHasTransparency = transparentCount / Math.max(1, totalPixels) > 0.15;

  if (!alreadyHasTransparency) {
    // Estimer la luminance du papier à partir des bordures de l'image
    const borderLums: number[] = [];
    const strip = Math.max(2, Math.min(8, Math.floor(Math.min(w, h) * 0.05)));
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (y < strip || y >= h - strip || x < strip || x >= w - strip) {
          const idx = (y * w + x) * 4;
          const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
          borderLums.push(lum);
        }
      }
    }
    borderLums.sort((a, b) => a - b);
    const bgLum =
      borderLums.length > 0
        ? borderLums[Math.floor(borderLums.length * 0.6)]
        : 245;

    const removeThreshold = Math.min(238, Math.max(135, bgLum - 22));
    const solidInkThreshold = Math.max(70, removeThreshold - 60);

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      // Préserver les encres colorées (ex: stylo bleu) même si la luminosité est moyenne
      const effectiveLum = lum - chroma * 0.45;

      if (effectiveLum >= removeThreshold) {
        data[i + 3] = 0;
      } else if (effectiveLum <= solidInkThreshold) {
        data[i] = Math.max(0, Math.round(r * 0.82));
        data[i + 1] = Math.max(0, Math.round(g * 0.82));
        data[i + 2] = Math.max(0, Math.round(b * 0.85));
        data[i + 3] = 255;
      } else {
        const ratio = (removeThreshold - effectiveLum) / (removeThreshold - solidInkThreshold);
        const alpha = Math.max(0, Math.min(255, Math.round(ratio * 255)));
        data[i] = Math.max(0, Math.round(r * 0.85));
        data[i + 1] = Math.max(0, Math.round(g * 0.85));
        data[i + 2] = Math.max(0, Math.round(b * 0.88));
        data[i + 3] = alpha;
      }
    }
    ctx.putImageData(imageData, 0, 0);
  }

  // Recadrage automatique autour du tracé non transparent
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  let hasInk = false;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const alpha = data[(y * w + x) * 4 + 3];
      if (alpha > 25) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        hasInk = true;
      }
    }
  }

  if (!hasInk || maxX <= minX || maxY <= minY) {
    return canvas.toDataURL("image/png");
  }

  const pad = 8;
  const cropX = Math.max(0, minX - pad);
  const cropY = Math.max(0, minY - pad);
  const cropW = Math.min(w - cropX, maxX - minX + 1 + pad * 2);
  const cropH = Math.min(h - cropY, maxY - minY + 1 + pad * 2);

  // Redimensionner la sortie finale pour un PDF net et un stockage léger
  const outMaxW = 540;
  const outMaxH = 200;
  const outRatio = Math.min(1, outMaxW / cropW, outMaxH / cropH);
  const outW = Math.max(1, Math.round(cropW * outRatio));
  const outH = Math.max(1, Math.round(cropH * outRatio));

  const outCanvas = document.createElement("canvas");
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext("2d");
  if (!outCtx) return canvas.toDataURL("image/png");

  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = "high";
  outCtx.drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, outW, outH);
  return outCanvas.toDataURL("image/png");
}

function computeElectronicSignatureId(seed: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 = Math.imul(h2 ^ ch, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).toUpperCase().padStart(8, "0");
  const part2 = (h2 >>> 0).toString(16).toUpperCase().padStart(4, "0").slice(0, 4);
  return `SIG-${part1.slice(0, 6)}-${part2}`;
}

const normalizeStr = (val?: string | null): string =>
  (val || "")
    .toString()
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

const escapeHtml = (str?: string | null): string =>
  String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const MONTH_ALIASES: Record<number, string[]> = {
  1: ["janvier", "janv", "jan"],
  2: ["fevrier", "fevr", "fev"],
  3: ["mars", "mar"],
  4: ["avril", "avr"],
  5: ["mai"],
  6: ["juin", "jun"],
  7: ["juillet", "juil", "jul"],
  8: ["aout", "aou"],
  9: ["septembre", "sept", "sep"],
  10: ["octobre", "oct"],
  11: ["novembre", "nov"],
  12: ["decembre", "dec"],
};

/**
 * Checks whether a payment period string (e.g. "Novembre 2026", "nov. 2026",
 * "2026-11", "11/2026", "Octobre - Novembre 2026") covers the target month/year.
 */
function doesPeriodCoverMonth(
  rawPeriod: string | undefined | null,
  targetYear: number,
  targetMonth1Based: number
): boolean {
  if (!rawPeriod) return false;
  const clean = normalizeStr(rawPeriod).replace(/[,.]/g, " ");

  if (
    clean.includes("caution") ||
    clean.includes("depot") ||
    clean.includes("garantie")
  ) {
    return false;
  }

  const mm = String(targetMonth1Based).padStart(2, "0");
  // Formats YYYY-MM, YYYY/MM, MM/YYYY, MM-YYYY
  if (
    clean.includes(`${targetYear}-${mm}`) ||
    clean.includes(`${targetYear}/${mm}`) ||
    clean.includes(`${mm}/${targetYear}`) ||
    clean.includes(`${mm}-${targetYear}`)
  ) {
    return true;
  }

  // Must mention target year for named month checks
  if (!clean.includes(String(targetYear))) {
    return false;
  }

  const tokens = clean.split(/[\s\-_/]+/).filter(Boolean);
  const aliases = MONTH_ALIASES[targetMonth1Based] || [];
  if (tokens.some((tok) => aliases.includes(tok))) {
    return true;
  }

  // Check month range like "octobre a decembre 2026" or "octobre - decembre 2026"
  const foundMonths: number[] = [];
  for (let m = 1; m <= 12; m++) {
    const mAliases = MONTH_ALIASES[m];
    if (tokens.some((tok) => mAliases.includes(tok))) {
      foundMonths.push(m);
    }
  }
  if (
    foundMonths.length >= 2 &&
    (rawPeriod.includes("-") ||
      rawPeriod.includes("–") ||
      clean.includes(" au ") ||
      clean.includes(" a "))
  ) {
    const minM = Math.min(...foundMonths);
    const maxM = Math.max(...foundMonths);
    if (targetMonth1Based >= minM && targetMonth1Based <= maxM) {
      return true;
    }
  }

  return false;
}

function isLeaseActiveForCurrentMonth(
  lease: any,
  currentYear: number,
  currentMonth0Based: number
): boolean {
  if (!lease) return false;
  const st = normalizeStr(lease.status);
  if (
    st.includes("resilie") ||
    st.includes("expire") ||
    st.includes("annule") ||
    st.includes("cloture") ||
    st.includes("termine")
  ) {
    return false;
  }

  const startRaw = lease.startDate || lease.start_date || lease.start;
  if (startRaw) {
    const ts = parsePaymentDateToTimestamp(startRaw);
    if (ts) {
      const startD = new Date(ts);
      if (!isNaN(startD.getTime())) {
        const sY = startD.getFullYear();
        const sM = startD.getMonth();
        if (sY > currentYear || (sY === currentYear && sM > currentMonth0Based)) {
          return false;
        }
      }
    }
  }

  return true;
}

function isPaymentConfirmed(payment: any): boolean {
  if (!payment) return false;
  const st = normalizeStr(payment.status);
  if (
    st.includes("impaye") ||
    st.includes("retard") ||
    st.includes("rejete") ||
    st.includes("annule") ||
    st.includes("attente") ||
    st.includes("echoue")
  ) {
    return false;
  }
  return (
    st === "paye" ||
    st === "valide" ||
    st.includes("paye") ||
    st.includes("valide") ||
    st.includes("avance")
  );
}

function buildOfficialLetterHtml(
  tenant: ReminderTenantItem,
  company: CompanyInfo,
  options: {
    currentPeriodLabel: string;
    deadlineLabel: string;
    todayDateFormatted: string;
    signedAtFormatted: string;
    signerName: string;
    includeElectronicSignature: boolean;
    customSignatureImage?: string | null;
    refCode: string;
    isLastPage: boolean;
  }
): string {
  const {
    currentPeriodLabel,
    deadlineLabel,
    todayDateFormatted,
    signedAtFormatted,
    signerName,
    includeElectronicSignature,
    customSignatureImage,
    refCode,
    isLastPage,
  } = options;

  const qrDataUrl = generateReminderQrDataUrl(
    {
      reminderRef: refCode,
      propertyName: tenant.propertyName,
      propertyAddress: tenant.propertyAddress,
      ownerName: tenant.ownerName,
      unitDisplay: tenant.unitDisplay,
      tenantName: tenant.fullName,
      tenantPhone: tenant.phone,
      periodDue: `${currentPeriodLabel} (avant le ${deadlineLabel})`,
      lastPaymentRef: tenant.lastPaymentRef,
      lastPaymentAmount: tenant.lastPaymentAmount,
      lastPaymentPeriod: tenant.lastPaymentPeriod,
      lastPaymentDate: tenant.lastPaymentDate,
    },
    180
  );

  const signatureId = computeElectronicSignatureId(
    `${refCode}|${tenant.fullName}|${tenant.propertyName}|${tenant.unitDisplay}|${currentPeriodLabel}|${company.name}`
  );

  const hasLastPayment = Boolean(
    tenant.lastPaymentRef && tenant.lastPaymentRef !== "Aucun"
  );

  const agencyName = escapeHtml(company.name || "GESTIMMO");
  const agencyAddress = escapeHtml(company.address || "Abidjan, Côte d'Ivoire");
  const agencyPhone = escapeHtml(company.phone || "");
  const agencyEmail = escapeHtml(company.email || "");
  const agencyRccm = escapeHtml(company.rccm || "");
  const cityLabel =
    company.address && company.address.toLowerCase().includes("abidjan")
      ? "Abidjan"
      : company.address?.split(",").pop()?.trim() || "Abidjan";

  const logoHtml = company.logo
    ? `<img src="${company.logo}" alt="${agencyName}" style="max-height: 38px; max-width: 130px; object-fit: contain; display: block; margin-bottom: 4px;" />`
    : `<div style="display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; border-radius: 8px; background: #1e3a8a; color: #ffffff; font-weight: 800; font-size: 14px; letter-spacing: 0.5px; margin-bottom: 4px;">${escapeHtml(
        (company.name || "G").trim().slice(0, 2).toUpperCase()
      )}</div>`;

  const formattedUnit = escapeHtml(tenant.unitDisplay);
  const formattedName = escapeHtml(tenant.fullName);
  const formattedProperty = escapeHtml(tenant.propertyName);
  const formattedPropAddress = escapeHtml(tenant.propertyAddress);
  const formattedOwner = escapeHtml(tenant.ownerName);
  const formattedRent =
    tenant.monthlyRent > 0 ? escapeHtml(formatFCFA(tenant.monthlyRent)) : null;

  return `
    <div class="reminder-page" style="width: 794px; height: 1116px; box-sizing: border-box; padding: 40px 52px 34px 52px; background: #ffffff; color: #0f172a; font-family: 'Segoe UI', 'Helvetica Neue', Arial, sans-serif; display: flex; flex-direction: column; justify-content: space-between; ${
      isLastPage ? "" : "page-break-after: always; break-after: page;"
    }">
      <div>
        <!-- En-tête officiel de l'agence -->
        <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1e3a8a; padding-bottom: 10px; margin-bottom: 14px;">
          <div style="max-width: 60%;">
            ${logoHtml}
            <div style="font-size: 15.5px; font-weight: 800; color: #1e3a8a; letter-spacing: -0.02em; text-transform: uppercase;">${agencyName}</div>
            <div style="font-size: 10px; color: #475569; margin-top: 1px; font-weight: 600;">Administration de Biens &amp; Gestion Immobilière</div>
            <div style="font-size: 9.5px; color: #64748b; margin-top: 3px; line-height: 1.38;">
              ${agencyAddress}${agencyPhone ? ` • Tél. : ${agencyPhone}` : ""}${
    agencyEmail ? `<br/>Email : ${agencyEmail}` : ""
  }${agencyRccm ? ` • RCCM : ${agencyRccm}` : ""}
            </div>
          </div>
          <div style="text-align: right; max-width: 38%;">
            <div style="display: inline-block; background: #eff6ff; border: 1px solid #bfdbfe; color: #1e40af; font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; padding: 4px 10px; border-radius: 999px; margin-bottom: 7px;">
              AVIS OFFICIEL DE RAPPEL
            </div>
            <div style="font-size: 10.5px; color: #334155; font-weight: 600;">${escapeHtml(
              cityLabel
            )}, le ${escapeHtml(todayDateFormatted)}</div>
            <div style="font-size: 9.5px; color: #64748b; margin-top: 3px;">Réf. : <strong style="color: #0f172a; font-family: monospace;">${escapeHtml(
              refCode
            )}</strong></div>
          </div>
        </div>

        <!-- Bloc Destinataire & Références du Bien -->
        <div style="display: flex; justify-content: space-between; gap: 14px; margin-bottom: 14px;">
          <div style="flex: 1; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 13px;">
            <div style="font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.07em; color: #64748b; margin-bottom: 4px;">
              Références du Bien Immobilier
            </div>
            <div style="font-size: 12px; font-weight: 700; color: #0f172a;">${formattedProperty}</div>
            ${
              formattedPropAddress
                ? `<div style="font-size: 10.5px; color: #475569; margin-top: 2px;">${formattedPropAddress}</div>`
                : ""
            }
            <div style="font-size: 10.5px; color: #475569; margin-top: 4px;">
              Propriétaire / Bailleur : <strong style="color: #0f172a;">${formattedOwner}</strong>
            </div>
          </div>

          <div style="flex: 1; background: #f8fafc; border: 1px solid #cbd5e1; border-left: 4px solid #1e3a8a; border-radius: 8px; padding: 10px 13px;">
            <div style="font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.07em; color: #1e3a8a; margin-bottom: 4px;">
              Destinataire (Locataire)
            </div>
            <div style="font-size: 13px; font-weight: 800; color: #0f172a;">M. / Mme ${formattedName}</div>
            <div style="font-size: 11.5px; font-weight: 700; color: #1e40af; margin-top: 3px;">
              Logement : ${formattedUnit}
            </div>
            ${
              tenant.phone
                ? `<div style="font-size: 10px; color: #475569; margin-top: 3px;">Contact : ${escapeHtml(
                    tenant.phone
                  )}</div>`
                : ""
            }
          </div>
        </div>

        <!-- Encadré OBJET -->
        <div style="background: #eff6ff; border: 1px solid #bfdbfe; border-left: 4px solid #1d4ed8; border-radius: 7px; padding: 9px 13px; margin-bottom: 14px;">
          <div style="font-size: 11.5px; color: #1e3a8a; line-height: 1.4;">
            <strong style="text-transform: uppercase; letter-spacing: 0.04em;">Objet :</strong>
            <strong> Avis courtois de rappel de règlement du loyer du mois de ${escapeHtml(
              currentPeriodLabel
            )} — Échéance avant le ${escapeHtml(deadlineLabel)}</strong>
          </div>
        </div>

        <!-- Corps de la lettre -->
        <div style="font-size: 11.5px; line-height: 1.52; color: #1e293b; text-align: justify;">
          <p style="margin: 0 0 9px 0;">Madame, Monsieur <strong>${formattedName}</strong>,</p>

          <p style="margin: 0 0 10px 0;">
            Par la présente, nous avons l&apos;honneur de vous rappeler avec courtoisie que l&apos;échéance de règlement de votre loyer au titre du mois de <strong>${escapeHtml(
              currentPeriodLabel
            )}</strong>, concernant le logement <strong>${formattedUnit}</strong> sis à <strong>${formattedProperty}</strong>, est fixée <strong>avant le ${escapeHtml(
    deadlineLabel
  )}</strong>, conformément aux clauses de votre contrat de bail.
          </p>

          <!-- Tableau récapitulatif -->
          <table style="width: 100%; border-collapse: collapse; margin: 10px 0 12px 0; font-size: 11px; border: 1px solid #cbd5e1;">
            <thead>
              <tr style="background: #1e3a8a; color: #ffffff;">
                <th style="padding: 7px 12px; text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em;">Élément du dossier</th>
                <th style="padding: 7px 12px; text-align: right; font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em;">Information</th>
              </tr>
            </thead>
            <tbody>
              <tr style="border-bottom: 1px solid #e2e8f0;">
                <td style="padding: 6.5px 12px; color: #475569; font-weight: 600;">Nom et Prénoms du locataire</td>
                <td style="padding: 6.5px 12px; text-align: right; color: #0f172a; font-weight: 700;">${formattedName}</td>
              </tr>
              <tr style="border-bottom: 1px solid #e2e8f0; background: #f8fafc;">
                <td style="padding: 6.5px 12px; color: #475569; font-weight: 600;">Numéro d&apos;appartement / Logement</td>
                <td style="padding: 6.5px 12px; text-align: right; color: #1e40af; font-weight: 700;">${formattedUnit}</td>
              </tr>
              <tr style="border-bottom: 1px solid #e2e8f0;">
                <td style="padding: 6.5px 12px; color: #475569; font-weight: 600;">Bien / Résidence</td>
                <td style="padding: 6.5px 12px; text-align: right; color: #0f172a; font-weight: 600;">${formattedProperty}</td>
              </tr>
              <tr style="border-bottom: 1px solid #e2e8f0; background: #f8fafc;">
                <td style="padding: 6.5px 12px; color: #475569; font-weight: 600;">Période concernée</td>
                <td style="padding: 6.5px 12px; text-align: right; color: #0f172a; font-weight: 700;">${escapeHtml(
                  currentPeriodLabel
                )}</td>
              </tr>
              <tr style="border-bottom: 1px solid #e2e8f0;">
                <td style="padding: 6.5px 12px; color: #475569; font-weight: 600;">Date limite de règlement</td>
                <td style="padding: 6.5px 12px; text-align: right; color: #b91c1c; font-weight: 800;">Avant le ${escapeHtml(
                  deadlineLabel
                )}</td>
              </tr>
              ${
                formattedRent
                  ? `<tr style="background: #eff6ff;">
                      <td style="padding: 8px 12px; color: #1e3a8a; font-weight: 700;">Montant du loyer mensuel à régler</td>
                      <td style="padding: 8px 12px; text-align: right; color: #1e3a8a; font-size: 13px; font-weight: 800;">${formattedRent}</td>
                    </tr>`
                  : ""
              }
            </tbody>
          </table>

          <p style="margin: 0 0 9px 0;">
            Nous vous invitons aimablement à bien vouloir prendre toutes les dispositions nécessaires afin d&apos;effectuer votre règlement dans le délai susmentionné, soit auprès de notre service de gestion, soit directement via votre espace locataire ou par les moyens de paiement habituels.
          </p>

          <p style="margin: 0 0 9px 0;">
            Dans l&apos;éventualité où votre règlement aurait déjà été effectué entre-temps, nous vous prions de bien vouloir ne pas tenir compte du présent avis et de nous faire parvenir votre justificatif de paiement afin de procéder à la mise à jour de votre compte et à la délivrance de votre quittance de loyer.
          </p>

          <p style="margin: 0 0 10px 0;">
            En vous remerciant par avance pour votre ponctualité et votre aimable collaboration, nous vous prions d&apos;agréer, Madame, Monsieur <strong>${formattedName}</strong>, l&apos;expression de nos salutations distinguées.
          </p>
        </div>

        <!-- Bloc QR Code de vérification + Signature électronique certifiée -->
        <div style="margin-top: 12px; display: flex; justify-content: space-between; align-items: stretch; gap: 16px;">
          <!-- QR Code -->
          <div style="flex: 1; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 9px 11px; display: flex; align-items: center; gap: 11px;">
            ${
              qrDataUrl
                ? `<div style="background: #ffffff; border: 1px solid #cbd5e1; border-radius: 6px; padding: 4px; flex-shrink: 0;">
                    <img src="${qrDataUrl}" alt="Code QR Avis de Rappel" style="width: 82px; height: 82px; display: block; image-rendering: pixelated;" />
                  </div>`
                : ""
            }
            <div style="min-width: 0; font-size: 9.5px; line-height: 1.42; color: #334155;">
              <div style="font-size: 9px; font-weight: 800; color: #1e3a8a; text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 3px;">
                Code QR d&apos;Authentification
              </div>
              <div style="color: #475569;">
                Dernier loyer payé : <strong style="color: #0f172a;">${
                  hasLastPayment
                    ? `${escapeHtml(tenant.lastPaymentRef)}`
                    : "Aucun enregistré"
                }</strong>
              </div>
              ${
                hasLastPayment
                  ? `<div style="color: #475569;">
                      Montant : <strong style="color: #15803d;">${escapeHtml(
                        formatFCFA(tenant.lastPaymentAmount)
                      )}</strong>${
                      tenant.lastPaymentPeriod
                        ? ` (${escapeHtml(tenant.lastPaymentPeriod)})`
                        : ""
                    }
                    </div>`
                  : ""
              }
              <div style="font-size: 8.5px; color: #64748b; margin-top: 3px;">
                Scannez pour vérifier les informations du bien, du locataire et du dernier règlement.
              </div>
            </div>
          </div>

          <!-- Signature Électronique Officielle OU Signature Manuelle / Cachet -->
          ${
            includeElectronicSignature
              ? `<div style="width: 268px; flex-shrink: 0; background: #f8fafc; border: 1px solid #bfdbfe; border-top: 3px solid #1e3a8a; border-radius: 8px; padding: 8px 12px; text-align: center; display: flex; flex-direction: column; justify-content: space-between;">
                  <div>
                    <div style="display: flex; align-items: center; justify-content: center; gap: 5px; margin-bottom: 2px;">
                      <span style="display: inline-block; background: #dcfce7; color: #15803d; border: 1px solid #86efac; font-size: 8px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; padding: 1.5px 7px; border-radius: 999px;">
                        ✓ Signé électroniquement
                      </span>
                    </div>
                    <div style="font-size: 10px; font-weight: 700; color: #0f172a;">La Direction / L&apos;Agence Gestionnaire</div>
                    <div style="font-size: 9px; color: #64748b;">Pour le compte de ${formattedOwner}</div>
                  </div>

                  <!-- Signature importée (détourée & recadrée) ou tracé vectoriel par défaut -->
                  <div style="margin: 3px auto; height: 38px; display: flex; align-items: center; justify-content: center;">
                    ${
                      customSignatureImage
                        ? `<img src="${customSignatureImage}" alt="Signature électronique" style="max-height: 38px; max-width: 210px; object-fit: contain; display: block; margin: 0 auto;" />`
                        : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 50" width="165" height="34" style="display: block;">
                            <path d="M12 36 C 22 10, 34 8, 38 28 C 42 42, 52 14, 62 24 C 68 30, 74 16, 84 26 C 92 34, 102 12, 114 25 C 122 33, 134 18, 146 27 C 156 34, 168 20, 184 26 C 194 29, 202 24, 210 25" fill="none" stroke="#1e3a8a" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" />
                            <path d="M24 41 C 68 37, 136 35, 198 38" fill="none" stroke="#1d4ed8" stroke-width="1.2" stroke-linecap="round" opacity="0.7" />
                          </svg>`
                    }
                  </div>

                  <div style="border-top: 1px dashed #cbd5e1; padding-top: 4px;">
                    <div style="font-size: 9.5px; font-weight: 800; color: #1e3a8a; text-transform: uppercase;">${agencyName}</div>
                    <div style="font-size: 8.5px; color: #475569; margin-top: 1px;">Signataire : <strong>${escapeHtml(
                      signerName
                    )}</strong></div>
                    <div style="font-size: 8px; color: #64748b; font-family: monospace; margin-top: 1px;">
                      ${escapeHtml(signatureId)} • ${escapeHtml(signedAtFormatted)}
                    </div>
                  </div>
                </div>`
              : `<div style="width: 268px; flex-shrink: 0; background: #ffffff; border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 12px; text-align: center; display: flex; flex-direction: column; justify-content: space-between;">
                  <div>
                    <div style="font-size: 10px; font-weight: 700; color: #0f172a;">La Direction / L&apos;Agence Gestionnaire</div>
                    <div style="font-size: 9px; color: #64748b; margin-top: 1px;">Pour le compte de ${formattedOwner}</div>
                  </div>
                  <div style="height: 48px;"></div>
                  <div style="border-top: 1px dashed #cbd5e1; padding-top: 4px;">
                    <div style="font-size: 9.5px; font-weight: 800; color: #1e3a8a; text-transform: uppercase;">${agencyName}</div>
                    <div style="font-size: 8.5px; color: #94a3b8; margin-top: 1px;">Signature manuscrite &amp; Cachet officiel</div>
                  </div>
                </div>`
          }
        </div>
      </div>

      <!-- Pied de page institutionnel -->
      <div style="border-top: 1px solid #cbd5e1; padding-top: 8px; margin-top: 10px; display: flex; justify-content: space-between; align-items: center; font-size: 9px; color: #64748b;">
        <div>
          <strong>${agencyName}</strong> • ${agencyAddress}${
    agencyPhone ? ` • ${agencyPhone}` : ""
  }
        </div>
        <div style="font-weight: 600; color: #475569;">
          Avis officiel de rappel — ${escapeHtml(currentPeriodLabel)}
        </div>
      </div>
    </div>
  `;
}

/**
 * Génère le bordereau officiel d'accusé de réception (fiche d'émargement)
 * listant tous les locataires destinataires (Nom & Prénoms, N° Appartement, Téléphone, Signature)
 * paginé automatiquement au format A4 pour l'export PDF et l'impression.
 */
function buildAcknowledgmentListHtml(
  tenants: ReminderTenantItem[],
  company: CompanyInfo,
  options: {
    currentPeriodLabel: string;
    deadlineLabel: string;
    todayDateFormatted: string;
    signedAtFormatted: string;
    signerName: string;
    includeElectronicSignature: boolean;
    customSignatureImage?: string | null;
    ownerFilterLabel: string;
    propertyFilterLabel: string;
    refCode: string;
    showPropertyPerRow: boolean;
  }
): string {
  const {
    currentPeriodLabel,
    deadlineLabel,
    todayDateFormatted,
    signedAtFormatted,
    signerName,
    includeElectronicSignature,
    customSignatureImage,
    ownerFilterLabel,
    propertyFilterLabel,
    refCode,
    showPropertyPerRow,
  } = options;

  const listSignatureId = computeElectronicSignatureId(
    `${refCode}|${propertyFilterLabel}|${ownerFilterLabel}|${currentPeriodLabel}|${tenants.length}|${company.name}`
  );

  const agencyName = escapeHtml(company.name || "GESTIMMO");
  const agencyAddress = escapeHtml(company.address || "Abidjan, Côte d'Ivoire");
  const agencyPhone = escapeHtml(company.phone || "");
  const agencyEmail = escapeHtml(company.email || "");
  const agencyRccm = escapeHtml(company.rccm || "");
  const cityLabel =
    company.address && company.address.toLowerCase().includes("abidjan")
      ? "Abidjan"
      : company.address?.split(",").pop()?.trim() || "Abidjan";

  const logoHtml = company.logo
    ? `<img src="${company.logo}" alt="${agencyName}" style="max-height: 36px; max-width: 125px; object-fit: contain; display: block; margin-bottom: 4px;" />`
    : `<div style="display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 8px; background: #1e3a8a; color: #ffffff; font-weight: 800; font-size: 13px; margin-bottom: 4px;">${escapeHtml(
        (company.name || "G").trim().slice(0, 2).toUpperCase()
      )}</div>`;

  // Pagination maîtrisée pour qu'aucune ligne de signature ne soit coupée
  const FIRST_PAGE_ROWS = 12;
  const NEXT_PAGE_ROWS = 16;
  const pages: { rows: ReminderTenantItem[]; startIdx: number }[] = [];

  if (tenants.length <= FIRST_PAGE_ROWS) {
    pages.push({ rows: tenants, startIdx: 0 });
  } else {
    pages.push({ rows: tenants.slice(0, FIRST_PAGE_ROWS), startIdx: 0 });
    let offset = FIRST_PAGE_ROWS;
    while (offset < tenants.length) {
      pages.push({
        rows: tenants.slice(offset, offset + NEXT_PAGE_ROWS),
        startIdx: offset,
      });
      offset += NEXT_PAGE_ROWS;
    }
  }

  const totalPages = pages.length;

  return pages
    .map((pageData, pageIdx) => {
      const isFirst = pageIdx === 0;
      const isLast = pageIdx === totalPages - 1;

      const rowsHtml = pageData.rows
        .map((t, localIdx) => {
          const globalNum = pageData.startIdx + localIdx + 1;
          const bg = localIdx % 2 === 1 ? "background: #f8fafc;" : "background: #ffffff;";
          return `
            <tr style="${bg} border-bottom: 1px solid #cbd5e1;">
              <td style="padding: 10px 8px; text-align: center; font-weight: 700; color: #475569; font-size: 11px; border-right: 1px solid #e2e8f0; width: 38px;">
                ${globalNum}
              </td>
              <td style="padding: 10px 10px; color: #0f172a; font-size: 11.5px; border-right: 1px solid #e2e8f0;">
                <div style="font-weight: 700;">${escapeHtml(t.fullName)}</div>
                ${
                  showPropertyPerRow
                    ? `<div style="font-size: 9.5px; color: #64748b; margin-top: 2px;">${escapeHtml(
                        t.propertyName
                      )}</div>`
                    : ""
                }
              </td>
              <td style="padding: 10px 10px; font-weight: 700; color: #1e40af; font-size: 11px; border-right: 1px solid #e2e8f0; width: 145px;">
                ${escapeHtml(t.unitDisplay)}
              </td>
              <td style="padding: 10px 10px; color: #334155; font-size: 11px; font-family: monospace; border-right: 1px solid #e2e8f0; width: 115px; white-space: nowrap;">
                ${escapeHtml(t.phone || "—")}
              </td>
              <td style="padding: 8px 10px; height: 46px; vertical-align: bottom; width: 175px;">
                <div style="border-bottom: 1px dotted #94a3b8; width: 100%; height: 26px;"></div>
              </td>
            </tr>
          `;
        })
        .join("");

      return `
        <div class="reminder-page" style="width: 794px; height: 1116px; box-sizing: border-box; padding: 38px 46px 32px 46px; background: #ffffff; color: #0f172a; font-family: 'Segoe UI', 'Helvetica Neue', Arial, sans-serif; display: flex; flex-direction: column; justify-content: space-between; ${
          isLast ? "" : "page-break-after: always; break-after: page;"
        }">
          <div>
            ${
              isFirst
                ? `
              <!-- En-tête complet page 1 -->
              <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1e3a8a; padding-bottom: 10px; margin-bottom: 14px;">
                <div style="max-width: 58%;">
                  ${logoHtml}
                  <div style="font-size: 15px; font-weight: 800; color: #1e3a8a; text-transform: uppercase;">${agencyName}</div>
                  <div style="font-size: 9.5px; color: #64748b; margin-top: 2px; line-height: 1.38;">
                    ${agencyAddress}${agencyPhone ? ` • Tél. : ${agencyPhone}` : ""}${
                    agencyEmail ? ` • ${agencyEmail}` : ""
                  }${agencyRccm ? `<br/>RCCM : ${agencyRccm}` : ""}
                  </div>
                </div>
                <div style="text-align: right; max-width: 40%;">
                  <div style="display: inline-block; background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; font-size: 9px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; padding: 4px 10px; border-radius: 999px; margin-bottom: 6px;">
                    ACCUSÉ DE RÉCEPTION • ÉMARGEMENT
                  </div>
                  <div style="font-size: 10.5px; color: #334155; font-weight: 600;">${escapeHtml(
                    cityLabel
                  )}, le ${escapeHtml(todayDateFormatted)}</div>
                  <div style="font-size: 9.5px; color: #64748b; margin-top: 2px;">Réf. : <strong style="color: #0f172a; font-family: monospace;">${escapeHtml(
                    refCode
                  )}</strong></div>
                </div>
              </div>

              <!-- Titre officiel & Contexte -->
              <div style="background: #eff6ff; border: 1px solid #bfdbfe; border-left: 4px solid #1e3a8a; border-radius: 8px; padding: 10px 14px; margin-bottom: 12px;">
                <div style="font-size: 13px; font-weight: 800; color: #1e3a8a; text-transform: uppercase; letter-spacing: 0.03em;">
                  Bordereau d&apos;Accusé de Réception — Avis de Rappel de Loyer (${escapeHtml(
                    currentPeriodLabel
                  )})
                </div>
                <div style="display: flex; flex-wrap: wrap; gap: 14px; margin-top: 6px; font-size: 10.5px; color: #334155;">
                  <div>Propriétaire : <strong style="color: #0f172a;">${escapeHtml(
                    ownerFilterLabel
                  )}</strong></div>
                  <div>Bien : <strong style="color: #0f172a;">${escapeHtml(
                    propertyFilterLabel
                  )}</strong></div>
                  <div>Échéance : <strong style="color: #b91c1c;">Avant le ${escapeHtml(
                    deadlineLabel
                  )}</strong></div>
                  <div>Destinataires : <strong style="color: #1e3a8a;">${
                    tenants.length
                  } locataire${tenants.length > 1 ? "s" : ""}</strong></div>
                </div>
              </div>

              <div style="font-size: 10.5px; color: #475569; margin-bottom: 12px; line-height: 1.45; font-style: italic;">
                Par l&apos;apposition de sa signature ci-dessous en face de son nom, chaque locataire certifie avoir reçu son avis officiel de rappel de règlement du loyer pour le mois de <strong>${escapeHtml(
                  currentPeriodLabel
                )}</strong>.
              </div>
            `
                : `
              <!-- En-tête compact pages suivantes -->
              <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1.5px solid #1e3a8a; padding-bottom: 8px; margin-bottom: 12px;">
                <div>
                  <div style="font-size: 12px; font-weight: 800; color: #1e3a8a; text-transform: uppercase;">
                    ${agencyName} — Bordereau d&apos;Accusé de Réception (${escapeHtml(
                    currentPeriodLabel
                  )})
                  </div>
                  <div style="font-size: 9.5px; color: #64748b;">
                    ${escapeHtml(propertyFilterLabel)} • ${escapeHtml(ownerFilterLabel)}
                  </div>
                </div>
                <div style="font-size: 9.5px; color: #475569; font-family: monospace; font-weight: 700;">
                  ${escapeHtml(refCode)} (Suite)
                </div>
              </div>
            `
            }

            <!-- Tableau d'émargement -->
            <table style="width: 100%; border-collapse: collapse; border: 1px solid #94a3b8;">
              <thead>
                <tr style="background: #1e3a8a; color: #ffffff;">
                  <th style="padding: 9px 8px; text-align: center; font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; border-right: 1px solid #3b82f6; width: 38px;">N°</th>
                  <th style="padding: 9px 10px; text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; border-right: 1px solid #3b82f6;">Nom &amp; Prénoms</th>
                  <th style="padding: 9px 10px; text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; border-right: 1px solid #3b82f6; width: 145px;">N° Appartement</th>
                  <th style="padding: 9px 10px; text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; border-right: 1px solid #3b82f6; width: 115px;">Téléphone</th>
                  <th style="padding: 9px 10px; text-align: center; font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; width: 175px;">Signature (Accusé)</th>
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
              </tbody>
            </table>

            ${
              isLast
                ? `
              <!-- Bloc Visa Distribution & Direction -->
              <div style="margin-top: 18px; display: flex; justify-content: space-between; gap: 18px;">
                <div style="flex: 1; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 14px;">
                  <div style="font-size: 10px; font-weight: 700; color: #0f172a; text-transform: uppercase;">Agent chargé de la distribution</div>
                  <div style="font-size: 9.5px; color: #475569; margin-top: 5px;">Nom &amp; Prénoms : ________________________________</div>
                  <div style="font-size: 9.5px; color: #475569; margin-top: 5px;">Date de remise : _____ / _____ / ${new Date().getFullYear()}</div>
                  <div style="font-size: 9px; color: #94a3b8; margin-top: 16px;">Signature de l&apos;agent :</div>
                </div>
                ${
                  includeElectronicSignature
                    ? `<div style="width: 268px; background: #f8fafc; border: 1px solid #bfdbfe; border-top: 3px solid #1e3a8a; border-radius: 8px; padding: 8px 12px; text-align: center; display: flex; flex-direction: column; justify-content: space-between;">
                        <div>
                          <div style="margin-bottom: 2px;">
                            <span style="display: inline-block; background: #dcfce7; color: #15803d; border: 1px solid #86efac; font-size: 8px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; padding: 1.5px 7px; border-radius: 999px;">
                              ✓ Signé électroniquement
                            </span>
                          </div>
                          <div style="font-size: 10px; font-weight: 700; color: #0f172a; text-transform: uppercase;">Visa de la Direction</div>
                          <div style="font-size: 9px; color: #64748b;">${agencyName}</div>
                        </div>
                        <div style="margin: 3px auto; height: 36px; display: flex; align-items: center; justify-content: center;">
                          ${
                            customSignatureImage
                              ? `<img src="${customSignatureImage}" alt="Signature électronique Visa Direction" style="max-height: 36px; max-width: 205px; object-fit: contain; display: block; margin: 0 auto;" />`
                              : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 50" width="160" height="32" style="display: block;">
                                  <path d="M12 36 C 22 10, 34 8, 38 28 C 42 42, 52 14, 62 24 C 68 30, 74 16, 84 26 C 92 34, 102 12, 114 25 C 122 33, 134 18, 146 27 C 156 34, 168 20, 184 26 C 194 29, 202 24, 210 25" fill="none" stroke="#1e3a8a" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" />
                                  <path d="M24 41 C 68 37, 136 35, 198 38" fill="none" stroke="#1d4ed8" stroke-width="1.2" stroke-linecap="round" opacity="0.7" />
                                </svg>`
                          }
                        </div>
                        <div style="border-top: 1px dashed #cbd5e1; padding-top: 4px;">
                          <div style="font-size: 8.5px; color: #475569;">Signataire : <strong>${escapeHtml(
                            signerName
                          )}</strong></div>
                          <div style="font-size: 8px; color: #64748b; font-family: monospace; margin-top: 1px;">
                            ${escapeHtml(listSignatureId)} • ${escapeHtml(signedAtFormatted)}
                          </div>
                        </div>
                      </div>`
                    : `<div style="width: 268px; background: #ffffff; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 14px; text-align: center; display: flex; flex-direction: column; justify-content: space-between;">
                        <div>
                          <div style="font-size: 10px; font-weight: 700; color: #0f172a; text-transform: uppercase;">Visa de la Direction</div>
                          <div style="font-size: 9px; color: #64748b; margin-top: 2px;">${agencyName}</div>
                        </div>
                        <div style="height: 46px;"></div>
                        <div style="border-top: 1px dashed #cbd5e1; padding-top: 4px;">
                          <div style="font-size: 8.5px; color: #94a3b8;">Cachet &amp; Signature manuscrite</div>
                        </div>
                      </div>`
                }
              </div>
            `
                : ""
            }
          </div>

          <!-- Pied de page institutionnel -->
          <div style="border-top: 1px solid #cbd5e1; padding-top: 8px; margin-top: 10px; display: flex; justify-content: space-between; align-items: center; font-size: 9px; color: #64748b;">
            <div>
              <strong>${agencyName}</strong> • ${agencyAddress}${
        agencyPhone ? ` • ${agencyPhone}` : ""
      }
            </div>
            <div style="font-weight: 600; color: #475569;">
              Bordereau d&apos;accusé de réception (${escapeHtml(
                currentPeriodLabel
              )}) — Page ${pageIdx + 1} / ${totalPages}
            </div>
          </div>
        </div>
      `;
    })
    .join("\n");
}

export function RentReminderPdfModal({
  isOpen,
  onClose,
  onGenerated,
}: RentReminderPdfModalProps) {
  const [owners, setOwners] = useState<OwnerOption[]>([]);
  const [properties, setProperties] = useState<PropertyOption[]>([]);
  const [allCandidates, setAllCandidates] = useState<ReminderTenantItem[]>([]);
  const [companyInfo, setCompanyInfo] = useState<CompanyInfo>(defaultCompanyInfo);

  const [selectedOwnerId, setSelectedOwnerId] = useState<string>("ALL");
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>("ALL");
  const [selectedMonth, setSelectedMonth] = useState<number>(() => new Date().getMonth());
  const [selectedYear, setSelectedYear] = useState<number>(() => new Date().getFullYear());
  const [useElectronicSignature, setUseElectronicSignature] = useState<boolean>(true);
  const [useElectronicSignatureForList, setUseElectronicSignatureForList] = useState<boolean>(true);
  const [customSignatureImage, setCustomSignatureImage] = useState<string | null>(null);
  const [isProcessingSignature, setIsProcessingSignature] = useState<boolean>(false);
  const signatureFileInputRef = useRef<HTMLInputElement | null>(null);
  const [dataVersion, setDataVersion] = useState<number>(0);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [previewIndex, setPreviewIndex] = useState<number>(0);
  const [previewMode, setPreviewMode] = useState<"letter" | "acknowledgment">("letter");

  const [isLoadingData, setIsLoadingData] = useState<boolean>(false);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState<boolean>(false);
  const [isGeneratingAckPdf, setIsGeneratingAckPdf] = useState<boolean>(false);

  // Selected period calculation (defaults to current month/year)
  const now = useMemo(() => new Date(), [isOpen]);
  const availableYears = useMemo(() => {
    const baseYear = now.getFullYear();
    return [baseYear - 1, baseYear, baseYear + 1, baseYear + 2];
  }, [now]);

  const currentYear = selectedYear;
  const currentMonth0Based = selectedMonth;
  const currentMonth1Based = currentMonth0Based + 1;
  const currentMonthName = MONTH_NAMES_FR[currentMonth0Based] || MONTH_NAMES_FR[0];
  const currentPeriodLabel = `${currentMonthName} ${currentYear}`;
  const deadlineLabel = `10 ${currentMonthName} ${currentYear}`;
  const todayDateFormatted = useMemo(
    () =>
      now.toLocaleDateString("fr-FR", {
        day: "2-digit",
        month: "long",
        year: "numeric",
      }),
    [now]
  );

  const signedAtFormatted = useMemo(
    () =>
      `${now.toLocaleDateString("fr-FR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      })} ${now.toLocaleTimeString("fr-FR", {
        hour: "2-digit",
        minute: "2-digit",
      })}`,
    [now]
  );

  const signerName = useMemo(() => {
    if (typeof window === "undefined") return companyInfo.name || "Direction GESTIMMO";
    const session = getPortalSession("ADMIN");
    return session?.name || companyInfo.name || "Direction GESTIMMO";
  }, [isOpen, companyInfo.name]);

  const loadDataFromStorage = (targetYear: number, targetMonth0Based: number) => {
    const targetMonth1Based = targetMonth0Based + 1;
    try {
      setCompanyInfo(getStoredCompanyInfo());

      const rawOwners: any[] = JSON.parse(
        localStorage.getItem("gestimmo_proprietaires") || "[]"
      );
      const rawProperties: any[] = JSON.parse(
        localStorage.getItem("gestimmo_biens") || "[]"
      );
      const rawUnits: any[] = JSON.parse(
        localStorage.getItem("gestimmo_logements") || "[]"
      );
      const rawTenants: any[] = JSON.parse(
        localStorage.getItem("gestimmo_locataires") || "[]"
      );
      const rawLeases: any[] = JSON.parse(
        localStorage.getItem("gestimmo_baux") || "[]"
      );
      const rawPayments: any[] = JSON.parse(
        localStorage.getItem("gestimmo_paiements") || "[]"
      );

      // Build owners list
      const ownerMap = new Map<string, OwnerOption>();
      (Array.isArray(rawOwners) ? rawOwners : []).forEach((o: any) => {
        if (!o) return;
        const name = (o.name || o.full_name || "").trim();
        if (!name) return;
        const id = String(o.id || name);
        ownerMap.set(id, { id, name });
      });

      // Build properties list
      const propMap = new Map<string, PropertyOption>();
      (Array.isArray(rawProperties) ? rawProperties : []).forEach((p: any) => {
        if (!p) return;
        const name = (p.name || "").trim();
        if (!name) return;
        let ownerId = String(p.ownerId || p.owner_id || "");
        let ownerName = (p.owner || "").trim();

        if (ownerId && ownerMap.has(ownerId)) {
          ownerName = ownerMap.get(ownerId)!.name;
        } else if (ownerName) {
          const matchedOwner = Array.from(ownerMap.values()).find(
            (o) => normalizeStr(o.name) === normalizeStr(ownerName)
          );
          if (matchedOwner) {
            ownerId = matchedOwner.id;
            ownerName = matchedOwner.name;
          } else {
            const synthId = `owner-${normalizeStr(ownerName)}`;
            ownerId = synthId;
            ownerMap.set(synthId, { id: synthId, name: ownerName });
          }
        }

        const propId = String(p.id || name);
        const addrTrim = (p.address || "").trim();
        const cityTrim = (p.city || "").trim();
        const fullAddress =
          addrTrim && cityTrim && normalizeStr(addrTrim) !== normalizeStr(cityTrim) && !normalizeStr(addrTrim).includes(normalizeStr(cityTrim))
            ? `${addrTrim}, ${cityTrim}`
            : addrTrim || cityTrim;

        propMap.set(propId, {
          id: propId,
          name,
          address: fullAddress,
          city: cityTrim,
          ownerId: ownerId || "UNASSIGNED",
          ownerName: ownerName || "Propriétaire non renseigné",
        });
      });

      const findProperty = (propId?: string, propName?: string): PropertyOption | null => {
        if (propId && propMap.has(String(propId))) return propMap.get(String(propId))!;
        if (propName) {
          const norm = normalizeStr(propName);
          const matched = Array.from(propMap.values()).find(
            (p) => normalizeStr(p.name) === norm
          );
          if (matched) return matched;
        }
        return null;
      };

      const findUnit = (unitId?: string, unitLabel?: string, propName?: string): any | null => {
        const unitsArr = Array.isArray(rawUnits) ? rawUnits : [];
        if (unitId) {
          const byId = unitsArr.find((u: any) => u && String(u.id) === String(unitId));
          if (byId) return byId;
        }
        if (unitLabel) {
          const normU = normalizeStr(unitLabel);
          const normP = normalizeStr(propName);
          const byLabel = unitsArr.find((u: any) => {
            if (!u) return false;
            const uMatches =
              normalizeStr(u.unit) === normU ||
              normalizeStr(u.name) === normU ||
              normalizeStr(u.unit_number) === normU;
            if (!uMatches) return false;
            if (normP && u.property) {
              return normalizeStr(u.property) === normP;
            }
            return true;
          });
          if (byLabel) return byLabel;
        }
        return null;
      };

      const findTenant = (tenantId?: string, tenantName?: string): any | null => {
        const tenantsArr = Array.isArray(rawTenants) ? rawTenants : [];
        if (tenantId) {
          const byId = tenantsArr.find((t: any) => t && String(t.id) === String(tenantId));
          if (byId) return byId;
        }
        if (tenantName) {
          const normN = normalizeStr(tenantName);
          const byName = tenantsArr.find(
            (t: any) =>
              t &&
              (normalizeStr(t.name) === normN || normalizeStr(t.full_name) === normN)
          );
          if (byName) return byName;
        }
        return null;
      };

      const getConfirmedRentPaymentsForCandidate = (candidate: {
        leaseId: string;
        tenantId: string;
        fullName: string;
        unitId: string;
        unitDisplay: string;
        propertyName: string;
      }): any[] => {
        const paymentsArr = Array.isArray(rawPayments) ? rawPayments : [];
        const cName = normalizeStr(candidate.fullName);
        const cUnit = normalizeStr(candidate.unitDisplay);
        const cUnitShort = cUnit
          .replace(/^(appartement|studio|villa|magasin|bureau|chambre|porte|logement)\s+/i, "")
          .trim();
        const cProp = normalizeStr(candidate.propertyName);

        return paymentsArr.filter((pm: any) => {
          if (!pm || !isPaymentConfirmed(pm)) return false;

          const periodStr = normalizeStr(pm.period || pm.period_month || pm.periodMonth || "");
          if (
            periodStr.includes("caution") ||
            periodStr.includes("depot") ||
            periodStr.includes("garantie")
          ) {
            return false;
          }

          const pLeaseId = String(pm.leaseId || pm.lease_id || "").trim();
          const pTenantId = String(pm.tenantId || pm.tenant_id || "").trim();
          const pUnitId = String(pm.unitId || pm.unit_id || "").trim();
          const pName = normalizeStr(pm.tenant || pm.tenantName);
          const pUnit = normalizeStr(pm.unit);
          const pUnitShort = pUnit
            .replace(/^(appartement|studio|villa|magasin|bureau|chambre|porte|logement)\s+/i, "")
            .trim();
          const pProp = normalizeStr(pm.property);

          if (candidate.leaseId && pLeaseId && candidate.leaseId === pLeaseId) {
            return true;
          }
          if (candidate.tenantId && pTenantId && candidate.tenantId === pTenantId) {
            return true;
          }
          if (cName && pName && cName === pName) {
            if (cProp && pProp && cProp !== pProp) return false;
            return true;
          }
          if (candidate.unitId && pUnitId && candidate.unitId === pUnitId) {
            return true;
          }
          if (
            cUnitShort &&
            pUnitShort &&
            cUnitShort === pUnitShort &&
            (!cProp || !pProp || cProp === pProp)
          ) {
            return true;
          }

          return false;
        });
      };

      const getTenantPaymentSummary = (candidate: {
        leaseId: string;
        tenantId: string;
        fullName: string;
        unitId: string;
        unitDisplay: string;
        propertyName: string;
      }) => {
        const tenantPayments = getConfirmedRentPaymentsForCandidate(candidate);

        const hasPaidCurrentMonth = tenantPayments.some((pm: any) => {
          const periodStr = pm.period || pm.period_month || pm.periodMonth || "";
          return doesPeriodCoverMonth(periodStr, targetYear, targetMonth1Based);
        });

        // Sort confirmed rent payments to get the most recent paid rent
        const sortedPaid = [...tenantPayments].sort((a: any, b: any) => {
          const scoreA = parsePeriodScore(a.period || a.period_month || a.periodMonth);
          const scoreB = parsePeriodScore(b.period || b.period_month || b.periodMonth);
          if (scoreA !== scoreB) return scoreB - scoreA;
          const tsA = parsePaymentDateToTimestamp(a.payment_date || a.date || a.created_at);
          const tsB = parsePaymentDateToTimestamp(b.payment_date || b.date || b.created_at);
          return tsB - tsA;
        });

        const lastPayment = sortedPaid[0] || null;
        return {
          hasPaidCurrentMonth,
          lastPaymentRef: lastPayment ? getPaymentDisplayCode(lastPayment) : "Aucun",
          lastPaymentAmount: lastPayment ? Number(lastPayment.amount) || 0 : 0,
          lastPaymentPeriod: lastPayment
            ? String(lastPayment.period || lastPayment.period_month || lastPayment.periodMonth || "")
            : "",
          lastPaymentDate: lastPayment
            ? formatPaymentDateDisplay(lastPayment.date || lastPayment.payment_date || "")
            : "",
        };
      };

      const candidates: ReminderTenantItem[] = [];
      const seenKeys = new Set<string>();

      // 1. From active leases (primary authoritative source)
      const leasesArr = Array.isArray(rawLeases) ? rawLeases : [];
      leasesArr.forEach((lease: any, idx: number) => {
        if (!isLeaseActiveForCurrentMonth(lease, targetYear, targetMonth0Based)) {
          return;
        }

        const tenantObj = findTenant(lease.tenantId || lease.tenant_id, lease.tenant);
        const fullName = (
          tenantObj?.name ||
          tenantObj?.full_name ||
          lease.tenant ||
          ""
        ).trim();
        if (!fullName || normalizeStr(fullName) === "inconnu") return;

        const unitObj = findUnit(
          lease.unitId || lease.unit_id,
          lease.unit,
          lease.property
        );
        const propObj = findProperty(
          lease.propertyId || lease.property_id || unitObj?.propertyId || unitObj?.property_id,
          lease.property || unitObj?.property || tenantObj?.property
        );

        let propertyName =
          propObj?.name || lease.property || unitObj?.property || tenantObj?.property || "Bien non renseigné";
        let propertyId =
          propObj?.id || lease.propertyId || unitObj?.propertyId || `prop-${normalizeStr(propertyName)}`;
        let propertyAddress = propObj?.address || "";

        let ownerName =
          propObj?.ownerName || lease.owner || unitObj?.owner || tenantObj?.owner || "Propriétaire non renseigné";
        let ownerId =
          propObj?.ownerId || lease.ownerId || unitObj?.ownerId || `owner-${normalizeStr(ownerName)}`;

        // Register synthesized owner/property if missing
        if (ownerId && ownerName && ownerName !== "Propriétaire non renseigné" && !ownerMap.has(ownerId)) {
          ownerMap.set(ownerId, { id: ownerId, name: ownerName });
        }
        if (propertyId && propertyName && propertyName !== "Bien non renseigné" && !propMap.has(propertyId)) {
          propMap.set(propertyId, {
            id: propertyId,
            name: propertyName,
            address: propertyAddress,
            city: "",
            ownerId,
            ownerName,
          });
        }

        const rawUnitVal = unitObj || lease.unit || tenantObj?.unit;
        const rawUnitStr = formatUnitDisplay(rawUnitVal, idx + 1, unitObj?.type || "Appartement");
        const unitDisplay =
          /^(appartement|studio|villa|magasin|bureau|chambre|porte|logement)/i.test(rawUnitStr)
            ? rawUnitStr
            : `Appartement ${rawUnitStr}`;

        const rentVal = Number(lease.rent || lease.rent_amount || unitObj?.rent || tenantObj?.rent || 0) || 0;
        const chargesVal = Number(lease.charges || lease.charges_amount || unitObj?.charges || 0) || 0;
        const monthlyRent = rentVal + chargesVal;

        const leaseId = String(lease.id || "");
        const tenantId = String(tenantObj?.id || lease.tenantId || lease.tenant_id || "");
        const unitId = String(unitObj?.id || lease.unitId || lease.unit_id || "");

        const dedupKey = `${normalizeStr(fullName)}__${normalizeStr(unitDisplay)}__${normalizeStr(propertyName)}`;
        if (seenKeys.has(dedupKey)) return;
        seenKeys.add(dedupKey);

        const paymentSummary = getTenantPaymentSummary({
          leaseId,
          tenantId,
          fullName,
          unitId,
          unitDisplay,
          propertyName,
        });

        candidates.push({
          key: leaseId || dedupKey,
          tenantId,
          fullName,
          phone: tenantObj?.phone || "",
          email: tenantObj?.email || "",
          unitId,
          unitDisplay,
          propertyId,
          propertyName,
          propertyAddress,
          ownerId,
          ownerName,
          leaseId,
          leaseCode: lease.code || "",
          monthlyRent,
          ...paymentSummary,
        });
      });

      // 2. Fallback: active tenants assigned to a unit without a matching lease entry
      const tenantsArr = Array.isArray(rawTenants) ? rawTenants : [];
      tenantsArr.forEach((t: any, idx: number) => {
        if (!t) return;
        const fullName = (t.name || t.full_name || "").trim();
        const unitRaw = (t.unit || "").trim();
        const propRaw = (t.property || "").trim();
        const st = normalizeStr(t.status);

        if (
          !fullName ||
          !unitRaw ||
          unitRaw === "-" ||
          st.includes("attente") ||
          st.includes("parti") ||
          st.includes("resilie") ||
          st.includes("inactif")
        ) {
          return;
        }

        const unitObj = findUnit(t.unitId, unitRaw, propRaw);
        const propObj = findProperty(t.propertyId || unitObj?.propertyId, propRaw || unitObj?.property);
        const propertyName = propObj?.name || propRaw || "Bien non renseigné";
        const propertyId = propObj?.id || `prop-${normalizeStr(propertyName)}`;
        const ownerName = propObj?.ownerName || t.owner || "Propriétaire non renseigné";
        const ownerId = propObj?.ownerId || `owner-${normalizeStr(ownerName)}`;

        const rawUnitStr = formatUnitDisplay(unitObj || unitRaw, idx + 1, unitObj?.type || "Appartement");
        const unitDisplay =
          /^(appartement|studio|villa|magasin|bureau|chambre|porte|logement)/i.test(rawUnitStr)
            ? rawUnitStr
            : `Appartement ${rawUnitStr}`;

        const dedupKey = `${normalizeStr(fullName)}__${normalizeStr(unitDisplay)}__${normalizeStr(propertyName)}`;
        if (seenKeys.has(dedupKey)) return;
        seenKeys.add(dedupKey);

        const paymentSummary = getTenantPaymentSummary({
          leaseId: "",
          tenantId: String(t.id || ""),
          fullName,
          unitId: String(unitObj?.id || ""),
          unitDisplay,
          propertyName,
        });

        candidates.push({
          key: String(t.id || dedupKey),
          tenantId: String(t.id || ""),
          fullName,
          phone: t.phone || "",
          email: t.email || "",
          unitId: String(unitObj?.id || ""),
          unitDisplay,
          propertyId,
          propertyName,
          propertyAddress: propObj?.address || "",
          ownerId,
          ownerName,
          leaseId: "",
          leaseCode: "",
          monthlyRent: Number(t.rent || unitObj?.rent || 0) || 0,
          ...paymentSummary,
        });
      });

      const sortedOwners = Array.from(ownerMap.values()).sort((a, b) =>
        a.name.localeCompare(b.name, "fr")
      );
      const sortedProperties = Array.from(propMap.values()).sort((a, b) =>
        a.name.localeCompare(b.name, "fr")
      );
      const sortedCandidates = candidates.sort((a, b) => {
        const propCmp = a.propertyName.localeCompare(b.propertyName, "fr");
        if (propCmp !== 0) return propCmp;
        return a.unitDisplay.localeCompare(b.unitDisplay, "fr", { numeric: true });
      });

      setOwners(sortedOwners);
      setProperties(sortedProperties);
      setAllCandidates(sortedCandidates);
    } catch (e) {
      console.error("Erreur chargement données rappel loyer:", e);
    }
  };

  useEffect(() => {
    if (!isOpen) return;

    const today = new Date();
    setSelectedOwnerId("ALL");
    setSelectedPropertyId("ALL");
    setSelectedMonth(today.getMonth());
    setSelectedYear(today.getFullYear());
    setPreviewIndex(0);
    setPreviewMode("letter");

    try {
      const savedSig = localStorage.getItem(CUSTOM_SIGNATURE_STORAGE_KEY);
      setCustomSignatureImage(savedSig || null);
    } catch {
      setCustomSignatureImage(null);
    }

    setIsLoadingData(true);
    Promise.all([
      loadAllDataFromDatabase().catch(() => null),
      fetchCompanyFromSupabase().catch(() => null),
    ])
      .then(() => {
        setDataVersion((v) => v + 1);
      })
      .finally(() => {
        setIsLoadingData(false);
      });
  }, [isOpen]);

  // Recompute candidates whenever modal opens, period changes, or DB sync finishes
  useEffect(() => {
    if (!isOpen) return;
    loadDataFromStorage(selectedYear, selectedMonth);
  }, [isOpen, selectedYear, selectedMonth, dataVersion]);

  // Properties filtered by selected owner
  const filteredProperties = useMemo(() => {
    if (selectedOwnerId === "ALL") return properties;
    const ownerObj = owners.find((o) => o.id === selectedOwnerId);
    const ownerNorm = normalizeStr(ownerObj?.name);
    return properties.filter(
      (p) =>
        p.ownerId === selectedOwnerId ||
        (ownerNorm && normalizeStr(p.ownerName) === ownerNorm)
    );
  }, [properties, owners, selectedOwnerId]);

  // Reset property filter if current property doesn't belong to newly chosen owner
  useEffect(() => {
    if (
      selectedPropertyId !== "ALL" &&
      !filteredProperties.some((p) => p.id === selectedPropertyId)
    ) {
      setSelectedPropertyId("ALL");
    }
  }, [selectedOwnerId, filteredProperties, selectedPropertyId]);

  // Candidates matching owner & property filters
  const scopedCandidates = useMemo(() => {
    const ownerObj = owners.find((o) => o.id === selectedOwnerId);
    const ownerNorm = normalizeStr(ownerObj?.name);
    const propObj = properties.find((p) => p.id === selectedPropertyId);
    const propNorm = normalizeStr(propObj?.name);

    return allCandidates.filter((c) => {
      if (selectedOwnerId !== "ALL") {
        const matchesOwner =
          c.ownerId === selectedOwnerId ||
          (ownerNorm && normalizeStr(c.ownerName) === ownerNorm);
        if (!matchesOwner) return false;
      }
      if (selectedPropertyId !== "ALL") {
        const matchesProp =
          c.propertyId === selectedPropertyId ||
          (propNorm && normalizeStr(c.propertyName) === propNorm);
        if (!matchesProp) return false;
      }
      return true;
    });
  }, [allCandidates, owners, properties, selectedOwnerId, selectedPropertyId]);

  // Strictly unpaid tenants for the current month (paid tenants are excluded)
  const unpaidTenants = useMemo(
    () => scopedCandidates.filter((c) => !c.hasPaidCurrentMonth),
    [scopedCandidates]
  );

  const alreadyPaidCount = useMemo(
    () => scopedCandidates.filter((c) => c.hasPaidCurrentMonth).length,
    [scopedCandidates]
  );

  // Sync selectedKeys whenever unpaidTenants changes (select all unpaid by default)
  useEffect(() => {
    setSelectedKeys(new Set(unpaidTenants.map((t) => t.key)));
    setPreviewIndex(0);
  }, [unpaidTenants]);

  const tenantsToGenerate = useMemo(
    () => unpaidTenants.filter((t) => selectedKeys.has(t.key)),
    [unpaidTenants, selectedKeys]
  );

  useEffect(() => {
    if (previewIndex >= tenantsToGenerate.length) {
      setPreviewIndex(Math.max(0, tenantsToGenerate.length - 1));
    }
  }, [tenantsToGenerate.length, previewIndex]);

  const toggleTenantSelection = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleAllTenants = () => {
    if (selectedKeys.size === unpaidTenants.length) {
      setSelectedKeys(new Set());
    } else {
      setSelectedKeys(new Set(unpaidTenants.map((t) => t.key)));
    }
  };

  const handleSignatureFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      alert("Veuillez sélectionner une image valide (PNG, JPG, WEBP).");
      e.target.value = "";
      return;
    }

    setIsProcessingSignature(true);
    try {
      const cleanedPngDataUrl = await processUploadedSignatureImage(file);
      setCustomSignatureImage(cleanedPngDataUrl);
      setUseElectronicSignature(true);
      try {
        localStorage.setItem(CUSTOM_SIGNATURE_STORAGE_KEY, cleanedPngDataUrl);
      } catch {
        // Ignore quota exceeded
      }
    } catch (err) {
      console.error("Erreur traitement image de signature:", err);
      alert("Impossible de traiter cette image de signature. Essayez un fichier PNG ou JPG.");
    } finally {
      setIsProcessingSignature(false);
      e.target.value = "";
    }
  };

  const handleRemoveCustomSignature = () => {
    setCustomSignatureImage(null);
    try {
      localStorage.removeItem(CUSTOM_SIGNATURE_STORAGE_KEY);
    } catch {}
  };

  const buildCombinedLettersHtml = (list: ReminderTenantItem[]): string => {
    const ymCode = `${currentYear}${String(currentMonth1Based).padStart(2, "0")}`;
    return list
      .map((tenant, index) =>
        buildOfficialLetterHtml(tenant, companyInfo, {
          currentPeriodLabel,
          deadlineLabel,
          todayDateFormatted,
          signedAtFormatted,
          signerName,
          includeElectronicSignature: useElectronicSignature,
          customSignatureImage,
          refCode: `AVIS-${ymCode}-${String(index + 1).padStart(3, "0")}`,
          isLastPage: index === list.length - 1,
        })
      )
      .join("\n");
  };

  const handleDownloadPdf = async (subset?: ReminderTenantItem[]) => {
    const targetList = subset || tenantsToGenerate;
    if (targetList.length === 0) return;

    setIsGeneratingPdf(true);
    try {
      const html2pdf = (await import("html2pdf.js" as any)).default;
      const container = document.createElement("div");
      container.style.background = "#ffffff";
      container.style.width = "794px";
      container.innerHTML = buildCombinedLettersHtml(targetList);

      const propObj = properties.find((p) => p.id === selectedPropertyId);
      const ownerObj = owners.find((o) => o.id === selectedOwnerId);
      const scopeSlug =
        targetList.length === 1
          ? targetList[0].fullName
          : propObj?.name || ownerObj?.name || "Tous_Les_Biens";
      const safeSlug = scopeSlug
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-zA-Z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
      const safePeriod = `${currentMonthName}_${currentYear}`
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");

      const opt = {
        margin: 0,
        filename: `Rappel_Loyer_${safePeriod}_${safeSlug}.pdf`,
        image: { type: "jpeg", quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true, letterRendering: true, windowWidth: 794 },
        jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
        pagebreak: { mode: ["css", "legacy"] },
      };

      await html2pdf().set(opt).from(container).save();

      if (onGenerated) {
        onGenerated(
          `PDF officiel généré avec succès pour ${targetList.length} locataire${
            targetList.length > 1 ? "s" : ""
          } (${currentPeriodLabel}).`
        );
      }
    } catch (err) {
      console.error("Erreur génération PDF rappel loyer:", err);
      alert("Une erreur est survenue lors de la génération du PDF.");
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handlePrint = (subset?: ReminderTenantItem[]) => {
    const targetList = subset || tenantsToGenerate;
    if (targetList.length === 0) return;

    const printWindow = window.open("", "_blank", "width=900,height=850");
    if (!printWindow) {
      alert(
        "Votre navigateur a bloqué la fenêtre d'impression. Veuillez autoriser les pop-ups pour imprimer."
      );
      return;
    }

    const lettersHtml = buildCombinedLettersHtml(targetList);

    printWindow.document.write(`
      <!DOCTYPE html>
      <html lang="fr">
        <head>
          <meta charset="utf-8" />
          <title>Avis de rappel de loyer — ${escapeHtml(currentPeriodLabel)}</title>
          <style>
            @page {
              size: A4 portrait;
              margin: 0;
            }
            * {
              box-sizing: border-box;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            html, body {
              margin: 0;
              padding: 0;
              background: #f1f5f9;
              font-family: 'Segoe UI', 'Helvetica Neue', Arial, sans-serif;
            }
            .reminder-page {
              margin: 0 auto 12px auto;
              box-shadow: 0 2px 12px rgba(15, 23, 42, 0.08);
            }
            @media print {
              html, body {
                background: #ffffff;
              }
              .reminder-page {
                width: 210mm !important;
                height: 295mm !important;
                margin: 0 !important;
                box-shadow: none !important;
                page-break-after: always;
                break-after: page;
              }
              .reminder-page:last-child {
                page-break-after: auto;
                break-after: auto;
              }
            }
          </style>
        </head>
        <body>
          ${lettersHtml}
          <script>
            window.onload = function() {
              setTimeout(function() {
                window.focus();
                window.print();
              }, 350);
            };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();

    if (onGenerated) {
      onGenerated(
        `Aperçu d'impression ouvert pour ${targetList.length} avis officiel${
          targetList.length > 1 ? "s" : ""
        }.`
      );
    }
  };

  const buildAcknowledgmentHtmlForSelection = (list: ReminderTenantItem[]): string => {
    const ymCode = `${currentYear}${String(currentMonth1Based).padStart(2, "0")}`;
    const ownerObj = owners.find((o) => o.id === selectedOwnerId);
    const propObj = properties.find((p) => p.id === selectedPropertyId);
    const uniqueProps = new Set(list.map((t) => normalizeStr(t.propertyName)));
    return buildAcknowledgmentListHtml(list, companyInfo, {
      currentPeriodLabel,
      deadlineLabel,
      todayDateFormatted,
      signedAtFormatted,
      signerName,
      includeElectronicSignature: useElectronicSignatureForList,
      customSignatureImage,
      ownerFilterLabel: ownerObj?.name || "Tous les propriétaires",
      propertyFilterLabel: propObj?.name || "Tous les biens",
      refCode: `AR-${ymCode}-${String(list.length).padStart(2, "0")}`,
      showPropertyPerRow: selectedPropertyId === "ALL" && uniqueProps.size > 1,
    });
  };

  const handleDownloadAcknowledgmentPdf = async () => {
    if (tenantsToGenerate.length === 0) return;

    setIsGeneratingAckPdf(true);
    try {
      const html2pdf = (await import("html2pdf.js" as any)).default;
      const container = document.createElement("div");
      container.style.background = "#ffffff";
      container.style.width = "794px";
      container.innerHTML = buildAcknowledgmentHtmlForSelection(tenantsToGenerate);

      const propObj = properties.find((p) => p.id === selectedPropertyId);
      const ownerObj = owners.find((o) => o.id === selectedOwnerId);
      const scopeSlug = propObj?.name || ownerObj?.name || "Tous_Les_Biens";
      const safeSlug = scopeSlug
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-zA-Z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
      const safePeriod = `${currentMonthName}_${currentYear}`
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");

      const opt = {
        margin: 0,
        filename: `Accuse_Reception_Loyer_${safePeriod}_${safeSlug}.pdf`,
        image: { type: "jpeg", quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true, letterRendering: true, windowWidth: 794 },
        jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
        pagebreak: { mode: ["css", "legacy"] },
      };

      await html2pdf().set(opt).from(container).save();

      if (onGenerated) {
        onGenerated(
          `Liste d'accusé de réception (PDF) générée pour ${tenantsToGenerate.length} locataire${
            tenantsToGenerate.length > 1 ? "s" : ""
          }.`
        );
      }
    } catch (err) {
      console.error("Erreur génération PDF accusé de réception:", err);
      alert("Une erreur est survenue lors de la génération du PDF d'accusé de réception.");
    } finally {
      setIsGeneratingAckPdf(false);
    }
  };

  const handlePrintAcknowledgmentList = () => {
    if (tenantsToGenerate.length === 0) return;

    const printWindow = window.open("", "_blank", "width=900,height=850");
    if (!printWindow) {
      alert(
        "Votre navigateur a bloqué la fenêtre d'impression. Veuillez autoriser les pop-ups pour imprimer."
      );
      return;
    }

    const ackHtml = buildAcknowledgmentHtmlForSelection(tenantsToGenerate);

    printWindow.document.write(`
      <!DOCTYPE html>
      <html lang="fr">
        <head>
          <meta charset="utf-8" />
          <title>Bordereau d'Accusé de Réception — ${escapeHtml(currentPeriodLabel)}</title>
          <style>
            @page {
              size: A4 portrait;
              margin: 0;
            }
            * {
              box-sizing: border-box;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            html, body {
              margin: 0;
              padding: 0;
              background: #f1f5f9;
              font-family: 'Segoe UI', 'Helvetica Neue', Arial, sans-serif;
            }
            .reminder-page {
              margin: 0 auto 12px auto;
              box-shadow: 0 2px 12px rgba(15, 23, 42, 0.08);
            }
            @media print {
              html, body {
                background: #ffffff;
              }
              .reminder-page {
                width: 210mm !important;
                height: 295mm !important;
                margin: 0 !important;
                box-shadow: none !important;
                page-break-after: always;
                break-after: page;
              }
              .reminder-page:last-child {
                page-break-after: auto;
                break-after: auto;
              }
            }
          </style>
        </head>
        <body>
          ${ackHtml}
          <script>
            window.onload = function() {
              setTimeout(function() {
                window.focus();
                window.print();
              }, 350);
            };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();

    if (onGenerated) {
      onGenerated(
        `Bordereau d'accusé de réception ouvert pour impression (${tenantsToGenerate.length} locataire${
          tenantsToGenerate.length > 1 ? "s" : ""
        }).`
      );
    }
  };

  if (!isOpen) return null;

  const currentPreviewTenant = tenantsToGenerate[previewIndex] || null;
  const ymCode = `${currentYear}${String(currentMonth1Based).padStart(2, "0")}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-gray-900/60 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl w-full max-w-6xl max-h-[92vh] shadow-2xl border border-app-border overflow-hidden flex flex-col">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-app-border bg-gradient-to-r from-primary/5 via-white to-blue-50/40 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-primary text-white shadow-sm">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-gray-900">
                  Avis Officiel de Rappel de Loyer (PDF &amp; Impression)
                </h2>
                <Badge variant="info" dot>
                  Échéance avant le {deadlineLabel}
                </Badge>
              </div>
              <p className="text-xs text-gray-500 mt-0.5">
                Filtrez par propriétaire, bien et période. Seuls les locataires devant régler le mois de{" "}
                <strong className="text-gray-700">{currentPeriodLabel}</strong> sont inclus (les locataires déjà à jour sont automatiquement exclus).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
            title="Fermer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Filter Bar: Propriétaire + Bien + Période */}
        <div className="px-6 py-4 bg-gray-50/80 border-b border-app-border shrink-0">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-end">
            {/* Propriétaire filter */}
            <div className="md:col-span-3">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                <User className="w-3.5 h-3.5 text-primary" />
                Propriétaire (Bailleur)
              </label>
              <select
                value={selectedOwnerId}
                onChange={(e) => setSelectedOwnerId(e.target.value)}
                className="w-full px-3 py-2.5 bg-white border border-app-border rounded-xl text-sm font-medium text-gray-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
              >
                <option value="ALL">Tous les propriétaires ({owners.length})</option>
                {owners.map((owner) => (
                  <option key={owner.id} value={owner.id}>
                    {owner.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Bien filter */}
            <div className="md:col-span-4">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                <Building2 className="w-3.5 h-3.5 text-primary" />
                Bien immobilier / Résidence
              </label>
              <select
                value={selectedPropertyId}
                onChange={(e) => setSelectedPropertyId(e.target.value)}
                className="w-full px-3 py-2.5 bg-white border border-app-border rounded-xl text-sm font-medium text-gray-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
              >
                <option value="ALL">
                  Tous les biens ({filteredProperties.length})
                </option>
                {filteredProperties.map((prop) => (
                  <option key={prop.id} value={prop.id}>
                    {prop.name}
                    {selectedOwnerId === "ALL" && prop.ownerName
                      ? ` — ${prop.ownerName}`
                      : ""}
                  </option>
                ))}
              </select>
            </div>

            {/* Période filter (Mois + Année) */}
            <div className="md:col-span-3">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                <Calendar className="w-3.5 h-3.5 text-primary" />
                Période concernée
              </label>
              <div className="grid grid-cols-5 gap-2">
                <select
                  aria-label="Mois de la période"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                  className="col-span-3 px-2.5 py-2.5 bg-white border border-app-border rounded-xl text-sm font-medium text-gray-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                >
                  {MONTH_NAMES_FR.map((monthName, idx) => (
                    <option key={monthName} value={idx}>
                      {monthName}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Année de la période"
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="col-span-2 px-2.5 py-2.5 bg-white border border-app-border rounded-xl text-sm font-medium text-gray-900 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                >
                  {availableYears.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Summary badges */}
            <div className="md:col-span-2 flex flex-col gap-1.5">
              <div className="flex items-center justify-between bg-white border border-app-border rounded-xl px-3 py-2 text-xs">
                <span className="text-gray-500 font-medium">À relancer</span>
                <span className="font-bold text-red-600 text-sm">
                  {unpaidTenants.length}
                </span>
              </div>
              <div className="flex items-center justify-between bg-emerald-50/70 border border-emerald-200 rounded-xl px-3 py-1.5 text-[11px]">
                <span className="text-emerald-700 font-medium">Déjà payés (exclus)</span>
                <span className="font-bold text-emerald-700">{alreadyPaidCount}</span>
              </div>
            </div>
          </div>

          {/* Choix Signature Électronique : Courriers + Liste (Visa Direction) + Import image */}
          <div className="mt-3 pt-3 border-t border-app-border/70 flex flex-col gap-2.5">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
              {/* Signature Courriers */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-white/80 border border-app-border/80 rounded-xl px-3 py-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-700">
                  <PenTool className="w-3.5 h-3.5 text-primary shrink-0" />
                  <span>Signature courriers :</span>
                </div>
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setUseElectronicSignature(true)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all border flex items-center gap-1 ${
                      useElectronicSignature
                        ? "bg-primary text-white border-primary shadow-2xs"
                        : "bg-white text-gray-600 border-app-border hover:bg-gray-50"
                    }`}
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    Électronique
                  </button>
                  <button
                    type="button"
                    onClick={() => setUseElectronicSignature(false)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all border ${
                      !useElectronicSignature
                        ? "bg-gray-900 text-white border-gray-900 shadow-2xs"
                        : "bg-white text-gray-600 border-app-border hover:bg-gray-50"
                    }`}
                  >
                    Manuelle
                  </button>
                </div>
              </div>

              {/* Signature Liste Accusé de Réception (Visa Direction) */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-white/80 border border-emerald-200/80 rounded-xl px-3 py-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-700">
                  <ClipboardCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>Visa Direction (Liste AR) :</span>
                </div>
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setUseElectronicSignatureForList(true)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all border flex items-center gap-1 ${
                      useElectronicSignatureForList
                        ? "bg-emerald-600 text-white border-emerald-600 shadow-2xs"
                        : "bg-white text-gray-600 border-app-border hover:bg-gray-50"
                    }`}
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    Signer électroniquement
                  </button>
                  <button
                    type="button"
                    onClick={() => setUseElectronicSignatureForList(false)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all border ${
                      !useElectronicSignatureForList
                        ? "bg-gray-900 text-white border-gray-900 shadow-2xs"
                        : "bg-white text-gray-600 border-app-border hover:bg-gray-50"
                    }`}
                  >
                    Non (manuel)
                  </button>
                </div>
              </div>
            </div>

            {(useElectronicSignature || useElectronicSignatureForList) && (
              <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-app-border rounded-xl px-3.5 py-2">
                <div className="flex items-center gap-3 min-w-0">
                  {customSignatureImage ? (
                    <>
                      <div className="h-9 px-2.5 rounded-lg border border-blue-200 bg-blue-50/40 flex items-center justify-center shrink-0">
                        <img
                          src={customSignatureImage}
                          alt="Votre signature traitée"
                          className="max-h-7 max-w-[120px] object-contain"
                        />
                      </div>
                      <div className="text-xs min-w-0">
                        <span className="font-semibold text-emerald-700 block">
                          Votre signature importée et détourée est active
                        </span>
                        <span className="text-[11px] text-gray-500">
                          Fond supprimé et tracé recadré automatiquement pour un rendu officiel.
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="text-xs text-gray-600">
                      <span className="font-semibold text-gray-800">Signature électronique par défaut active</span>
                      <span className="text-gray-400 mx-1.5">•</span>
                      <span>Vous pouvez importer la photo/image de votre propre signature (fond nettoyé automatiquement).</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <input
                    ref={signatureFileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleSignatureFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={isProcessingSignature}
                    onClick={() => signatureFileInputRef.current?.click()}
                    className="text-xs font-semibold bg-primary/10 text-primary px-3 py-1.5 rounded-lg hover:bg-primary hover:text-white transition-colors flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {isProcessingSignature ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Traitement...
                      </>
                    ) : (
                      <>
                        <Upload className="w-3.5 h-3.5" />
                        {customSignatureImage ? "Changer l'image" : "Importer ma signature"}
                      </>
                    )}
                  </button>
                  {customSignatureImage && (
                    <button
                      type="button"
                      onClick={handleRemoveCustomSignature}
                      className="text-xs font-medium text-gray-500 hover:text-red-600 hover:bg-red-50 border border-app-border px-2.5 py-1.5 rounded-lg transition-colors flex items-center gap-1"
                      title="Revenir à la signature électronique par défaut"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Par défaut
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Main Content: Split View (List of Concerned Tenants + Live Official Letter Preview) */}
        <div className="flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-0">
          {/* Left Panel: Concerned Tenants List */}
          <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-app-border flex flex-col min-h-0 bg-white">
            <div className="px-5 py-3.5 border-b border-app-border flex items-center justify-between bg-gray-50/40 shrink-0">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-primary" />
                <h3 className="text-sm font-bold text-gray-900">
                  Locataires concernés ({unpaidTenants.length})
                </h3>
              </div>
              {unpaidTenants.length > 0 && (
                <button
                  type="button"
                  onClick={toggleAllTenants}
                  className="text-xs font-semibold text-primary hover:underline flex items-center gap-1"
                >
                  {selectedKeys.size === unpaidTenants.length ? (
                    <>
                      <CheckSquare className="w-3.5 h-3.5" /> Tout désélectionner
                    </>
                  ) : (
                    <>
                      <Square className="w-3.5 h-3.5" /> Tout sélectionner
                    </>
                  )}
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-app-border">
              {isLoadingData && allCandidates.length === 0 ? (
                <div className="p-10 text-center text-gray-500 space-y-2">
                  <Loader2 className="w-6 h-6 animate-spin text-primary mx-auto" />
                  <p className="text-xs font-medium">
                    Analyse des baux et paiements de {currentPeriodLabel}...
                  </p>
                </div>
              ) : unpaidTenants.length > 0 ? (
                unpaidTenants.map((tenant) => {
                  const isChecked = selectedKeys.has(tenant.key);
                  const idxInSelected = tenantsToGenerate.findIndex(
                    (t) => t.key === tenant.key
                  );
                  const isPreviewing =
                    isChecked && idxInSelected === previewIndex;

                  return (
                    <div
                      key={tenant.key}
                      onClick={() => {
                        if (isChecked && idxInSelected >= 0) {
                          setPreviewIndex(idxInSelected);
                        }
                      }}
                      className={`p-4 flex items-start gap-3 transition-colors cursor-pointer ${
                        isPreviewing
                          ? "bg-primary/5 border-l-4 border-l-primary"
                          : "hover:bg-gray-50/80"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleTenantSelection(tenant.key)}
                        onClick={(e) => e.stopPropagation()}
                        className="mt-1 h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary cursor-pointer"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-gray-900 truncate">
                            {tenant.fullName}
                          </span>
                          <Badge variant="warning" dot className="text-[10px] shrink-0">
                            À régler
                          </Badge>
                        </div>
                        <div className="text-xs font-semibold text-primary mt-0.5 truncate">
                          {tenant.unitDisplay} • {tenant.propertyName}
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-1.5 text-[11px] text-gray-500">
                          <span className="truncate">
                            Bailleur : {tenant.ownerName}
                          </span>
                          {tenant.monthlyRent > 0 && (
                            <span className="font-bold text-gray-800 shrink-0">
                              {formatFCFA(tenant.monthlyRent)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="p-8 text-center space-y-3">
                  <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-gray-900">
                      Aucun locataire à relancer
                    </h4>
                    <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                      {alreadyPaidCount > 0
                        ? `Les ${alreadyPaidCount} locataire${
                            alreadyPaidCount > 1 ? "s" : ""
                          } de cette sélection ${
                            alreadyPaidCount > 1 ? "ont déjà réglé" : "a déjà réglé"
                          } leur loyer pour ${currentPeriodLabel}. Aucun avis de rappel n'est à générer.`
                        : "Aucun locataire actif trouvé pour ce filtre (propriétaire / bien)."}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {alreadyPaidCount > 0 && unpaidTenants.length > 0 && (
              <div className="px-4 py-2.5 bg-emerald-50/70 border-t border-emerald-200 text-[11px] text-emerald-800 flex items-center gap-2 shrink-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  <strong>{alreadyPaidCount}</strong> locataire
                  {alreadyPaidCount > 1 ? "s ont" : " a"} déjà payé{" "}
                  <strong>{currentPeriodLabel}</strong> et{" "}
                  {alreadyPaidCount > 1 ? "sont exclus" : "est exclu"} de la génération.
                </span>
              </div>
            )}
          </div>

          {/* Right Panel: Live Preview (Official Letter OR Acknowledgment List) */}
          <div className="lg:col-span-7 flex flex-col min-h-0 bg-gray-100/90">
            <div className="px-5 py-2.5 border-b border-app-border bg-white flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPreviewMode("letter")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 ${
                    previewMode === "letter"
                      ? "bg-primary/10 text-primary border border-primary/25"
                      : "text-gray-600 hover:bg-gray-100 border border-transparent"
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Courrier officiel</span>
                  {tenantsToGenerate.length > 0 && (
                    <span className="text-[10px] font-semibold bg-white/80 text-gray-700 px-1.5 py-0.2 rounded-full">
                      {previewIndex + 1}/{tenantsToGenerate.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode("acknowledgment")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 ${
                    previewMode === "acknowledgment"
                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                      : "text-gray-600 hover:bg-gray-100 border border-transparent"
                  }`}
                >
                  <ClipboardCheck className="w-3.5 h-3.5" />
                  <span>Accusé de réception ({tenantsToGenerate.length})</span>
                </button>
              </div>

              {previewMode === "acknowledgment" && tenantsToGenerate.length > 0 && (
                <button
                  type="button"
                  onClick={() => setUseElectronicSignatureForList((v) => !v)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors flex items-center gap-1.5 ${
                    useElectronicSignatureForList
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                      : "bg-white text-gray-600 border-app-border hover:bg-gray-50"
                  }`}
                  title="Activer ou désactiver la signature électronique pour le Visa de la Direction sur la liste"
                >
                  <PenTool className="w-3 h-3" />
                  {useElectronicSignatureForList
                    ? "Visa Direction : Signé électroniquement"
                    : "Signer le Visa Direction"}
                </button>
              )}

              {previewMode === "letter" && tenantsToGenerate.length > 1 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewIndex((prev) =>
                        prev > 0 ? prev - 1 : tenantsToGenerate.length - 1
                      )
                    }
                    className="p-1.5 rounded-lg border border-app-border bg-white hover:bg-gray-50 text-gray-700 transition-colors"
                    title="Locataire précédent"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewIndex((prev) =>
                        prev < tenantsToGenerate.length - 1 ? prev + 1 : 0
                      )
                    }
                    className="p-1.5 rounded-lg border border-app-border bg-white hover:bg-gray-50 text-gray-700 transition-colors"
                    title="Locataire suivant"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              {previewMode === "acknowledgment" ? (
                tenantsToGenerate.length > 0 ? (
                  <div className="bg-white rounded-xl border border-gray-200 shadow-md p-5 sm:p-6 max-w-[700px] mx-auto text-gray-900 space-y-4 text-xs">
                    {/* Preview Acknowledgment Header */}
                    <div className="flex items-start justify-between gap-3 border-b-2 border-[#1e3a8a] pb-3">
                      <div>
                        <div className="text-sm font-extrabold text-[#1e3a8a] uppercase">
                          {companyInfo.name || "GESTIMMO"}
                        </div>
                        <div className="text-[10px] text-gray-500 mt-0.5">
                          {companyInfo.address}
                          {companyInfo.phone ? ` • Tél. : ${companyInfo.phone}` : ""}
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="inline-block bg-emerald-50 border border-emerald-200 text-emerald-800 text-[9px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full">
                          Accusé de réception • Émargement
                        </span>
                        <div className="text-[10px] text-gray-500 mt-1">
                          Le {todayDateFormatted} • Réf. AR-{ymCode}-{String(tenantsToGenerate.length).padStart(2, "0")}
                        </div>
                      </div>
                    </div>

                    <div className="bg-blue-50/80 border border-blue-200 border-l-4 border-l-[#1e3a8a] rounded-lg p-3 space-y-1">
                      <div className="text-xs font-extrabold text-[#1e3a8a] uppercase">
                        Bordereau d&apos;Accusé de Réception — Rappel Loyer ({currentPeriodLabel})
                      </div>
                      <div className="text-[11px] text-gray-700 flex flex-wrap gap-x-4 gap-y-0.5">
                        <span>
                          Propriétaire :{" "}
                          <strong>
                            {owners.find((o) => o.id === selectedOwnerId)?.name ||
                              "Tous les propriétaires"}
                          </strong>
                        </span>
                        <span>
                          Bien :{" "}
                          <strong>
                            {properties.find((p) => p.id === selectedPropertyId)?.name ||
                              "Tous les biens"}
                          </strong>
                        </span>
                        <span>
                          Total :{" "}
                          <strong className="text-[#1e3a8a]">
                            {tenantsToGenerate.length} locataire
                            {tenantsToGenerate.length > 1 ? "s" : ""}
                          </strong>
                        </span>
                      </div>
                    </div>

                    <p className="text-[11px] text-gray-500 italic">
                      Chaque locataire signe en face de son nom pour attester de la réception de son avis de rappel de loyer ({currentPeriodLabel}).
                    </p>

                    <div className="border border-gray-300 rounded-lg overflow-hidden">
                      <table className="w-full border-collapse text-[11px]">
                        <thead>
                          <tr className="bg-[#1e3a8a] text-white text-[10px] uppercase">
                            <th className="py-2 px-2 text-center w-8 border-r border-blue-700">N°</th>
                            <th className="py-2 px-2.5 text-left border-r border-blue-700">Nom &amp; Prénoms</th>
                            <th className="py-2 px-2.5 text-left border-r border-blue-700">N° Appartement</th>
                            <th className="py-2 px-2.5 text-left border-r border-blue-700">Téléphone</th>
                            <th className="py-2 px-2.5 text-center w-32">Signature</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200">
                          {tenantsToGenerate.map((t, i) => (
                            <tr key={t.key} className={i % 2 === 1 ? "bg-gray-50/70" : "bg-white"}>
                              <td className="py-2.5 px-2 text-center font-bold text-gray-500 border-r border-gray-200">
                                {i + 1}
                              </td>
                              <td className="py-2.5 px-2.5 font-bold text-gray-900 border-r border-gray-200">
                                <div>{t.fullName}</div>
                                {selectedPropertyId === "ALL" && (
                                  <div className="text-[9.5px] font-normal text-gray-400">
                                    {t.propertyName}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-2.5 font-semibold text-blue-800 border-r border-gray-200">
                                {t.unitDisplay}
                              </td>
                              <td className="py-2.5 px-2.5 font-mono text-gray-700 border-r border-gray-200 whitespace-nowrap">
                                {t.phone || "—"}
                              </td>
                              <td className="py-2.5 px-2.5 align-bottom">
                                <div className="border-b border-dotted border-gray-400 h-5 w-full" />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Aperçu Bloc Agent distributeur + Visa de la Direction */}
                    {(() => {
                      const ackRefCode = `AR-${ymCode}-${String(tenantsToGenerate.length).padStart(2, "0")}`;
                      const ownerLabel =
                        owners.find((o) => o.id === selectedOwnerId)?.name ||
                        "Tous les propriétaires";
                      const propLabel =
                        properties.find((p) => p.id === selectedPropertyId)?.name ||
                        "Tous les biens";
                      const ackSigId = computeElectronicSignatureId(
                        `${ackRefCode}|${propLabel}|${ownerLabel}|${currentPeriodLabel}|${tenantsToGenerate.length}|${companyInfo.name}`
                      );

                      return (
                        <div className="pt-2 grid grid-cols-1 sm:grid-cols-12 gap-3 items-stretch">
                          <div className="sm:col-span-7 bg-gray-50 border border-gray-200 rounded-lg p-3 space-y-1.5 text-[10px] text-gray-600">
                            <div className="font-bold text-gray-900 uppercase">
                              Agent chargé de la distribution
                            </div>
                            <div>Nom &amp; Prénoms : ____________________________</div>
                            <div>Date de remise : ____ / ____ / {currentYear}</div>
                            <div className="pt-2 text-[9px] text-gray-400">
                              Signature de l&apos;agent :
                            </div>
                          </div>

                          {useElectronicSignatureForList ? (
                            <div className="sm:col-span-5 bg-gray-50 border border-blue-200 border-t-2 border-t-[#1e3a8a] rounded-lg p-2.5 text-center flex flex-col justify-between">
                              <div>
                                <span className="inline-block bg-emerald-100 text-emerald-800 border border-emerald-200 text-[8px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full">
                                  ✓ Signé électroniquement
                                </span>
                                <div className="font-bold text-gray-900 text-[10px] uppercase mt-1">
                                  Visa de la Direction
                                </div>
                                <div className="text-[9px] text-gray-500 truncate">
                                  {companyInfo.name || "GESTIMMO"}
                                </div>
                              </div>

                              <div className="my-1 flex justify-center items-center h-9">
                                {customSignatureImage ? (
                                  <img
                                    src={customSignatureImage}
                                    alt="Signature Visa Direction"
                                    className="max-h-9 max-w-[155px] object-contain"
                                  />
                                ) : (
                                  <svg
                                    xmlns="http://www.w3.org/2000/svg"
                                    viewBox="0 0 220 50"
                                    className="w-32 h-7"
                                  >
                                    <path
                                      d="M12 36 C 22 10, 34 8, 38 28 C 42 42, 52 14, 62 24 C 68 30, 74 16, 84 26 C 92 34, 102 12, 114 25 C 122 33, 134 18, 146 27 C 156 34, 168 20, 184 26 C 194 29, 202 24, 210 25"
                                      fill="none"
                                      stroke="#1e3a8a"
                                      strokeWidth="2.2"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                    />
                                    <path
                                      d="M24 41 C 68 37, 136 35, 198 38"
                                      fill="none"
                                      stroke="#1d4ed8"
                                      strokeWidth="1.2"
                                      strokeLinecap="round"
                                      opacity="0.7"
                                    />
                                  </svg>
                                )}
                              </div>

                              <div className="border-t border-dashed border-gray-300 pt-1">
                                <div className="text-[8.5px] text-gray-600 truncate">
                                  Signataire : <strong>{signerName}</strong>
                                </div>
                                <div className="text-[8px] text-gray-400 font-mono">
                                  {ackSigId} • {signedAtFormatted}
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="sm:col-span-5 bg-white border border-gray-300 rounded-lg p-2.5 text-center flex flex-col justify-between">
                              <div>
                                <div className="font-bold text-gray-900 text-[10px] uppercase">
                                  Visa de la Direction
                                </div>
                                <div className="text-[9px] text-gray-500 mt-0.5 truncate">
                                  {companyInfo.name || "GESTIMMO"}
                                </div>
                              </div>
                              <div className="h-10" />
                              <div className="border-t border-dashed border-gray-300 pt-1">
                                <div className="text-[8.5px] text-gray-400">
                                  Cachet &amp; Signature manuscrite
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                ) : (
                  <div className="h-full flex flex-col items-center justify-center text-center p-8 text-gray-400 space-y-2">
                    <ClipboardCheck className="w-8 h-8 text-gray-300" />
                    <p className="text-sm font-semibold text-gray-600">
                      Aucun locataire sélectionné
                    </p>
                    <p className="text-xs max-w-xs">
                      Sélectionnez au moins un locataire concerné pour générer la liste d&apos;accusé de réception.
                    </p>
                  </div>
                )
              ) : currentPreviewTenant ? (
                <div className="bg-white rounded-xl border border-gray-200 shadow-md p-6 sm:p-8 max-w-[680px] mx-auto text-gray-900 space-y-5 text-xs">
                  {/* Preview Header */}
                  <div className="flex items-start justify-between gap-4 border-b-2 border-[#1e3a8a] pb-4">
                    <div>
                      {companyInfo.logo ? (
                        <img
                          src={companyInfo.logo}
                          alt={companyInfo.name}
                          className="h-10 object-contain mb-1.5"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-lg bg-[#1e3a8a] text-white font-extrabold text-sm flex items-center justify-center mb-1.5">
                          {(companyInfo.name || "G").trim().slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="text-sm font-extrabold text-[#1e3a8a] uppercase">
                        {companyInfo.name || "GESTIMMO"}
                      </div>
                      <div className="text-[10px] text-gray-500 mt-0.5">
                        {companyInfo.address}
                        {companyInfo.phone ? ` • Tél. : ${companyInfo.phone}` : ""}
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="inline-block bg-blue-50 border border-blue-200 text-blue-800 text-[9px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full">
                        Avis officiel de rappel
                      </span>
                      <div className="text-[11px] font-semibold text-gray-700 mt-2">
                        Le {todayDateFormatted}
                      </div>
                      <div className="text-[10px] text-gray-400 font-mono mt-0.5">
                        Réf. : AVIS-{ymCode}-{String(previewIndex + 1).padStart(3, "0")}
                      </div>
                    </div>
                  </div>

                  {/* Preview Recipient & Property */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="bg-gray-50 border border-gray-200 rounded-lg p-3">
                      <div className="text-[9px] font-bold uppercase text-gray-400 mb-1">
                        Bien immobilier
                      </div>
                      <div className="font-bold text-gray-900">
                        {currentPreviewTenant.propertyName}
                      </div>
                      <div className="text-[11px] text-gray-600 mt-0.5">
                        Bailleur : <strong>{currentPreviewTenant.ownerName}</strong>
                      </div>
                    </div>
                    <div className="bg-gray-50 border border-gray-300 border-l-4 border-l-[#1e3a8a] rounded-lg p-3">
                      <div className="text-[9px] font-bold uppercase text-[#1e3a8a] mb-1">
                        Destinataire (Locataire)
                      </div>
                      <div className="font-extrabold text-gray-900 text-sm">
                        M. / Mme {currentPreviewTenant.fullName}
                      </div>
                      <div className="font-bold text-blue-800 mt-0.5">
                        Logement : {currentPreviewTenant.unitDisplay}
                      </div>
                    </div>
                  </div>

                  {/* Preview Subject */}
                  <div className="bg-blue-50/80 border border-blue-200 border-l-4 border-l-blue-700 rounded-lg p-3 text-blue-950">
                    <strong className="uppercase">Objet : </strong>
                    <strong>
                      Avis courtois de rappel de règlement du loyer du mois de{" "}
                      {currentPeriodLabel} — Échéance avant le {deadlineLabel}
                    </strong>
                  </div>

                  {/* Preview Body */}
                  <div className="space-y-3 text-gray-700 leading-relaxed text-justify">
                    <p>
                      Madame, Monsieur <strong>{currentPreviewTenant.fullName}</strong>,
                    </p>
                    <p>
                      Par la présente, nous avons l&apos;honneur de vous rappeler avec courtoisie que l&apos;échéance de règlement de votre loyer au titre du mois de{" "}
                      <strong>{currentPeriodLabel}</strong>, concernant le logement{" "}
                      <strong>{currentPreviewTenant.unitDisplay}</strong> sis à{" "}
                      <strong>{currentPreviewTenant.propertyName}</strong>, est fixée{" "}
                      <strong>avant le {deadlineLabel}</strong>, conformément aux clauses de votre contrat de bail.
                    </p>

                    <div className="border border-gray-200 rounded-lg overflow-hidden">
                      <div className="bg-[#1e3a8a] text-white px-3 py-1.5 text-[10px] font-bold uppercase flex justify-between">
                        <span>Récapitulatif</span>
                        <span>Détails</span>
                      </div>
                      <div className="divide-y divide-gray-100 text-[11px]">
                        <div className="px-3 py-1.5 flex justify-between">
                          <span className="text-gray-500">Locataire</span>
                          <span className="font-bold text-gray-900">
                            {currentPreviewTenant.fullName}
                          </span>
                        </div>
                        <div className="px-3 py-1.5 flex justify-between bg-gray-50/60">
                          <span className="text-gray-500">N° Appartement / Logement</span>
                          <span className="font-bold text-blue-800">
                            {currentPreviewTenant.unitDisplay}
                          </span>
                        </div>
                        <div className="px-3 py-1.5 flex justify-between">
                          <span className="text-gray-500">Date limite</span>
                          <span className="font-extrabold text-red-700">
                            Avant le {deadlineLabel}
                          </span>
                        </div>
                        {currentPreviewTenant.monthlyRent > 0 && (
                          <div className="px-3 py-2 flex justify-between bg-blue-50/70">
                            <span className="font-bold text-[#1e3a8a]">
                              Montant du loyer mensuel
                            </span>
                            <span className="font-extrabold text-[#1e3a8a]">
                              {formatFCFA(currentPreviewTenant.monthlyRent)}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    <p>
                      Nous vous invitons aimablement à bien vouloir prendre toutes les dispositions nécessaires afin d&apos;effectuer votre règlement dans le délai susmentionné. Si toutefois votre paiement avait déjà été effectué entre-temps, nous vous prions de ne pas tenir compte du présent avis.
                    </p>
                    <p>
                      En vous remerciant par avance pour votre ponctualité et votre aimable collaboration, nous vous prions d&apos;agréer, Madame, Monsieur{" "}
                      <strong>{currentPreviewTenant.fullName}</strong>, l&apos;expression de nos salutations distinguées.
                    </p>
                  </div>

                  {/* Preview QR Code + Signature Électronique */}
                  {(() => {
                    const previewRefCode = `AVIS-${ymCode}-${String(previewIndex + 1).padStart(3, "0")}`;
                    const previewQrUrl = generateReminderQrDataUrl(
                      {
                        reminderRef: previewRefCode,
                        propertyName: currentPreviewTenant.propertyName,
                        propertyAddress: currentPreviewTenant.propertyAddress,
                        ownerName: currentPreviewTenant.ownerName,
                        unitDisplay: currentPreviewTenant.unitDisplay,
                        tenantName: currentPreviewTenant.fullName,
                        tenantPhone: currentPreviewTenant.phone,
                        periodDue: `${currentPeriodLabel} (avant le ${deadlineLabel})`,
                        lastPaymentRef: currentPreviewTenant.lastPaymentRef,
                        lastPaymentAmount: currentPreviewTenant.lastPaymentAmount,
                        lastPaymentPeriod: currentPreviewTenant.lastPaymentPeriod,
                        lastPaymentDate: currentPreviewTenant.lastPaymentDate,
                      },
                      140
                    );
                    const previewSigId = computeElectronicSignatureId(
                      `${previewRefCode}|${currentPreviewTenant.fullName}|${currentPreviewTenant.propertyName}|${currentPreviewTenant.unitDisplay}|${currentPeriodLabel}|${companyInfo.name}`
                    );
                    const hasLastPay = Boolean(
                      currentPreviewTenant.lastPaymentRef &&
                        currentPreviewTenant.lastPaymentRef !== "Aucun"
                    );

                    return (
                      <div className="pt-3 grid grid-cols-1 sm:grid-cols-12 gap-3 items-stretch">
                        {/* Preview QR Box */}
                        <div className="sm:col-span-7 bg-gray-50 border border-gray-200 rounded-lg p-3 flex items-center gap-3">
                          {previewQrUrl && (
                            <div className="bg-white border border-gray-200 rounded-md p-1 shrink-0">
                              <img
                                src={previewQrUrl}
                                alt="Code QR Avis de Rappel"
                                className="w-20 h-20 object-contain [image-rendering:pixelated]"
                              />
                            </div>
                          )}
                          <div className="min-w-0 space-y-1 text-[10px]">
                            <div className="font-extrabold text-[#1e3a8a] uppercase tracking-wider text-[9px]">
                              Code QR d&apos;Authentification
                            </div>
                            <div className="text-gray-600">
                              Dernier loyer payé :{" "}
                              <strong className="text-gray-900">
                                {hasLastPay
                                  ? currentPreviewTenant.lastPaymentRef
                                  : "Aucun enregistré"}
                              </strong>
                            </div>
                            {hasLastPay && (
                              <div className="text-gray-600">
                                Montant :{" "}
                                <strong className="text-emerald-700">
                                  {formatFCFA(currentPreviewTenant.lastPaymentAmount)}
                                </strong>
                                {currentPreviewTenant.lastPaymentPeriod
                                  ? ` (${currentPreviewTenant.lastPaymentPeriod})`
                                  : ""}
                              </div>
                            )}
                            <p className="text-[9px] text-gray-400 leading-snug">
                              Contient les infos du bien, du locataire, la réf. et le montant du dernier loyer payé.
                            </p>
                          </div>
                        </div>

                        {/* Preview Electronic Signature OR Manual Signature Box */}
                        {useElectronicSignature ? (
                          <div className="sm:col-span-5 bg-gray-50 border border-blue-200 border-t-2 border-t-[#1e3a8a] rounded-lg p-2.5 text-center flex flex-col justify-between">
                            <div>
                              <span className="inline-block bg-emerald-100 text-emerald-800 border border-emerald-200 text-[8px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full">
                                ✓ Signé électroniquement
                              </span>
                              <div className="font-bold text-gray-900 text-[10px] mt-1">
                                La Direction / L&apos;Agence Gestionnaire
                              </div>
                              <div className="text-[9px] text-gray-500 truncate">
                                Pour le compte de {currentPreviewTenant.ownerName}
                              </div>
                            </div>

                            <div className="my-1 flex justify-center items-center h-9">
                              {customSignatureImage ? (
                                <img
                                  src={customSignatureImage}
                                  alt="Signature électronique importée"
                                  className="max-h-9 max-w-[160px] object-contain"
                                />
                              ) : (
                                <svg
                                  xmlns="http://www.w3.org/2000/svg"
                                  viewBox="0 0 220 50"
                                  className="w-32 h-7"
                                >
                                  <path
                                    d="M12 36 C 22 10, 34 8, 38 28 C 42 42, 52 14, 62 24 C 68 30, 74 16, 84 26 C 92 34, 102 12, 114 25 C 122 33, 134 18, 146 27 C 156 34, 168 20, 184 26 C 194 29, 202 24, 210 25"
                                    fill="none"
                                    stroke="#1e3a8a"
                                    strokeWidth="2.2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                  <path
                                    d="M24 41 C 68 37, 136 35, 198 38"
                                    fill="none"
                                    stroke="#1d4ed8"
                                    strokeWidth="1.2"
                                    strokeLinecap="round"
                                    opacity="0.7"
                                  />
                                </svg>
                              )}
                            </div>

                            <div className="border-t border-dashed border-gray-300 pt-1">
                              <div className="font-bold text-[#1e3a8a] text-[9.5px] uppercase">
                                {companyInfo.name || "GESTIMMO"}
                              </div>
                              <div className="text-[8.5px] text-gray-600 truncate">
                                Signataire : <strong>{signerName}</strong>
                              </div>
                              <div className="text-[8px] text-gray-400 font-mono">
                                {previewSigId} • {signedAtFormatted}
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="sm:col-span-5 bg-white border border-gray-300 rounded-lg p-2.5 text-center flex flex-col justify-between">
                            <div>
                              <div className="font-bold text-gray-900 text-[10px]">
                                La Direction / L&apos;Agence Gestionnaire
                              </div>
                              <div className="text-[9px] text-gray-500 truncate mt-0.5">
                                Pour le compte de {currentPreviewTenant.ownerName}
                              </div>
                            </div>
                            <div className="h-10" />
                            <div className="border-t border-dashed border-gray-300 pt-1">
                              <div className="font-bold text-[#1e3a8a] text-[9.5px] uppercase">
                                {companyInfo.name || "GESTIMMO"}
                              </div>
                              <div className="text-[8.5px] text-gray-400">
                                Signature manuscrite &amp; Cachet officiel
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center p-8 text-gray-400 space-y-2">
                  <Filter className="w-8 h-8 text-gray-300" />
                  <p className="text-sm font-semibold text-gray-600">
                    Aucun aperçu disponible
                  </p>
                  <p className="text-xs max-w-xs">
                    Sélectionnez au moins un locataire concerné pour prévisualiser, télécharger en PDF ou imprimer son avis officiel de rappel.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-app-border bg-white flex flex-col xl:flex-row xl:items-center justify-between gap-3 shrink-0">
          {/* Groupe Liste Accusé de Réception (Imprimer + PDF) */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1.5 mr-1">
              <ClipboardCheck className="w-4 h-4 text-emerald-600" />
              Accusé de réception :
            </span>
            <button
              type="button"
              onClick={handlePrintAcknowledgmentList}
              disabled={tenantsToGenerate.length === 0 || isGeneratingPdf || isGeneratingAckPdf}
              className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-3 py-2 rounded-lg text-xs font-semibold hover:bg-emerald-100 transition-colors flex items-center gap-1.5 shadow-2xs disabled:opacity-50 disabled:cursor-not-allowed"
              title="Imprimer la liste d'émargement (accusé de réception) à faire signer aux locataires"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimer la liste ({tenantsToGenerate.length})
            </button>
            <button
              type="button"
              onClick={handleDownloadAcknowledgmentPdf}
              disabled={tenantsToGenerate.length === 0 || isGeneratingPdf || isGeneratingAckPdf}
              className="bg-emerald-600 text-white px-3 py-2 rounded-lg text-xs font-semibold hover:bg-emerald-700 transition-colors flex items-center gap-1.5 shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
              title="Télécharger la liste d'accusé de réception au format PDF"
            >
              {isGeneratingAckPdf ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  PDF...
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  Liste PDF
                </>
              )}
            </button>
          </div>

          {/* Groupe Courriers officiels + Fermer */}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="bg-white border border-app-border text-gray-700 px-3.5 py-2 rounded-lg text-xs font-medium hover:bg-gray-50 transition-colors"
            >
              Fermer
            </button>

            <button
              type="button"
              onClick={() => handlePrint()}
              disabled={tenantsToGenerate.length === 0 || isGeneratingPdf || isGeneratingAckPdf}
              className="bg-white border border-app-border text-gray-800 px-3.5 py-2 rounded-lg text-xs font-semibold hover:bg-gray-50 transition-colors flex items-center gap-1.5 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Printer className="w-4 h-4 text-primary" />
              Imprimer courriers ({tenantsToGenerate.length})
            </button>

            <button
              type="button"
              onClick={() => handleDownloadPdf()}
              disabled={tenantsToGenerate.length === 0 || isGeneratingPdf || isGeneratingAckPdf}
              className="bg-primary text-white px-4 py-2 rounded-lg text-xs font-semibold hover:bg-primary/90 transition-colors flex items-center gap-1.5 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isGeneratingPdf ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Génération du PDF...
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  Courriers en PDF ({tenantsToGenerate.length})
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
