-- Migration SQL : Intégration Paiement en Ligne GeniusPay (Multi-agences)
-- Exécutez ce script une seule fois dans Supabase → SQL Editor.

-- 1. Table de configuration GeniusPay par agence
CREATE TABLE IF NOT EXISTS public.agency_payment_configs (
  company_id UUID PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'GENIUSPAY',
  enabled BOOLEAN NOT NULL DEFAULT true,
  environment TEXT NOT NULL DEFAULT 'sandbox' CHECK (environment IN ('sandbox', 'production')),
  base_url TEXT NOT NULL DEFAULT 'https://geniuspay.ci/api/v1',
  api_key TEXT NOT NULL DEFAULT '',
  api_secret TEXT NOT NULL DEFAULT '',
  webhook_secret TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Sécurité RLS : accès uniquement via la clé Service Role côté serveur (Next.js API Routes)
ALTER TABLE public.agency_payment_configs ENABLE ROW LEVEL SECURITY;

-- 2. Colonnes de traçabilité paiement en ligne sur la table payments
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS provider TEXT,
  ADD COLUMN IF NOT EXISTS external_reference TEXT,
  ADD COLUMN IF NOT EXISTS checkout_url TEXT,
  ADD COLUMN IF NOT EXISTS phone_number TEXT,
  ADD COLUMN IF NOT EXISTS webhook_event_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS payments_external_reference_unique_idx
  ON public.payments (external_reference)
  WHERE external_reference IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS payments_webhook_event_id_unique_idx
  ON public.payments (webhook_event_id)
  WHERE webhook_event_id IS NOT NULL;

-- 3. Mise à jour automatique des configurations existantes vers la nouvelle Base URL officielle
ALTER TABLE public.agency_payment_configs
  ALTER COLUMN base_url SET DEFAULT 'https://geniuspay.ci/api/v1';

UPDATE public.agency_payment_configs
SET base_url = replace(base_url, 'https://pay.genius.ci', 'https://geniuspay.ci'),
    updated_at = now()
WHERE base_url LIKE '%pay.genius.ci%';
