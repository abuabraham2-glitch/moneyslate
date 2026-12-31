-- One request makes one document. Empty on everything that already exists.
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS request_id text;
ALTER TABLE public.purchase_orders ADD COLUMN IF NOT EXISTS request_id text;
CREATE UNIQUE INDEX IF NOT EXISTS invoices_request_id_key ON public.invoices (request_id);
CREATE UNIQUE INDEX IF NOT EXISTS purchase_orders_request_id_key ON public.purchase_orders (request_id);

-- Makes the number, the invoice and its lines together. If any part fails, nothing is saved.
CREATE OR REPLACE FUNCTION public.create_numbered_invoice(p_request_id text, p_invoice jsonb, p_lines jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_settings_id uuid;
  v_next int;
  v_id uuid;
  v_number text;
BEGIN
  IF COALESCE(btrim(p_request_id), '') = '' THEN RAISE EXCEPTION 'request_id is required'; END IF;

  -- Locking the counter makes two requests at the same moment wait their turn.
  SELECT id, COALESCE(next_invoice_number, 1001) INTO v_settings_id, v_next
  FROM settings ORDER BY created_at LIMIT 1 FOR UPDATE;
  IF v_settings_id IS NULL THEN RAISE EXCEPTION 'Settings row not found'; END IF;

  SELECT id, invoice_number INTO v_id, v_number FROM invoices WHERE request_id = p_request_id;
  IF FOUND THEN
    RETURN jsonb_build_object('id', v_id, 'number', v_number, 'existing', true);
  END IF;

  WHILE EXISTS (SELECT 1 FROM invoices WHERE invoice_number IN (v_next::text, 'INV-' || v_next)) LOOP
    v_next := v_next + 1;
  END LOOP;
  UPDATE settings SET next_invoice_number = v_next + 1 WHERE id = v_settings_id;

  INSERT INTO invoices (invoice_number, request_id, client_id, client_po_number, issue_date, due_date, payment_terms, subtotal, total, status)
  SELECT v_next::text, p_request_id, d.client_id, d.client_po_number, d.issue_date, d.due_date, d.payment_terms, d.subtotal, d.total, 'draft'
  FROM jsonb_to_record(p_invoice) AS d(client_id uuid, client_po_number text, issue_date date, due_date date, payment_terms text, subtotal numeric, total numeric)
  RETURNING id INTO v_id;

  INSERT INTO invoice_line_items (invoice_id, product_service_id, description, quantity, unit_price, line_total, sort_order)
  SELECT v_id, l.product_service_id, l.description, l.quantity, l.rate, l.line_total, l.sort_order
  FROM jsonb_to_recordset(p_lines) AS l(product_service_id uuid, description text, quantity numeric, rate numeric, line_total numeric, sort_order int);

  RETURN jsonb_build_object('id', v_id, 'number', v_next::text, 'existing', false);
END;
$$;

-- The same for vendor POs.
CREATE OR REPLACE FUNCTION public.create_numbered_po(p_request_id text, p_po jsonb, p_lines jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_settings_id uuid;
  v_next int;
  v_id uuid;
  v_number text;
BEGIN
  IF COALESCE(btrim(p_request_id), '') = '' THEN RAISE EXCEPTION 'request_id is required'; END IF;

  SELECT id, COALESCE(next_po_number, 1001) INTO v_settings_id, v_next
  FROM settings ORDER BY created_at LIMIT 1 FOR UPDATE;
  IF v_settings_id IS NULL THEN RAISE EXCEPTION 'Settings row not found'; END IF;

  SELECT id, po_number INTO v_id, v_number FROM purchase_orders WHERE request_id = p_request_id;
  IF FOUND THEN
    RETURN jsonb_build_object('id', v_id, 'number', v_number, 'existing', true);
  END IF;

  WHILE EXISTS (SELECT 1 FROM purchase_orders WHERE po_number IN (v_next::text, 'PO-' || v_next)) LOOP
    v_next := v_next + 1;
  END LOOP;
  UPDATE settings SET next_po_number = v_next + 1 WHERE id = v_settings_id;

  INSERT INTO purchase_orders (po_number, internal_po_number, request_id, vendor_id, issue_date, expected_delivery_date,
    ship_to_name, ship_to_street, ship_to_city, ship_to_state, ship_to_zip, subtotal, total, status)
  SELECT v_next::text, v_next::text, p_request_id, d.vendor_id, d.issue_date, d.expected_delivery_date,
    d.ship_to_name, d.ship_to_street, d.ship_to_city, d.ship_to_state, d.ship_to_zip, d.subtotal, d.total, 'draft'
  FROM jsonb_to_record(p_po) AS d(vendor_id uuid, issue_date date, expected_delivery_date date, ship_to_name text, ship_to_street text,
    ship_to_city text, ship_to_state text, ship_to_zip text, subtotal numeric, total numeric)
  RETURNING id INTO v_id;

  INSERT INTO po_line_items (po_id, product_service_id, description, quantity, unit_cost, line_total, sort_order)
  SELECT v_id, l.product_service_id, l.description, l.quantity, l.rate, l.line_total, l.sort_order
  FROM jsonb_to_recordset(p_lines) AS l(product_service_id uuid, description text, quantity numeric, rate numeric, line_total numeric, sort_order int);

  RETURN jsonb_build_object('id', v_id, 'number', v_next::text, 'existing', false);
END;
$$;

-- Only the server may run these, never a browser.
REVOKE ALL ON FUNCTION public.create_numbered_invoice(text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_numbered_po(text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_numbered_invoice(text, jsonb, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.create_numbered_po(text, jsonb, jsonb) TO service_role;