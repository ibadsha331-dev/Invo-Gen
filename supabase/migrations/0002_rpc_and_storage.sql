-- ============================================================================
-- INVO GEN — Phase 2 Additions: Hardening, Atomic Financial RPCs & Storage RLS
-- Apply AFTER supabase/migrations/0001_initial_schema.sql
-- Safe to re-run (idempotent triggers, constraints, policies, functions).
-- ============================================================================

-- 1. ADDITIONAL DATA INTEGRITY CONSTRAINTS & INDEXES
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'invoices_quote_zero_paid_chk'
      AND conrelid = 'public.invoices'::regclass
  ) THEN
    ALTER TABLE public.invoices
      ADD CONSTRAINT invoices_quote_zero_paid_chk
      CHECK (document_type <> 'quote' OR amount_paid = 0);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS transactions_payment_id_uidx
  ON public.transactions (payment_id)
  WHERE payment_id IS NOT NULL;

-- 2. AUTH PROFILE SYNC ON EMAIL / METADATA UPDATE + NOTIFICATION IMMUTABILITY
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_auth_user_to_public()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
  v_display_name text;
  v_photo_url text;
  v_firebase_uid text;
BEGIN
  v_email := COALESCE(NULLIF(trim(NEW.email), ''), NEW.id::text || '@local.invalid');
  v_display_name := NULLIF(left(COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''),
    NULLIF(trim(NEW.raw_user_meta_data->>'name'), ''),
    NULLIF(trim(NEW.raw_user_meta_data->>'display_name'), ''),
    ''
  ), 120), '');
  v_photo_url := NULLIF(left(COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data->>'avatar_url'), ''),
    NULLIF(trim(NEW.raw_user_meta_data->>'picture'), ''),
    ''
  ), 1000), '');
  v_firebase_uid := NULLIF(trim(NEW.raw_user_meta_data->>'firebase_uid'), '');

  UPDATE public.users
  SET
    email = left(v_email, 200),
    display_name = COALESCE(NULLIF(display_name, ''), v_display_name, display_name),
    photo_url = CASE WHEN photo_url = '' AND v_photo_url IS NOT NULL THEN v_photo_url ELSE photo_url END,
    firebase_uid = COALESCE(firebase_uid, v_firebase_uid),
    updated_at = now()
  WHERE id = NEW.id;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_auth_user_to_public() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_updated ON auth.users;
CREATE TRIGGER on_auth_user_updated
  AFTER UPDATE OF email, raw_user_meta_data ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.sync_auth_user_to_public();

CREATE OR REPLACE FUNCTION public.enforce_notification_update_only_read()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
     OR NEW.title IS DISTINCT FROM OLD.title
     OR NEW.message IS DISTINCT FROM OLD.message
     OR NEW.type IS DISTINCT FROM OLD.type
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Only the read status of a notification can be updated';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notifications_only_read_mutable ON public.notifications;
CREATE TRIGGER notifications_only_read_mutable
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.enforce_notification_update_only_read();

-- 3. ATOMIC WORKSPACE RPC FUNCTIONS (RLS-ENFORCED + TRANSACTIONAL)
-- ----------------------------------------------------------------------------

-- 3A. Atomically save (create/update) an invoice/quote + its line items + advance numbering
CREATE OR REPLACE FUNCTION public.save_invoice_atomic(
  p_invoice jsonb,
  p_items jsonb
)
RETURNS text
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_id text;
  v_doc_type text;
  v_project_id text;
  v_is_edit boolean := false;
  v_item jsonb;
  v_idx integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_id := NULLIF(trim(p_invoice->>'id'), '');
  IF v_id IS NULL OR v_id !~ '^[a-zA-Z0-9_-]{1,128}$' THEN
    RAISE EXCEPTION 'Invalid invoice id';
  END IF;

  v_doc_type := CASE WHEN p_invoice->>'document_type' = 'quote' THEN 'quote' ELSE 'invoice' END;
  v_project_id := NULLIF(trim(p_invoice->>'project_id'), '');

  SELECT true INTO v_is_edit
  FROM public.invoices
  WHERE id = v_id AND owner_id = v_uid
  FOR UPDATE;

  IF v_is_edit THEN
    UPDATE public.invoices
    SET
      client_id = p_invoice->>'client_id',
      project_id = v_project_id,
      document_type = v_doc_type,
      invoice_number = p_invoice->>'invoice_number',
      template_id = COALESCE(NULLIF(p_invoice->>'template_id', ''), 'minimal-editorial'),
      accent_color = COALESCE(p_invoice->>'accent_color', ''),
      color_theme = CASE WHEN p_invoice ? 'color_theme' AND jsonb_typeof(p_invoice->'color_theme') = 'object' THEN p_invoice->'color_theme' ELSE NULL END,
      status = p_invoice->>'status',
      issue_date = p_invoice->>'issue_date',
      due_date = p_invoice->>'due_date',
      currency = p_invoice->>'currency',
      payment_terms = COALESCE(p_invoice->>'payment_terms', ''),
      reference_number = COALESCE(p_invoice->>'reference_number', ''),
      tax_enabled = COALESCE((p_invoice->>'tax_enabled')::boolean, false),
      tax_label = COALESCE(p_invoice->>'tax_label', ''),
      tax_mode = COALESCE(NULLIF(p_invoice->>'tax_mode', ''), 'exclusive'),
      discount_type = COALESCE(NULLIF(p_invoice->>'discount_type', ''), 'fixed'),
      discount_value = COALESCE((p_invoice->>'discount_value')::numeric, 0),
      invoice_tax_rate = COALESCE((p_invoice->>'invoice_tax_rate')::numeric, 0),
      additional_charges = COALESCE((p_invoice->>'additional_charges')::numeric, 0),
      subtotal = COALESCE((p_invoice->>'subtotal')::numeric, 0),
      total_discounts = COALESCE((p_invoice->>'total_discounts')::numeric, 0),
      total_taxes = COALESCE((p_invoice->>'total_taxes')::numeric, 0),
      grand_total = COALESCE((p_invoice->>'grand_total')::numeric, 0),
      amount_paid = COALESCE((p_invoice->>'amount_paid')::numeric, 0),
      outstanding_balance = COALESCE((p_invoice->>'outstanding_balance')::numeric, 0),
      payment_instructions = COALESCE(p_invoice->>'payment_instructions', ''),
      notes = COALESCE(p_invoice->>'notes', ''),
      terms = COALESCE(p_invoice->>'terms', ''),
      signature_name = COALESCE(p_invoice->>'signature_name', ''),
      custom_fields = COALESCE(p_invoice->'custom_fields', '[]'::jsonb),
      upi_snapshot = CASE WHEN p_invoice ? 'upi_snapshot' AND jsonb_typeof(p_invoice->'upi_snapshot') = 'object' THEN p_invoice->'upi_snapshot' ELSE NULL END,
      business_snapshot = COALESCE(p_invoice->'business_snapshot', '{}'::jsonb),
      client_snapshot = COALESCE(p_invoice->'client_snapshot', '{}'::jsonb)
    WHERE id = v_id AND owner_id = v_uid;

    DELETE FROM public.invoice_items
    WHERE invoice_id = v_id AND owner_id = v_uid;
  ELSE
    INSERT INTO public.invoices (
      id, owner_id, client_id, project_id, document_type, invoice_number,
      template_id, accent_color, color_theme, status, issue_date, due_date,
      currency, payment_terms, reference_number, tax_enabled, tax_label, tax_mode,
      discount_type, discount_value, invoice_tax_rate, additional_charges,
      subtotal, total_discounts, total_taxes, grand_total, amount_paid,
      outstanding_balance, payment_instructions, notes, terms, signature_name,
      custom_fields, upi_snapshot, business_snapshot, client_snapshot
    )
    VALUES (
      v_id,
      v_uid,
      p_invoice->>'client_id',
      v_project_id,
      v_doc_type,
      p_invoice->>'invoice_number',
      COALESCE(NULLIF(p_invoice->>'template_id', ''), 'minimal-editorial'),
      COALESCE(p_invoice->>'accent_color', ''),
      CASE WHEN p_invoice ? 'color_theme' AND jsonb_typeof(p_invoice->'color_theme') = 'object' THEN p_invoice->'color_theme' ELSE NULL END,
      p_invoice->>'status',
      p_invoice->>'issue_date',
      p_invoice->>'due_date',
      p_invoice->>'currency',
      COALESCE(p_invoice->>'payment_terms', ''),
      COALESCE(p_invoice->>'reference_number', ''),
      COALESCE((p_invoice->>'tax_enabled')::boolean, false),
      COALESCE(p_invoice->>'tax_label', ''),
      COALESCE(NULLIF(p_invoice->>'tax_mode', ''), 'exclusive'),
      COALESCE(NULLIF(p_invoice->>'discount_type', ''), 'fixed'),
      COALESCE((p_invoice->>'discount_value')::numeric, 0),
      COALESCE((p_invoice->>'invoice_tax_rate')::numeric, 0),
      COALESCE((p_invoice->>'additional_charges')::numeric, 0),
      COALESCE((p_invoice->>'subtotal')::numeric, 0),
      COALESCE((p_invoice->>'total_discounts')::numeric, 0),
      COALESCE((p_invoice->>'total_taxes')::numeric, 0),
      COALESCE((p_invoice->>'grand_total')::numeric, 0),
      COALESCE((p_invoice->>'amount_paid')::numeric, 0),
      COALESCE((p_invoice->>'outstanding_balance')::numeric, 0),
      COALESCE(p_invoice->>'payment_instructions', ''),
      COALESCE(p_invoice->>'notes', ''),
      COALESCE(p_invoice->>'terms', ''),
      COALESCE(p_invoice->>'signature_name', ''),
      COALESCE(p_invoice->'custom_fields', '[]'::jsonb),
      CASE WHEN p_invoice ? 'upi_snapshot' AND jsonb_typeof(p_invoice->'upi_snapshot') = 'object' THEN p_invoice->'upi_snapshot' ELSE NULL END,
      COALESCE(p_invoice->'business_snapshot', '{}'::jsonb),
      COALESCE(p_invoice->'client_snapshot', '{}'::jsonb)
    );

    IF v_doc_type = 'quote' THEN
      UPDATE public.application_settings
      SET next_quote_number = next_quote_number + 1
      WHERE owner_id = v_uid;
    ELSE
      UPDATE public.application_settings
      SET next_invoice_number = next_invoice_number + 1
      WHERE owner_id = v_uid;
    END IF;
  END IF;

  IF p_items IS NOT NULL AND jsonb_typeof(p_items) = 'array' THEN
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
    LOOP
      INSERT INTO public.invoice_items (
        id, owner_id, invoice_id, sort_order, description, quantity, unit,
        unit_price, discount_type, discount_value, tax_rate, line_total
      )
      VALUES (
        v_item->>'id',
        v_uid,
        v_id,
        COALESCE((v_item->>'sort_order')::integer, v_idx),
        v_item->>'description',
        (v_item->>'quantity')::numeric,
        COALESCE(v_item->>'unit', ''),
        COALESCE((v_item->>'unit_price')::numeric, 0),
        COALESCE(NULLIF(v_item->>'discount_type', ''), 'fixed'),
        COALESCE((v_item->>'discount_value')::numeric, 0),
        COALESCE((v_item->>'tax_rate')::numeric, 0),
        COALESCE((v_item->>'line_total')::numeric, 0)
      );
      v_idx := v_idx + 1;
    END LOOP;
  END IF;

  RETURN v_id;
END;
$$;

-- 3B. Atomically delete a draft invoice (or declined/expired quote) and its items
CREATE OR REPLACE FUNCTION public.delete_draft_invoice_atomic(p_invoice_id text)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_deleted integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  DELETE FROM public.invoice_items
  WHERE invoice_id = p_invoice_id AND owner_id = v_uid;

  DELETE FROM public.invoices
  WHERE id = p_invoice_id AND owner_id = v_uid;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF v_deleted = 0 THEN
    RAISE EXCEPTION 'Document could not be deleted (not found or not in deletable status)';
  END IF;
END;
$$;

-- 3C. Atomically record a payment + update invoice balance/status + append ledger transaction
CREATE OR REPLACE FUNCTION public.record_payment_atomic(
  p_payment jsonb,
  p_transaction jsonb,
  p_invoice_update jsonb DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_payment_id text;
  v_tx_id text;
  v_invoice_id text;
  v_amount numeric;
  v_inv public.invoices%ROWTYPE;
  v_new_paid numeric;
  v_new_outstanding numeric;
  v_new_status text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_payment_id := NULLIF(trim(p_payment->>'id'), '');
  v_tx_id := NULLIF(trim(p_transaction->>'id'), '');
  v_invoice_id := NULLIF(trim(p_payment->>'invoice_id'), '');
  v_amount := (p_payment->>'amount')::numeric;

  IF v_payment_id IS NULL OR v_tx_id IS NULL THEN
    RAISE EXCEPTION 'Payment id and transaction id are required';
  END IF;
  IF v_amount IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero';
  END IF;

  IF v_invoice_id IS NOT NULL THEN
    SELECT * INTO v_inv
    FROM public.invoices
    WHERE id = v_invoice_id AND owner_id = v_uid
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invoice not found';
    END IF;
    IF v_inv.document_type <> 'invoice' THEN
      RAISE EXCEPTION 'Cannot record payment against a quote';
    END IF;
    IF v_inv.status IN ('Draft', 'Cancelled') THEN
      RAISE EXCEPTION 'Cannot record payment on a % invoice', v_inv.status;
    END IF;
    IF v_amount > v_inv.outstanding_balance + 0.01 THEN
      RAISE EXCEPTION 'Payment exceeds outstanding balance';
    END IF;

    v_new_paid := COALESCE((p_invoice_update->>'amount_paid')::numeric, v_inv.amount_paid + v_amount);
    v_new_outstanding := COALESCE((p_invoice_update->>'outstanding_balance')::numeric, GREATEST(0, v_inv.grand_total - v_new_paid));
    v_new_status := COALESCE(NULLIF(p_invoice_update->>'status', ''), CASE WHEN v_new_outstanding <= 0.009 THEN 'Paid' ELSE 'Partially Paid' END);

    IF abs(v_new_paid - (v_inv.amount_paid + v_amount)) > 0.02 THEN
      RAISE EXCEPTION 'Invoice amount_paid mismatch';
    END IF;

    UPDATE public.invoices
    SET
      amount_paid = v_new_paid,
      outstanding_balance = v_new_outstanding,
      status = v_new_status
    WHERE id = v_invoice_id AND owner_id = v_uid;
  END IF;

  INSERT INTO public.payments (
    id, owner_id, receipt_number, invoice_id, invoice_number, client_id,
    client_name, amount, currency, payment_date, method, reference_number, notes
  )
  VALUES (
    v_payment_id,
    v_uid,
    COALESCE(p_payment->>'receipt_number', ''),
    v_invoice_id,
    COALESCE(p_payment->>'invoice_number', ''),
    p_payment->>'client_id',
    COALESCE(p_payment->>'client_name', ''),
    v_amount,
    p_payment->>'currency',
    p_payment->>'payment_date',
    p_payment->>'method',
    COALESCE(p_payment->>'reference_number', ''),
    COALESCE(p_payment->>'notes', '')
  );

  INSERT INTO public.transactions (
    id, owner_id, date, description, client_id, client_name,
    invoice_id, invoice_number, payment_id, type, amount, currency, method, notes
  )
  VALUES (
    v_tx_id,
    v_uid,
    p_transaction->>'date',
    p_transaction->>'description',
    NULLIF(trim(p_transaction->>'client_id'), ''),
    COALESCE(p_transaction->>'client_name', ''),
    v_invoice_id,
    COALESCE(p_transaction->>'invoice_number', ''),
    v_payment_id,
    COALESCE(NULLIF(p_transaction->>'type', ''), 'Income'),
    v_amount,
    p_transaction->>'currency',
    p_transaction->>'method',
    COALESCE(p_transaction->>'notes', '')
  );

  RETURN v_payment_id;
END;
$$;

-- 3D. Atomically edit a payment + recalculate invoice balance/status + update linked transaction
CREATE OR REPLACE FUNCTION public.edit_payment_atomic(
  p_payment_id text,
  p_patch jsonb,
  p_new_status text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_pay public.payments%ROWTYPE;
  v_inv public.invoices%ROWTYPE;
  v_new_amount numeric;
  v_new_date text;
  v_new_method text;
  v_total_paid numeric;
  v_new_outstanding numeric;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_pay
  FROM public.payments
  WHERE id = p_payment_id AND owner_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found';
  END IF;

  v_new_amount := COALESCE((p_patch->>'amount')::numeric, v_pay.amount);
  v_new_date := COALESCE(NULLIF(p_patch->>'payment_date', ''), v_pay.payment_date);
  v_new_method := COALESCE(NULLIF(p_patch->>'method', ''), v_pay.method);

  IF v_new_amount <= 0 THEN
    RAISE EXCEPTION 'Amount must be greater than zero';
  END IF;

  UPDATE public.payments
  SET
    amount = v_new_amount,
    payment_date = v_new_date,
    method = v_new_method,
    reference_number = COALESCE(p_patch->>'reference_number', reference_number),
    notes = COALESCE(p_patch->>'notes', notes)
  WHERE id = p_payment_id AND owner_id = v_uid;

  IF v_pay.invoice_id IS NOT NULL THEN
    SELECT * INTO v_inv
    FROM public.invoices
    WHERE id = v_pay.invoice_id AND owner_id = v_uid
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Linked invoice not found';
    END IF;

    SELECT COALESCE(SUM(amount), 0) INTO v_total_paid
    FROM public.payments
    WHERE invoice_id = v_pay.invoice_id AND owner_id = v_uid;

    IF v_total_paid > v_inv.grand_total + 0.02 THEN
      RAISE EXCEPTION 'Total payments cannot exceed invoice total';
    END IF;

    v_new_outstanding := GREATEST(0, v_inv.grand_total - v_total_paid);

    UPDATE public.invoices
    SET
      amount_paid = v_total_paid,
      outstanding_balance = v_new_outstanding,
      status = COALESCE(
        NULLIF(p_new_status, ''),
        CASE
          WHEN v_new_outstanding <= 0.009 THEN 'Paid'
          WHEN v_total_paid > 0 THEN 'Partially Paid'
          ELSE 'Sent'
        END
      )
    WHERE id = v_pay.invoice_id AND owner_id = v_uid;
  END IF;

  UPDATE public.transactions
  SET
    amount = v_new_amount,
    date = v_new_date,
    method = v_new_method
  WHERE payment_id = p_payment_id AND owner_id = v_uid;
END;
$$;

-- 3E. Clean full account deletion (storage objects + all public tables + auth user)
CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, storage
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  BEGIN
    DELETE FROM storage.objects
    WHERE bucket_id = 'workspace-assets'
      AND (storage.foldername(name))[1] = v_uid::text;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  DELETE FROM public.users WHERE id = v_uid;

  BEGIN
    DELETE FROM auth.users WHERE id = v_uid;
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.save_invoice_atomic(jsonb, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_draft_invoice_atomic(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_payment_atomic(jsonb, jsonb, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.edit_payment_atomic(text, jsonb, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_my_account() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.save_invoice_atomic(jsonb, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_draft_invoice_atomic(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_payment_atomic(jsonb, jsonb, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.edit_payment_atomic(text, jsonb, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated;

-- 4. SUPABASE STORAGE BUCKET & USER-SCOPED RLS POLICIES (PHASE 5)
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'workspace-assets',
  'workspace-assets',
  false,
  2097152,
  ARRAY['image/png', 'image/jpeg', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS workspace_assets_select_own ON storage.objects;
CREATE POLICY workspace_assets_select_own ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'workspace-assets'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS workspace_assets_insert_own ON storage.objects;
CREATE POLICY workspace_assets_insert_own ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'workspace-assets'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS workspace_assets_update_own ON storage.objects;
CREATE POLICY workspace_assets_update_own ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'workspace-assets'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'workspace-assets'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS workspace_assets_delete_own ON storage.objects;
CREATE POLICY workspace_assets_delete_own ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'workspace-assets'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
