-- ============================================================================
-- INVO GEN — Phase 1: Revised PostgreSQL Schema & Row Level Security (RLS)
-- Migrated 1:1 from Firebase Firestore collections (firebase-blueprint.json &
-- firestore.rules) with:
--   • Composite foreign keys enforcing DB-level cross-table ownership
--   • Automatic Supabase Auth user/profile/settings provisioning trigger
--   • Strict ON DELETE integrity + clean leaf-to-root account deletion
--   • Financial consistency triggers & constraints
--   • Idempotent triggers, policies, indexes, and realtime publication
-- ============================================================================

-- 1. UTILITY & INTEGRITY TRIGGER FUNCTIONS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_immutable_owner_and_created_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    RAISE EXCEPTION 'owner_id is immutable after creation';
  END IF;
  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'created_at is immutable after creation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_user_immutable_fields()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'users.id is immutable';
  END IF;
  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'users.created_at is immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_invoice_guards()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status = 'Cancelled' THEN
    RAISE EXCEPTION 'Cancelled invoices cannot be modified';
  END IF;
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    RAISE EXCEPTION 'owner_id is immutable after creation';
  END IF;
  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'created_at is immutable after creation';
  END IF;
  IF OLD.amount_paid > 0 THEN
    IF NEW.client_id IS DISTINCT FROM OLD.client_id THEN
      RAISE EXCEPTION 'client_id cannot be changed on an invoice with recorded payments';
    END IF;
    IF NEW.currency IS DISTINCT FROM OLD.currency THEN
      RAISE EXCEPTION 'currency cannot be changed on an invoice with recorded payments';
    END IF;
    IF NEW.document_type IS DISTINCT FROM OLD.document_type THEN
      RAISE EXCEPTION 'document_type cannot be changed on an invoice with recorded payments';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_invoice_item_immutable_fields()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    RAISE EXCEPTION 'owner_id is immutable after creation';
  END IF;
  IF NEW.invoice_id IS DISTINCT FROM OLD.invoice_id THEN
    RAISE EXCEPTION 'invoice_id is immutable after creation';
  END IF;
  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'created_at is immutable after creation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_invoice_item_parent_not_cancelled()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_invoice_id text;
  v_status text;
BEGIN
  IF current_setting('invo_gen.deleting_user', true) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  v_invoice_id := COALESCE(NEW.invoice_id, OLD.invoice_id);
  SELECT i.status INTO v_status
  FROM public.invoices i
  WHERE i.id = v_invoice_id;

  IF v_status = 'Cancelled' THEN
    RAISE EXCEPTION 'Line items of a Cancelled invoice cannot be modified or deleted';
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_payment_consistency()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_inv public.invoices%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
      RAISE EXCEPTION 'owner_id is immutable after creation';
    END IF;
    IF NEW.client_id IS DISTINCT FROM OLD.client_id THEN
      RAISE EXCEPTION 'client_id is immutable after creation';
    END IF;
    IF NEW.invoice_id IS DISTINCT FROM OLD.invoice_id THEN
      RAISE EXCEPTION 'invoice_id is immutable after creation';
    END IF;
    IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'created_at is immutable after creation';
    END IF;
  END IF;

  IF NEW.invoice_id IS NOT NULL THEN
    SELECT * INTO v_inv
    FROM public.invoices i
    WHERE i.id = NEW.invoice_id AND i.owner_id = NEW.owner_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Referenced invoice does not exist for this owner';
    END IF;
    IF v_inv.document_type <> 'invoice' THEN
      RAISE EXCEPTION 'Payments cannot be recorded against a quote';
    END IF;
    IF v_inv.client_id <> NEW.client_id THEN
      RAISE EXCEPTION 'Payment client_id must match invoice client_id';
    END IF;
    IF v_inv.currency <> NEW.currency THEN
      RAISE EXCEPTION 'Payment currency must match invoice currency';
    END IF;
    IF TG_OP = 'INSERT' AND v_inv.status IN ('Draft', 'Cancelled') THEN
      RAISE EXCEPTION 'Cannot record payment on a % invoice', v_inv.status;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 2. TABLES (1:1 WITH FIRESTORE COLLECTIONS + COMPOSITE OWNERSHIP FKs)
-- ----------------------------------------------------------------------------

-- /users/{userId}
CREATE TABLE IF NOT EXISTS public.users (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  firebase_uid text UNIQUE CHECK (firebase_uid IS NULL OR firebase_uid ~ '^[a-zA-Z0-9_-]{1,128}$'),
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 120),
  email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 200),
  photo_url text NOT NULL DEFAULT '' CHECK (char_length(photo_url) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- /business_profiles/{userId}
CREATE TABLE IF NOT EXISTS public.business_profiles (
  owner_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  business_name text NOT NULL CHECK (char_length(business_name) BETWEEN 1 AND 160),
  logo_data_url text NOT NULL DEFAULT '' CHECK (char_length(logo_data_url) <= 200000),
  email text NOT NULL DEFAULT '' CHECK (char_length(email) <= 200),
  phone text NOT NULL DEFAULT '' CHECK (char_length(phone) <= 40),
  address text NOT NULL DEFAULT '' CHECK (char_length(address) <= 400),
  website text NOT NULL DEFAULT '' CHECK (char_length(website) <= 200),
  country text NOT NULL DEFAULT '' CHECK (char_length(country) <= 80),
  tax_number text NOT NULL DEFAULT '' CHECK (char_length(tax_number) <= 80),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- /application_settings/{userId}
CREATE TABLE IF NOT EXISTS public.application_settings (
  owner_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  invoice_prefix text NOT NULL DEFAULT 'INV' CHECK (char_length(invoice_prefix) BETWEEN 1 AND 16),
  next_invoice_number integer NOT NULL DEFAULT 1001 CHECK (next_invoice_number >= 1),
  quote_prefix text NOT NULL DEFAULT 'QT' CHECK (char_length(quote_prefix) BETWEEN 1 AND 16),
  next_quote_number integer NOT NULL DEFAULT 1001 CHECK (next_quote_number >= 1),
  default_currency text NOT NULL DEFAULT 'INR' CHECK (default_currency ~ '^[A-Z]{3}$'),
  default_tax_enabled boolean NOT NULL DEFAULT false,
  default_tax_label text NOT NULL DEFAULT 'GST' CHECK (char_length(default_tax_label) <= 40),
  default_tax_rate numeric(6,3) NOT NULL DEFAULT 18 CHECK (default_tax_rate >= 0 AND default_tax_rate <= 100),
  tax_mode text NOT NULL DEFAULT 'exclusive' CHECK (tax_mode IN ('exclusive', 'inclusive')),
  default_payment_terms text NOT NULL DEFAULT 'Net 15' CHECK (char_length(default_payment_terms) <= 160),
  default_notes text NOT NULL DEFAULT 'Thank you for your business.' CHECK (char_length(default_notes) <= 2000),
  default_payment_instructions text NOT NULL DEFAULT '' CHECK (char_length(default_payment_instructions) <= 1000),
  bank_details text NOT NULL DEFAULT '' CHECK (char_length(bank_details) <= 1000),
  upi_enabled boolean NOT NULL DEFAULT false,
  upi_id text NOT NULL DEFAULT '' CHECK (char_length(upi_id) <= 120),
  upi_payee_name text NOT NULL DEFAULT '' CHECK (char_length(upi_payee_name) <= 120),
  upi_qr_mode text NOT NULL DEFAULT 'dynamic' CHECK (upi_qr_mode IN ('dynamic', 'static')),
  upi_static_qr_data_url text NOT NULL DEFAULT '' CHECK (char_length(upi_static_qr_data_url) <= 200000),
  upi_instructions text NOT NULL DEFAULT '' CHECK (char_length(upi_instructions) <= 300),
  payment_link text NOT NULL DEFAULT '' CHECK (char_length(payment_link) <= 300),
  default_template text NOT NULL DEFAULT 'minimal-editorial' CHECK (default_template IN ('bold-statement', 'minimal-editorial', 'modern-card', 'creative-agency')),
  default_accent_color text NOT NULL DEFAULT '' CHECK (char_length(default_accent_color) <= 16),
  default_color_theme jsonb,
  custom_themes jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(custom_themes) = 'array' AND jsonb_array_length(custom_themes) <= 12),
  theme text NOT NULL DEFAULT 'light' CHECK (theme IN ('dark', 'light')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- /clients/{clientId}
CREATE TABLE IF NOT EXISTS public.clients (
  id text PRIMARY KEY CHECK (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 160),
  company text NOT NULL DEFAULT '' CHECK (char_length(company) <= 160),
  email text NOT NULL DEFAULT '' CHECK (char_length(email) <= 200),
  phone text NOT NULL DEFAULT '' CHECK (char_length(phone) <= 40),
  billing_address text NOT NULL DEFAULT '' CHECK (char_length(billing_address) <= 400),
  country text NOT NULL DEFAULT '' CHECK (char_length(country) <= 80),
  tax_number text NOT NULL DEFAULT '' CHECK (char_length(tax_number) <= 80),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT clients_id_owner_uidx UNIQUE (id, owner_id)
);

-- /projects/{projectId}
CREATE TABLE IF NOT EXISTS public.projects (
  id text PRIMARY KEY CHECK (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  client_id text NOT NULL,
  client_name text NOT NULL DEFAULT '' CHECK (char_length(client_name) <= 160),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 180),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  category text NOT NULL DEFAULT '' CHECK (char_length(category) <= 80),
  amount numeric(14,4) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  currency text NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
  status text NOT NULL CHECK (status IN ('Not Started', 'In Progress', 'Completed', 'Sent', 'Paid', 'Pending', 'Ghosted', 'On Hold', 'Cancelled')),
  start_date text NOT NULL DEFAULT '' CHECK (char_length(start_date) <= 20),
  deadline text NOT NULL DEFAULT '' CHECK (char_length(deadline) <= 20),
  delivery_date text NOT NULL DEFAULT '' CHECK (char_length(delivery_date) <= 20),
  payment_terms text NOT NULL DEFAULT '' CHECK (char_length(payment_terms) <= 160),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT projects_id_owner_uidx UNIQUE (id, owner_id),
  CONSTRAINT projects_client_owner_fk
    FOREIGN KEY (client_id, owner_id) REFERENCES public.clients (id, owner_id) ON DELETE RESTRICT
);

-- /invoices/{invoiceId}
CREATE TABLE IF NOT EXISTS public.invoices (
  id text PRIMARY KEY CHECK (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  client_id text NOT NULL,
  project_id text,
  document_type text NOT NULL DEFAULT 'invoice' CHECK (document_type IN ('invoice', 'quote')),
  invoice_number text NOT NULL CHECK (char_length(invoice_number) BETWEEN 1 AND 40),
  template_id text NOT NULL DEFAULT 'minimal-editorial' CHECK (template_id IN ('bold-statement', 'minimal-editorial', 'modern-card', 'creative-agency')),
  accent_color text NOT NULL DEFAULT '' CHECK (char_length(accent_color) <= 16),
  color_theme jsonb,
  status text NOT NULL CHECK (status IN ('Draft', 'Sent', 'Viewed', 'Partially Paid', 'Paid', 'Overdue', 'Cancelled', 'Accepted', 'Declined', 'Expired')),
  issue_date text NOT NULL CHECK (char_length(issue_date) <= 20),
  due_date text NOT NULL CHECK (char_length(due_date) <= 20),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  payment_terms text NOT NULL DEFAULT '' CHECK (char_length(payment_terms) <= 160),
  reference_number text NOT NULL DEFAULT '' CHECK (char_length(reference_number) <= 80),
  tax_enabled boolean NOT NULL DEFAULT false,
  tax_label text NOT NULL DEFAULT '' CHECK (char_length(tax_label) <= 40),
  tax_mode text NOT NULL DEFAULT 'exclusive' CHECK (tax_mode IN ('exclusive', 'inclusive')),
  discount_type text NOT NULL DEFAULT 'fixed' CHECK (discount_type IN ('percentage', 'fixed')),
  discount_value numeric(14,4) NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  invoice_tax_rate numeric(6,3) NOT NULL DEFAULT 0 CHECK (invoice_tax_rate >= 0 AND invoice_tax_rate <= 100),
  additional_charges numeric(14,4) NOT NULL DEFAULT 0 CHECK (additional_charges >= 0),
  subtotal numeric(14,4) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  total_discounts numeric(14,4) NOT NULL DEFAULT 0 CHECK (total_discounts >= 0),
  total_taxes numeric(14,4) NOT NULL DEFAULT 0 CHECK (total_taxes >= 0),
  grand_total numeric(14,4) NOT NULL DEFAULT 0 CHECK (grand_total >= 0),
  amount_paid numeric(14,4) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  outstanding_balance numeric(14,4) NOT NULL DEFAULT 0 CHECK (outstanding_balance >= 0),
  payment_instructions text NOT NULL DEFAULT '' CHECK (char_length(payment_instructions) <= 1000),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  terms text NOT NULL DEFAULT '' CHECK (char_length(terms) <= 2000),
  signature_name text NOT NULL DEFAULT '' CHECK (char_length(signature_name) <= 120),
  custom_fields jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(custom_fields) = 'array' AND jsonb_array_length(custom_fields) <= 10),
  upi_snapshot jsonb,
  business_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  client_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT invoices_id_owner_uidx UNIQUE (id, owner_id),
  CONSTRAINT invoices_amount_paid_le_total_chk CHECK (amount_paid <= grand_total + 0.02),
  CONSTRAINT invoices_outstanding_balance_chk CHECK (outstanding_balance <= grand_total + 0.02),
  CONSTRAINT invoices_client_owner_fk
    FOREIGN KEY (client_id, owner_id) REFERENCES public.clients (id, owner_id) ON DELETE RESTRICT,
  CONSTRAINT invoices_project_owner_fk
    FOREIGN KEY (project_id, owner_id) REFERENCES public.projects (id, owner_id) ON DELETE SET NULL (project_id)
);

-- /invoices/{invoiceId}/items/{itemId}
CREATE TABLE IF NOT EXISTS public.invoice_items (
  id text PRIMARY KEY CHECK (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  invoice_id text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  description text NOT NULL CHECK (char_length(description) BETWEEN 1 AND 400),
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  unit text NOT NULL DEFAULT '' CHECK (char_length(unit) <= 40),
  unit_price numeric(14,4) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  discount_type text NOT NULL DEFAULT 'fixed' CHECK (discount_type IN ('percentage', 'fixed')),
  discount_value numeric(14,4) NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  tax_rate numeric(6,3) NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate <= 100),
  line_total numeric(14,4) NOT NULL DEFAULT 0 CHECK (line_total >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT invoice_items_invoice_owner_fk
    FOREIGN KEY (invoice_id, owner_id) REFERENCES public.invoices (id, owner_id) ON DELETE CASCADE
);

-- /payments/{paymentId}
CREATE TABLE IF NOT EXISTS public.payments (
  id text PRIMARY KEY CHECK (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  receipt_number text NOT NULL DEFAULT '' CHECK (char_length(receipt_number) <= 40),
  invoice_id text,
  invoice_number text NOT NULL DEFAULT '' CHECK (char_length(invoice_number) <= 40),
  client_id text NOT NULL,
  client_name text NOT NULL DEFAULT '' CHECK (char_length(client_name) <= 160),
  amount numeric(14,4) NOT NULL CHECK (amount > 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  payment_date text NOT NULL CHECK (char_length(payment_date) <= 20),
  method text NOT NULL CHECK (method IN ('Bank Transfer', 'UPI', 'Cash', 'PayPal', 'Stripe', 'Wise', 'Other')),
  reference_number text NOT NULL DEFAULT '' CHECK (char_length(reference_number) <= 120),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payments_id_owner_uidx UNIQUE (id, owner_id),
  CONSTRAINT payments_client_owner_fk
    FOREIGN KEY (client_id, owner_id) REFERENCES public.clients (id, owner_id) ON DELETE RESTRICT,
  CONSTRAINT payments_invoice_owner_fk
    FOREIGN KEY (invoice_id, owner_id) REFERENCES public.invoices (id, owner_id) ON DELETE RESTRICT
);

-- /transactions/{transactionId}
CREATE TABLE IF NOT EXISTS public.transactions (
  id text PRIMARY KEY CHECK (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  date text NOT NULL CHECK (char_length(date) <= 20),
  description text NOT NULL CHECK (char_length(description) BETWEEN 1 AND 300),
  client_id text,
  client_name text NOT NULL DEFAULT '' CHECK (char_length(client_name) <= 160),
  invoice_id text,
  invoice_number text NOT NULL DEFAULT '' CHECK (char_length(invoice_number) <= 40),
  payment_id text,
  type text NOT NULL CHECK (type IN ('Income', 'Refund', 'Adjustment', 'Manual Entry')),
  amount numeric(14,4) NOT NULL,
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  method text NOT NULL CHECK (method IN ('Bank Transfer', 'UPI', 'Cash', 'PayPal', 'Stripe', 'Wise', 'Other')),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT transactions_client_owner_fk
    FOREIGN KEY (client_id, owner_id) REFERENCES public.clients (id, owner_id) ON DELETE SET NULL (client_id),
  CONSTRAINT transactions_invoice_owner_fk
    FOREIGN KEY (invoice_id, owner_id) REFERENCES public.invoices (id, owner_id) ON DELETE SET NULL (invoice_id),
  CONSTRAINT transactions_payment_owner_fk
    FOREIGN KEY (payment_id, owner_id) REFERENCES public.payments (id, owner_id) ON DELETE RESTRICT
);

-- /notifications/{notificationId}
CREATE TABLE IF NOT EXISTS public.notifications (
  id text PRIMARY KEY CHECK (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  message text NOT NULL DEFAULT '' CHECK (char_length(message) <= 400),
  type text NOT NULL CHECK (type IN ('info', 'success', 'warning', 'error')),
  "read" boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- /activity_logs/{logId}
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id text PRIMARY KEY CHECK (id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (char_length(action) BETWEEN 1 AND 80),
  entity_type text NOT NULL CHECK (entity_type IN ('client', 'project', 'invoice', 'payment', 'transaction', 'settings')),
  entity_id text NOT NULL CHECK (entity_id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  entity_label text NOT NULL DEFAULT '' CHECK (char_length(entity_label) <= 160),
  summary text NOT NULL CHECK (char_length(summary) BETWEEN 1 AND 400),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. INDEXES
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS clients_owner_idx ON public.clients (owner_id);
CREATE INDEX IF NOT EXISTS projects_owner_idx ON public.projects (owner_id);
CREATE INDEX IF NOT EXISTS projects_client_idx ON public.projects (client_id);
CREATE INDEX IF NOT EXISTS invoices_owner_idx ON public.invoices (owner_id);
CREATE INDEX IF NOT EXISTS invoices_client_idx ON public.invoices (client_id);
CREATE UNIQUE INDEX IF NOT EXISTS invoices_owner_number_uidx ON public.invoices (owner_id, lower(invoice_number));
CREATE INDEX IF NOT EXISTS invoice_items_invoice_idx ON public.invoice_items (invoice_id, sort_order);
CREATE INDEX IF NOT EXISTS invoice_items_owner_idx ON public.invoice_items (owner_id);
CREATE INDEX IF NOT EXISTS payments_owner_idx ON public.payments (owner_id);
CREATE INDEX IF NOT EXISTS payments_invoice_idx ON public.payments (invoice_id);
CREATE INDEX IF NOT EXISTS payments_client_idx ON public.payments (client_id);
CREATE INDEX IF NOT EXISTS transactions_owner_idx ON public.transactions (owner_id);
CREATE INDEX IF NOT EXISTS transactions_payment_idx ON public.transactions (payment_id);
CREATE INDEX IF NOT EXISTS notifications_owner_idx ON public.notifications (owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS activity_logs_owner_idx ON public.activity_logs (owner_id, created_at DESC);

-- 4. AUTH USER PROVISIONING & CLEAN ACCOUNT CASCADE TRIGGERS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_display_name text;
  v_email text;
  v_photo_url text;
  v_business_name text;
BEGIN
  v_email := COALESCE(NULLIF(trim(NEW.email), ''), NEW.id::text || '@local.invalid');
  v_display_name := left(
    COALESCE(
      NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''),
      NULLIF(trim(NEW.raw_user_meta_data->>'name'), ''),
      NULLIF(trim(NEW.raw_user_meta_data->>'display_name'), ''),
      NULLIF(split_part(v_email, '@', 1), ''),
      'Freelancer'
    ),
    120
  );
  v_photo_url := left(
    COALESCE(
      NULLIF(trim(NEW.raw_user_meta_data->>'avatar_url'), ''),
      NULLIF(trim(NEW.raw_user_meta_data->>'picture'), ''),
      ''
    ),
    1000
  );
  v_business_name := left(v_display_name || ' Studio', 160);

  INSERT INTO public.users (id, firebase_uid, display_name, email, photo_url)
  VALUES (
    NEW.id,
    NULLIF(trim(NEW.raw_user_meta_data->>'firebase_uid'), ''),
    v_display_name,
    left(v_email, 200),
    v_photo_url
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    display_name = COALESCE(NULLIF(public.users.display_name, ''), EXCLUDED.display_name),
    photo_url = CASE
      WHEN public.users.photo_url = '' THEN EXCLUDED.photo_url
      ELSE public.users.photo_url
    END,
    updated_at = now();

  INSERT INTO public.business_profiles (owner_id, business_name, email, country)
  VALUES (NEW.id, v_business_name, left(v_email, 200), 'India')
  ON CONFLICT (owner_id) DO NOTHING;

  INSERT INTO public.application_settings (owner_id, upi_payee_name)
  VALUES (NEW.id, left(v_business_name, 120))
  ON CONFLICT (owner_id) DO NOTHING;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.cascade_delete_user_owned_records()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM set_config('invo_gen.deleting_user', 'on', true);

  DELETE FROM public.activity_logs WHERE owner_id = OLD.id;
  DELETE FROM public.notifications WHERE owner_id = OLD.id;
  DELETE FROM public.transactions WHERE owner_id = OLD.id;
  DELETE FROM public.payments WHERE owner_id = OLD.id;
  DELETE FROM public.invoice_items WHERE owner_id = OLD.id;
  DELETE FROM public.invoices WHERE owner_id = OLD.id;
  DELETE FROM public.projects WHERE owner_id = OLD.id;
  DELETE FROM public.clients WHERE owner_id = OLD.id;
  DELETE FROM public.application_settings WHERE owner_id = OLD.id;
  DELETE FROM public.business_profiles WHERE owner_id = OLD.id;

  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cascade_delete_user_owned_records() FROM PUBLIC, anon, authenticated;

-- 5. IDEMPOTENT TRIGGERS
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

DROP TRIGGER IF EXISTS users_cascade_delete_owned ON public.users;
CREATE TRIGGER users_cascade_delete_owned
  BEFORE DELETE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.cascade_delete_user_owned_records();

DROP TRIGGER IF EXISTS users_immutable_fields ON public.users;
CREATE TRIGGER users_immutable_fields
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.enforce_user_immutable_fields();

DROP TRIGGER IF EXISTS users_set_updated_at ON public.users;
CREATE TRIGGER users_set_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS business_profiles_immutable ON public.business_profiles;
CREATE TRIGGER business_profiles_immutable
  BEFORE UPDATE ON public.business_profiles
  FOR EACH ROW EXECUTE FUNCTION public.enforce_immutable_owner_and_created_at();

DROP TRIGGER IF EXISTS business_profiles_set_updated_at ON public.business_profiles;
CREATE TRIGGER business_profiles_set_updated_at
  BEFORE UPDATE ON public.business_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS application_settings_immutable ON public.application_settings;
CREATE TRIGGER application_settings_immutable
  BEFORE UPDATE ON public.application_settings
  FOR EACH ROW EXECUTE FUNCTION public.enforce_immutable_owner_and_created_at();

DROP TRIGGER IF EXISTS application_settings_set_updated_at ON public.application_settings;
CREATE TRIGGER application_settings_set_updated_at
  BEFORE UPDATE ON public.application_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS clients_immutable ON public.clients;
CREATE TRIGGER clients_immutable
  BEFORE UPDATE ON public.clients
  FOR EACH ROW EXECUTE FUNCTION public.enforce_immutable_owner_and_created_at();

DROP TRIGGER IF EXISTS clients_set_updated_at ON public.clients;
CREATE TRIGGER clients_set_updated_at
  BEFORE UPDATE ON public.clients
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS projects_immutable ON public.projects;
CREATE TRIGGER projects_immutable
  BEFORE UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.enforce_immutable_owner_and_created_at();

DROP TRIGGER IF EXISTS projects_set_updated_at ON public.projects;
CREATE TRIGGER projects_set_updated_at
  BEFORE UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS invoices_guards ON public.invoices;
CREATE TRIGGER invoices_guards
  BEFORE UPDATE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.enforce_invoice_guards();

DROP TRIGGER IF EXISTS invoices_set_updated_at ON public.invoices;
CREATE TRIGGER invoices_set_updated_at
  BEFORE UPDATE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS invoice_items_immutable ON public.invoice_items;
CREATE TRIGGER invoice_items_immutable
  BEFORE UPDATE ON public.invoice_items
  FOR EACH ROW EXECUTE FUNCTION public.enforce_invoice_item_immutable_fields();

DROP TRIGGER IF EXISTS invoice_items_parent_not_cancelled ON public.invoice_items;
CREATE TRIGGER invoice_items_parent_not_cancelled
  BEFORE INSERT OR UPDATE OR DELETE ON public.invoice_items
  FOR EACH ROW EXECUTE FUNCTION public.enforce_invoice_item_parent_not_cancelled();

DROP TRIGGER IF EXISTS invoice_items_set_updated_at ON public.invoice_items;
CREATE TRIGGER invoice_items_set_updated_at
  BEFORE UPDATE ON public.invoice_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS payments_consistency ON public.payments;
CREATE TRIGGER payments_consistency
  BEFORE INSERT OR UPDATE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_payment_consistency();

DROP TRIGGER IF EXISTS payments_set_updated_at ON public.payments;
CREATE TRIGGER payments_set_updated_at
  BEFORE UPDATE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS transactions_immutable ON public.transactions;
CREATE TRIGGER transactions_immutable
  BEFORE UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_immutable_owner_and_created_at();

DROP TRIGGER IF EXISTS transactions_set_updated_at ON public.transactions;
CREATE TRIGGER transactions_set_updated_at
  BEFORE UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 6. PRIVILEGES & ROW LEVEL SECURITY (RLS)
-- ----------------------------------------------------------------------------
REVOKE ALL ON public.users, public.business_profiles, public.application_settings,
  public.clients, public.projects, public.invoices, public.invoice_items,
  public.payments, public.transactions, public.notifications, public.activity_logs
FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.users, public.business_profiles,
  public.application_settings, public.clients, public.projects, public.invoices,
  public.invoice_items, public.payments, public.transactions, public.notifications
TO authenticated;

GRANT SELECT, INSERT, DELETE ON public.activity_logs TO authenticated;

GRANT ALL ON public.users, public.business_profiles, public.application_settings,
  public.clients, public.projects, public.invoices, public.invoice_items,
  public.payments, public.transactions, public.notifications, public.activity_logs
TO service_role;

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

-- users
DROP POLICY IF EXISTS users_select_own ON public.users;
CREATE POLICY users_select_own ON public.users
  FOR SELECT TO authenticated
  USING (id = auth.uid());

DROP POLICY IF EXISTS users_insert_own ON public.users;
CREATE POLICY users_insert_own ON public.users
  FOR INSERT TO authenticated
  WITH CHECK (id = auth.uid());

DROP POLICY IF EXISTS users_update_own ON public.users;
CREATE POLICY users_update_own ON public.users
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

DROP POLICY IF EXISTS users_delete_own ON public.users;
CREATE POLICY users_delete_own ON public.users
  FOR DELETE TO authenticated
  USING (id = auth.uid());

-- business_profiles
DROP POLICY IF EXISTS business_profiles_select_own ON public.business_profiles;
CREATE POLICY business_profiles_select_own ON public.business_profiles
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

DROP POLICY IF EXISTS business_profiles_insert_own ON public.business_profiles;
CREATE POLICY business_profiles_insert_own ON public.business_profiles
  FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS business_profiles_update_own ON public.business_profiles;
CREATE POLICY business_profiles_update_own ON public.business_profiles
  FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS business_profiles_delete_own ON public.business_profiles;
CREATE POLICY business_profiles_delete_own ON public.business_profiles
  FOR DELETE TO authenticated
  USING (owner_id = auth.uid());

-- application_settings
DROP POLICY IF EXISTS application_settings_select_own ON public.application_settings;
CREATE POLICY application_settings_select_own ON public.application_settings
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

DROP POLICY IF EXISTS application_settings_insert_own ON public.application_settings;
CREATE POLICY application_settings_insert_own ON public.application_settings
  FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS application_settings_update_own ON public.application_settings;
CREATE POLICY application_settings_update_own ON public.application_settings
  FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS application_settings_delete_own ON public.application_settings;
CREATE POLICY application_settings_delete_own ON public.application_settings
  FOR DELETE TO authenticated
  USING (owner_id = auth.uid());

-- clients
DROP POLICY IF EXISTS clients_select_own ON public.clients;
CREATE POLICY clients_select_own ON public.clients
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

DROP POLICY IF EXISTS clients_insert_own ON public.clients;
CREATE POLICY clients_insert_own ON public.clients
  FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS clients_update_own ON public.clients;
CREATE POLICY clients_update_own ON public.clients
  FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS clients_delete_own ON public.clients;
CREATE POLICY clients_delete_own ON public.clients
  FOR DELETE TO authenticated
  USING (owner_id = auth.uid());

-- projects
DROP POLICY IF EXISTS projects_select_own ON public.projects;
CREATE POLICY projects_select_own ON public.projects
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

DROP POLICY IF EXISTS projects_insert_own ON public.projects;
CREATE POLICY projects_insert_own ON public.projects
  FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.clients c
      WHERE c.id = client_id AND c.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS projects_update_own ON public.projects;
CREATE POLICY projects_update_own ON public.projects
  FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.clients c
      WHERE c.id = client_id AND c.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS projects_delete_own ON public.projects;
CREATE POLICY projects_delete_own ON public.projects
  FOR DELETE TO authenticated
  USING (owner_id = auth.uid());

-- invoices
DROP POLICY IF EXISTS invoices_select_own ON public.invoices;
CREATE POLICY invoices_select_own ON public.invoices
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

DROP POLICY IF EXISTS invoices_insert_own ON public.invoices;
CREATE POLICY invoices_insert_own ON public.invoices
  FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.clients c
      WHERE c.id = client_id AND c.owner_id = auth.uid()
    )
    AND (
      project_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.projects p
        WHERE p.id = project_id AND p.owner_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS invoices_update_own ON public.invoices;
CREATE POLICY invoices_update_own ON public.invoices
  FOR UPDATE TO authenticated
  USING (owner_id = auth.uid() AND status <> 'Cancelled')
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.clients c
      WHERE c.id = client_id AND c.owner_id = auth.uid()
    )
    AND (
      project_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.projects p
        WHERE p.id = project_id AND p.owner_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS invoices_delete_own ON public.invoices;
CREATE POLICY invoices_delete_own ON public.invoices
  FOR DELETE TO authenticated
  USING (
    owner_id = auth.uid()
    AND (
      status = 'Draft'
      OR (document_type = 'quote' AND status IN ('Declined', 'Expired'))
    )
  );

-- invoice_items (Master Gate: parent invoice must belong to auth.uid(), and non-Cancelled for writes)
DROP POLICY IF EXISTS invoice_items_select_own ON public.invoice_items;
CREATE POLICY invoice_items_select_own ON public.invoice_items
  FOR SELECT TO authenticated
  USING (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.invoices i
      WHERE i.id = invoice_id AND i.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS invoice_items_insert_own ON public.invoice_items;
CREATE POLICY invoice_items_insert_own ON public.invoice_items
  FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.invoices i
      WHERE i.id = invoice_id AND i.owner_id = auth.uid() AND i.status <> 'Cancelled'
    )
  );

DROP POLICY IF EXISTS invoice_items_update_own ON public.invoice_items;
CREATE POLICY invoice_items_update_own ON public.invoice_items
  FOR UPDATE TO authenticated
  USING (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.invoices i
      WHERE i.id = invoice_id AND i.owner_id = auth.uid() AND i.status <> 'Cancelled'
    )
  )
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.invoices i
      WHERE i.id = invoice_id AND i.owner_id = auth.uid() AND i.status <> 'Cancelled'
    )
  );

DROP POLICY IF EXISTS invoice_items_delete_own ON public.invoice_items;
CREATE POLICY invoice_items_delete_own ON public.invoice_items
  FOR DELETE TO authenticated
  USING (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.invoices i
      WHERE i.id = invoice_id AND i.owner_id = auth.uid() AND i.status <> 'Cancelled'
    )
  );

-- payments
DROP POLICY IF EXISTS payments_select_own ON public.payments;
CREATE POLICY payments_select_own ON public.payments
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

DROP POLICY IF EXISTS payments_insert_own ON public.payments;
CREATE POLICY payments_insert_own ON public.payments
  FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.clients c
      WHERE c.id = client_id AND c.owner_id = auth.uid()
    )
    AND (
      invoice_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.invoices i
        WHERE i.id = invoice_id
          AND i.owner_id = auth.uid()
          AND i.document_type = 'invoice'
          AND i.status NOT IN ('Draft', 'Cancelled')
      )
    )
  );

DROP POLICY IF EXISTS payments_update_own ON public.payments;
CREATE POLICY payments_update_own ON public.payments
  FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.clients c
      WHERE c.id = client_id AND c.owner_id = auth.uid()
    )
    AND (
      invoice_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.invoices i
        WHERE i.id = invoice_id
          AND i.owner_id = auth.uid()
          AND i.document_type = 'invoice'
      )
    )
  );

DROP POLICY IF EXISTS payments_delete_own ON public.payments;
CREATE POLICY payments_delete_own ON public.payments
  FOR DELETE TO authenticated
  USING (owner_id = auth.uid());

-- transactions (payment-linked ledger entries cannot be deleted directly)
DROP POLICY IF EXISTS transactions_select_own ON public.transactions;
CREATE POLICY transactions_select_own ON public.transactions
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

DROP POLICY IF EXISTS transactions_insert_own ON public.transactions;
CREATE POLICY transactions_insert_own ON public.transactions
  FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND (
      client_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.clients c
        WHERE c.id = client_id AND c.owner_id = auth.uid()
      )
    )
    AND (
      invoice_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.invoices i
        WHERE i.id = invoice_id AND i.owner_id = auth.uid()
      )
    )
    AND (
      payment_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.payments p
        WHERE p.id = payment_id AND p.owner_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS transactions_update_own ON public.transactions;
CREATE POLICY transactions_update_own ON public.transactions
  FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (
    owner_id = auth.uid()
    AND (
      client_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.clients c
        WHERE c.id = client_id AND c.owner_id = auth.uid()
      )
    )
    AND (
      invoice_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.invoices i
        WHERE i.id = invoice_id AND i.owner_id = auth.uid()
      )
    )
    AND (
      payment_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.payments p
        WHERE p.id = payment_id AND p.owner_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS transactions_delete_own ON public.transactions;
CREATE POLICY transactions_delete_own ON public.transactions
  FOR DELETE TO authenticated
  USING (owner_id = auth.uid() AND payment_id IS NULL);

-- notifications
DROP POLICY IF EXISTS notifications_select_own ON public.notifications;
CREATE POLICY notifications_select_own ON public.notifications
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

DROP POLICY IF EXISTS notifications_insert_own ON public.notifications;
CREATE POLICY notifications_insert_own ON public.notifications
  FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS notifications_update_own ON public.notifications;
CREATE POLICY notifications_update_own ON public.notifications
  FOR UPDATE TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS notifications_delete_own ON public.notifications;
CREATE POLICY notifications_delete_own ON public.notifications
  FOR DELETE TO authenticated
  USING (owner_id = auth.uid());

-- activity_logs (append-only: select, insert, delete)
DROP POLICY IF EXISTS activity_logs_select_own ON public.activity_logs;
CREATE POLICY activity_logs_select_own ON public.activity_logs
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

DROP POLICY IF EXISTS activity_logs_insert_own ON public.activity_logs;
CREATE POLICY activity_logs_insert_own ON public.activity_logs
  FOR INSERT TO authenticated
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS activity_logs_delete_own ON public.activity_logs;
CREATE POLICY activity_logs_delete_own ON public.activity_logs
  FOR DELETE TO authenticated
  USING (owner_id = auth.uid());

-- 7. REALTIME PUBLICATION (FOR LIVE WORKSPACE SYNC)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'business_profiles',
    'application_settings',
    'clients',
    'projects',
    'invoices',
    'invoice_items',
    'payments',
    'transactions',
    'notifications',
    'activity_logs'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;
