-- server_api.sql — makes the restored crunchnum database work for the POS app through the API.
-- Run after every reload of crunchnum_backup.sql (run_backup.py does this automatically):
--   sudo -u postgres psql -d crunchnum -v ON_ERROR_STOP=1 -f server_api.sql
-- Safe to run more than once.

SET ROLE crunchnum;
BEGIN;

-- 0. Tables the app reads that were empty on Supabase, so the backup did not bring them
--    (columns as the POS app stores them, see lib/offlineDb.ts)
CREATE TABLE IF NOT EXISTS discount_plans (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name           text,
  discount_type  text,           -- e.g. percentage / fixed
  discount_value numeric,
  applicable_to  text,           -- all / product / category
  target_id      text,
  target_name    text,
  status         text DEFAULT 'active',
  start_date     timestamptz,
  end_date       timestamptz,
  shop_id        uuid,           -- empty = all shops
  created_at     timestamptz DEFAULT now(),
  updated_at     timestamptz DEFAULT now()
);

-- 1. Defaults the app relies on when it inserts rows (Supabase had these)
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT table_name, column_name, data_type FROM information_schema.columns
           WHERE table_schema = 'public' AND column_name IN ('id', 'created_at', 'updated_at')
  LOOP
    IF r.column_name = 'id' AND r.data_type = 'uuid' THEN
      EXECUTE format('ALTER TABLE public.%I ALTER COLUMN id SET DEFAULT gen_random_uuid()', r.table_name);
    ELSIF r.column_name = 'id' AND r.data_type IN ('bigint', 'integer') THEN
      -- numbered ids (e.g. transaction_receipts): a counter that carries on from the highest id
      EXECUTE format('CREATE SEQUENCE IF NOT EXISTS public.%I OWNED BY public.%I.id', r.table_name || '_id_seq', r.table_name);
      EXECUTE format('SELECT setval(%L, GREATEST((SELECT COALESCE(max(id), 0) FROM public.%I), 1))',
                     'public.' || r.table_name || '_id_seq', r.table_name);
      EXECUTE format('ALTER TABLE public.%I ALTER COLUMN id SET DEFAULT nextval(%L)',
                     r.table_name, 'public.' || r.table_name || '_id_seq');
    ELSIF r.column_name IN ('created_at', 'updated_at') AND r.data_type LIKE 'timestamp%' THEN
      EXECUTE format('ALTER TABLE public.%I ALTER COLUMN %I SET DEFAULT now()', r.table_name, r.column_name);
    END IF;
  END LOOP;
END $$;

-- Columns that were empty in the backup came across as text; give the ones the app writes their real types
ALTER TABLE access_logs   ALTER COLUMN logout_time TYPE timestamptz USING NULLIF(logout_time::text, '')::timestamptz;
ALTER TABLE access_logs   ALTER COLUMN login_time  SET DEFAULT now();
ALTER TABLE activity_logs ALTER COLUMN metadata    TYPE jsonb USING NULLIF(metadata::text, '')::jsonb;

-- 2. Payment type list used by handle_pos_sale
DO $$ BEGIN
  CREATE TYPE payment_type_enum AS ENUM ('Cash', 'EcoCash', 'Swipe', 'Other');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE transaction_receipts ALTER COLUMN payment_type TYPE payment_type_enum USING payment_type::text::payment_type_enum;

-- 3. One receipt per order: a retried sync fails instead of recording the sale twice
CREATE UNIQUE INDEX IF NOT EXISTS transaction_receipts_receipt_id_key ON transaction_receipts (receipt_id);

-- 4. Links the app reads through (products with their per-shop stock and price)
DO $$ BEGIN
  ALTER TABLE product_shop_stock ADD CONSTRAINT product_shop_stock_product_id_fkey
    FOREIGN KEY (product_id) REFERENCES products (id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS product_shop_stock_product_shop ON product_shop_stock (product_id, shop_id);
CREATE INDEX IF NOT EXISTS product_shop_stock_shop ON product_shop_stock (shop_id);
CREATE INDEX IF NOT EXISTS sale_items_sale_id ON sale_items (sale_id);
CREATE INDEX IF NOT EXISTS transaction_receipts_shop_created ON transaction_receipts (shop_id, created_at);

-- 5. Stock
-- products.in_stock is always the sum of the product's shop stock (true for all 1,093 products
-- in the Supabase copies), so keep it that way whenever shop stock changes.
CREATE OR REPLACE FUNCTION public.sync_product_total_stock()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_ids uuid[];
BEGIN
  IF TG_OP = 'DELETE' THEN v_ids := ARRAY[OLD.product_id];
  ELSIF TG_OP = 'UPDATE' THEN v_ids := ARRAY[NEW.product_id, OLD.product_id];
  ELSE v_ids := ARRAY[NEW.product_id];
  END IF;
  UPDATE products p
     SET in_stock = COALESCE((SELECT sum(s.in_stock) FROM product_shop_stock s WHERE s.product_id = p.id), 0)
   WHERE p.id = ANY (v_ids);
  RETURN NULL;
END;
$function$;
DROP TRIGGER IF EXISTS product_shop_stock_total ON product_shop_stock;
CREATE TRIGGER product_shop_stock_total
  AFTER INSERT OR UPDATE OF in_stock, product_id OR DELETE ON product_shop_stock
  FOR EACH ROW EXECUTE FUNCTION public.sync_product_total_stock();

-- Stock deduction after a sale: takes the sold quantity off that shop's stock
-- (matches the live behaviour: no history row, updated_at unchanged).
CREATE OR REPLACE FUNCTION public.deduct_stock(p_shop_id text, p_items jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_item JSONB;
BEGIN
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    UPDATE product_shop_stock
       SET in_stock = in_stock - (v_item->>'quantity')::INTEGER
     WHERE shop_id = p_shop_id::uuid
       AND product_id = (v_item->>'product_id')::uuid;
  END LOOP;
END;
$function$;

-- 6. The sale function, verbatim from the live Supabase database
--    (source: pos-app-android/scripts/update_handle_pos_sale.sql)
CREATE OR REPLACE FUNCTION public.handle_pos_sale(p_shop_id text, p_items jsonb, p_order_id text, p_total_amount numeric, p_payment_method text, p_employee_id text, p_customer_name text, p_created_at timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_sale_id        UUID;
  v_payment_type   payment_type_enum;
  v_item           JSONB;
BEGIN
  -- 1. Map payment types
  v_payment_type := CASE p_payment_method
    WHEN 'USD Cash'    THEN 'Cash'
    WHEN 'Cash'        THEN 'Cash'
    WHEN 'EcoCash'     THEN 'EcoCash'
    WHEN 'Ecocash USD' THEN 'EcoCash'
    WHEN 'Swipe'       THEN 'Swipe'
    ELSE 'Other'
  END::payment_type_enum;

  -- 2. Insert into sales (Strict Employee ID)
  INSERT INTO sales (total_amount, payment_method, offline_created_at, synced_at, employee_id)
  VALUES (
    p_total_amount,
    p_payment_method,
    COALESCE(p_created_at, NOW()),
    NOW(),
    CASE WHEN p_employee_id IS NOT NULL AND p_employee_id <> '' THEN p_employee_id::uuid ELSE NULL END
  )
  RETURNING id INTO v_sale_id;

  -- 3. Insert into transaction_receipts (Strict Shop ID - will fail if mpy2)
  INSERT INTO transaction_receipts (receipt_id, shop_id, amount, payment_type, created_at, date_time, sale_id)
  VALUES (
    p_order_id,
    p_shop_id::uuid, -- This cast triggers the 'Strict' failure we want
    p_total_amount,
    v_payment_type,
    NOW(),
    COALESCE(p_created_at, NOW()),
    v_sale_id
  );

  -- 4. Insert individual line items (Strict Product ID - will fail if PROD-001)
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    INSERT INTO sale_items (id, sale_id, product_id, quantity, unit_price)
    VALUES (
      gen_random_uuid(),
      v_sale_id,
      (v_item->>'product_id')::UUID, -- This cast triggers the notification on the tablet
      (v_item->>'quantity')::INTEGER,
      (v_item->>'price')::NUMERIC
    );
  END LOOP;

  -- 5. Deduct stock
  PERFORM deduct_stock(p_shop_id, p_items);

END;
$function$;

-- 7. Admin website: functions, view and links it reads through
CREATE OR REPLACE FUNCTION public.recalculate_product_stock(p_product_id uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
AS $function$
  UPDATE products p
     SET in_stock = COALESCE((SELECT sum(s.in_stock) FROM product_shop_stock s WHERE s.product_id = p.id), 0)
   WHERE p.id = p_product_id;
$function$;

CREATE OR REPLACE FUNCTION public.increment_supplier_stats(s_id uuid, order_val numeric)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
AS $function$
  UPDATE suppliers
     SET total_orders = COALESCE(total_orders, 0) + 1,
         total_value  = COALESCE(total_value, 0) + COALESCE(order_val, 0)
   WHERE id = s_id;
$function$;

-- Each sale line keeps the product's cost at the moment of sale, so changing a cost price later
-- does not rewrite past profit. Lines from before this was added take the cost at that time (Dec 2026).
ALTER TABLE public.sale_items ADD COLUMN IF NOT EXISTS cost numeric;
CREATE OR REPLACE FUNCTION public.sale_item_cost()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public
AS $function$
BEGIN
  IF NEW.cost IS NULL THEN
    SELECT p.cost INTO NEW.cost FROM products p WHERE p.id = NEW.product_id;
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS sale_item_cost ON public.sale_items;
CREATE TRIGGER sale_item_cost BEFORE INSERT ON public.sale_items FOR EACH ROW EXECUTE FUNCTION public.sale_item_cost();
UPDATE public.sale_items si SET cost = p.cost FROM public.products p WHERE p.id = si.product_id AND si.cost IS NULL;

-- Same columns as the live Supabase view (one row per sale item); cost is the cost when sold
CREATE OR REPLACE VIEW public.sale_items_with_costs AS
SELECT si.id, si.product_id, si.quantity, si.unit_price, si.sale_id,
       tr.date_time AS sale_date, tr.shop_id,
       p.name AS product_name, p.category AS product_category, coalesce(si.cost, p.cost) AS cost
  FROM sale_items si
  JOIN transaction_receipts tr ON tr.sale_id = si.sale_id
  LEFT JOIN products p ON p.id = si.product_id;

CREATE INDEX IF NOT EXISTS transaction_receipts_sale_id ON transaction_receipts (sale_id);
CREATE INDEX IF NOT EXISTS transaction_receipts_date_time ON transaction_receipts (date_time);
CREATE INDEX IF NOT EXISTS grn_items_grn_id ON grn_items (grn_id);

DO $$ BEGIN
  ALTER TABLE grn_items ADD CONSTRAINT grn_items_grn_id_fkey
    FOREIGN KEY (grn_id) REFERENCES goods_received_notes (id) ON DELETE CASCADE NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE grn_items ADD CONSTRAINT grn_items_product_id_fkey
    FOREIGN KEY (product_id) REFERENCES products (id) NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Live updates: every change to these tables sends the table's name on the 'shalom_changes'
-- channel; the shalom-events service passes it on to open browsers, which then reload that data.
-- One message per statement (not per row), and repeats within one transaction are merged.
CREATE OR REPLACE FUNCTION public.notify_change()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  PERFORM pg_notify('shalom_changes', TG_TABLE_NAME);
  RETURN NULL;
END;
$function$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['transaction_receipts', 'sales', 'sale_items', 'product_shop_stock', 'products',
                           'goods_received_notes', 'grn_items', 'activity_logs', 'cashier_messages',
                           'inventory_history', 'stock_transfers', 'stock_transfer_items', 'stock_adjustments',
                           'categories', 'suppliers', 'employees', 'shops', 'payment_methods', 'discount_plans']
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS zz_notify_change ON public.%I', t);
      EXECUTE format('CREATE TRIGGER zz_notify_change AFTER INSERT OR UPDATE OR DELETE ON public.%I
                      FOR EACH STATEMENT EXECUTE FUNCTION public.notify_change()', t);
    END IF;
  END LOOP;
END $$;

-- 8. Who may do what
RESET ROLE;

-- Admin sign-in (the "email" column holds the username): the website calls login(email, password) and gets a 12-hour token for the
-- admin_user role. Accounts live in private.admin_users (not reachable through the API).
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto SCHEMA extensions;
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
CREATE TABLE IF NOT EXISTS private.settings (key text PRIMARY KEY, value text NOT NULL);
CREATE TABLE IF NOT EXISTS private.admin_users (
  email         text PRIMARY KEY,
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
DO $$ BEGIN
  CREATE ROLE admin_user NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
GRANT admin_user TO authenticator;

CREATE OR REPLACE FUNCTION private.b64url(data bytea)
 RETURNS text LANGUAGE sql IMMUTABLE
AS $$ SELECT translate(encode(data, 'base64'), E'+/=\n', '-_') $$;

ALTER TABLE private.admin_users ADD COLUMN IF NOT EXISTS password_changed_at timestamptz NOT NULL DEFAULT 'epoch';

-- Makes the signed 12-hour token for an account
CREATE OR REPLACE FUNCTION private.make_session(p_user text)
 RETURNS json
 LANGUAGE plpgsql
 SET search_path = pg_catalog, private, extensions
AS $function$
DECLARE
  v_now    bigint := floor(extract(epoch FROM clock_timestamp()))::bigint;
  v_exp    bigint := v_now + 12 * 3600;
  v_head   text;
  v_body   text;
  v_secret text;
BEGIN
  SELECT value INTO v_secret FROM private.settings WHERE key = 'jwt_secret';
  v_head := private.b64url(convert_to('{"alg":"HS256","typ":"JWT"}', 'utf8'));
  v_body := private.b64url(convert_to(json_build_object('role', 'admin_user', 'email', p_user, 'signed_in_at', v_now, 'exp', v_exp)::text, 'utf8'));
  RETURN json_build_object(
    'access_token', v_head || '.' || v_body || '.' ||
                    private.b64url(extensions.hmac(v_head || '.' || v_body, v_secret, 'sha256')),
    'expires_at', v_exp,
    'user', json_build_object('email', p_user));
END;
$function$;

CREATE OR REPLACE FUNCTION public.login(email text, password text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = pg_catalog, private, extensions
AS $function$
DECLARE
  v_email text;
BEGIN
  SELECT a.email INTO v_email FROM private.admin_users a
   WHERE lower(a.email) = lower(login.email)
     AND a.password_hash = extensions.crypt(login.password, a.password_hash);
  IF v_email IS NULL THEN
    PERFORM pg_sleep(1);  -- slows down password guessing
    RAISE EXCEPTION 'Invalid login credentials' USING ERRCODE = '28P01';
  END IF;
  RETURN private.make_session(v_email);
END;
$function$;

-- PostgREST runs this before every request (db-pre-request in shalom.conf). It refuses admin
-- tokens from before the last password change, so a new password signs out every other device.
CREATE OR REPLACE FUNCTION public.check_session()
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path = pg_catalog, private
AS $function$
DECLARE
  c json := nullif(current_setting('request.jwt.claims', true), '')::json;
BEGIN
  IF c->>'role' = 'admin_user' AND NOT EXISTS (
    SELECT 1 FROM private.admin_users a
     WHERE a.email = c->>'email'
       AND floor(extract(epoch FROM a.password_changed_at)) <= coalesce((c->>'signed_in_at')::bigint, 0)
  ) THEN
    RAISE EXCEPTION 'Please sign in again' USING ERRCODE = 'PT401';
  END IF;
END;
$function$;

-- Password reset links: only a hash of each link's code is kept; links last 30 minutes.
CREATE TABLE IF NOT EXISTS private.password_resets (
  token_hash bytea PRIMARY KEY,
  email      text NOT NULL REFERENCES private.admin_users (email) ON UPDATE CASCADE ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION private.set_password(p_user text, p_new text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path = pg_catalog, private, extensions
AS $function$
BEGIN
  IF coalesce(length(p_new), 0) < 8 THEN
    RAISE EXCEPTION 'The new password must be at least 8 characters' USING ERRCODE = 'PT400';
  END IF;
  IF octet_length(p_new) > 72 THEN
    RAISE EXCEPTION 'The new password is too long (72 characters at most)' USING ERRCODE = 'PT400';
  END IF;
  UPDATE private.admin_users
     SET password_hash = extensions.crypt(p_new, extensions.gen_salt('bf', 10)), password_changed_at = clock_timestamp()
   WHERE email = p_user;
  DELETE FROM private.password_resets WHERE email = p_user;
END;
$function$;

-- Signed-in admin changes their own password; returns a fresh session for this device.
CREATE OR REPLACE FUNCTION public.change_password(current_password text, new_password text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = pg_catalog, private, extensions
AS $function$
DECLARE
  v_user text := nullif(current_setting('request.jwt.claims', true), '')::json->>'email';
BEGIN
  PERFORM 1 FROM private.admin_users a
    WHERE a.email = v_user AND a.password_hash = extensions.crypt(current_password, a.password_hash);
  IF NOT FOUND THEN
    PERFORM pg_sleep(1);
    RAISE EXCEPTION 'The current password is wrong' USING ERRCODE = 'PT400';
  END IF;
  PERFORM private.set_password(v_user, new_password);
  RETURN private.make_session(v_user);
END;
$function$;

-- Called only by the shalom-mail service. Returns the code for the emailed link, or NULL when
-- asked too often (1 a minute, 5 an hour). There is one admin account, so it takes no username.
CREATE OR REPLACE FUNCTION private.create_password_reset()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = pg_catalog, private, extensions
AS $function$
DECLARE
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
BEGIN
  LOCK TABLE private.password_resets IN SHARE ROW EXCLUSIVE MODE;
  DELETE FROM private.password_resets WHERE created_at < now() - interval '1 hour';
  IF (SELECT count(*) >= 5 OR coalesce(max(created_at) > now() - interval '1 minute', false) FROM private.password_resets) THEN
    RETURN NULL;
  END IF;
  INSERT INTO private.password_resets (token_hash, email)
    SELECT sha256(convert_to(v_token, 'utf8')), a.email FROM private.admin_users a ORDER BY a.created_at LIMIT 1;
  RETURN v_token;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reset_password(token text, new_password text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = pg_catalog, private, extensions
AS $function$
DECLARE
  v_user text;
BEGIN
  SELECT r.email INTO v_user FROM private.password_resets r
   WHERE r.token_hash = sha256(convert_to(reset_password.token, 'utf8'))
     AND r.created_at > now() - interval '30 minutes'
     FOR UPDATE;
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'This link has expired or was already used. Ask for a new one.' USING ERRCODE = 'PT400';
  END IF;
  PERFORM private.set_password(v_user, new_password);
END;
$function$;

DO $$ BEGIN
  CREATE ROLE shalom_mail NOLOGIN;  -- setup-mail.sh gives it a password
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA private FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO shalom_mail;
GRANT EXECUTE ON FUNCTION private.create_password_reset() TO shalom_mail;

-- Website before sign-in, and any request without a key (web_anon): sign in or reset the
-- password, nothing else. The website's key is public, so it must never be able to read data.
DO $$ BEGIN
  CREATE ROLE web_anon NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
GRANT web_anon TO authenticator;
GRANT USAGE ON SCHEMA public TO web_anon;

-- Product pictures come from this server, not from Supabase
UPDATE public.products
   SET image_url = regexp_replace(image_url, '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/product-images/',
                                  'https://shalom.77-216-200-15.sslip.io/media/product-images/')
 WHERE image_url LIKE 'https://%.supabase.co/storage/v1/object/public/product-images/%';

-- Dashboard figures, added up here so the browser does not download every sale line.
-- sales: money per hour between s_from and s_to; cost and top sellers between p_from and p_to.
CREATE OR REPLACE FUNCTION public.dashboard_stats(p_from timestamptz, p_to timestamptz, s_from timestamptz, s_to timestamptz, p_shop text DEFAULT NULL)
 RETURNS json
 LANGUAGE sql
 STABLE
 SET search_path = public, pg_catalog
AS $function$
  WITH hours AS (
    SELECT date_trunc('hour', date_time) AS date_time, sum(round(coalesce(amount, 0)::numeric, 2)) AS amount
      FROM transaction_receipts
     WHERE date_time >= s_from AND date_time <= s_to AND (p_shop IS NULL OR shop_id::text = p_shop)
     GROUP BY 1
  ), items AS (
    SELECT coalesce(nullif(product_name, ''), 'Unknown Product') AS item,
           sum(round((unit_price * quantity)::numeric, 2)) AS total,
           sum(round((coalesce(cost, 0) * quantity)::numeric, 2)) AS cost
      FROM sale_items_with_costs
     WHERE sale_date >= p_from AND sale_date <= p_to AND (p_shop IS NULL OR shop_id::text = p_shop)
     GROUP BY 1
  )
  SELECT json_build_object(
    'sales', (SELECT coalesce(json_agg(h), '[]') FROM hours h),
    'cost', (SELECT coalesce(sum(cost), 0) FROM items),
    'top', (SELECT coalesce(json_agg(t), '[]') FROM (SELECT item, total FROM items ORDER BY total DESC NULLS LAST, item LIMIT 5) t));
$function$;
CREATE INDEX IF NOT EXISTS activity_logs_created_at ON public.activity_logs (created_at);

-- ---------------------------------------------------------------------------------------------
-- Admin pages (Dec 2026): tables the old site kept elsewhere, and server-side work for the pages.
-- ---------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.measurements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, abbreviation text, description text,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.product_modifiers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, options text, price_change numeric NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active', created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.inventory_counts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), count_number text NOT NULL, count_date date NOT NULL DEFAULT current_date,
  shop_id uuid, shop_name text, category text, status text NOT NULL DEFAULT 'Draft', notes text,
  created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz);
CREATE TABLE IF NOT EXISTS public.inventory_count_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), count_id uuid NOT NULL REFERENCES public.inventory_counts (id) ON DELETE CASCADE,
  product_id uuid, product_name text, expected bigint, counted bigint, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS inventory_count_items_count ON public.inventory_count_items (count_id);
CREATE TABLE IF NOT EXISTS public.production_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), production_id uuid NOT NULL REFERENCES public.productions (id) ON DELETE CASCADE,
  product_id uuid, product_name text, quantity bigint NOT NULL, unit_cost numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.staff_commissions (
  employee_id uuid PRIMARY KEY, rate numeric NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS inventory_history_date ON public.inventory_history (transaction_date);
CREATE INDEX IF NOT EXISTS access_logs_login ON public.access_logs (login_time);
CREATE INDEX IF NOT EXISTS sales_employee ON public.sales (employee_id);

-- Tills find a cashier by PIN: two active cashiers must never share one.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.employees WHERE status = 'active' AND pin IS NOT NULL GROUP BY pin HAVING count(*) > 1) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS employees_active_pin ON public.employees (pin) WHERE status = 'active';
  END IF;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['measurements', 'product_modifiers', 'inventory_counts', 'inventory_count_items', 'production_items',
                           'staff_commissions', 'purchase_orders', 'purchase_order_items', 'purchase_return_notes',
                           'purchase_return_note_items', 'productions', 'customers', 'roles', 'role_permissions', 'taxes',
                           'charges', 'currencies', 'receipt_designs', 'pricing_plans', 'suspicious_reports', 'access_logs',
                           'product_classification_codes']
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS zz_notify_change ON public.%I', t);
      EXECUTE format('CREATE TRIGGER zz_notify_change AFTER INSERT OR UPDATE OR DELETE ON public.%I
                      FOR EACH STATEMENT EXECUTE FUNCTION public.notify_change()', t);
    END IF;
  END LOOP;
END $$;

-- Moves stock in one go: [{product_id, shop_id, change}] or [{product_id, shop_id, set_to}].
-- Adds to the history and lets the total-stock trigger update products.in_stock. All or nothing.
CREATE OR REPLACE FUNCTION public.move_stock(p_moves jsonb, p_type text, p_ref text)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path = public, pg_catalog
AS $function$
DECLARE
  m jsonb; v_product uuid; v_shop uuid; v_change bigint; v_now bigint; n integer := 0;
BEGIN
  FOR m IN SELECT * FROM jsonb_array_elements(p_moves) LOOP
    v_product := (m->>'product_id')::uuid;
    v_shop := (m->>'shop_id')::uuid;
    SELECT in_stock INTO v_now FROM product_shop_stock WHERE product_id = v_product AND shop_id = v_shop ORDER BY id LIMIT 1 FOR UPDATE;
    v_change := CASE WHEN m ? 'set_to' THEN (m->>'set_to')::bigint - coalesce(v_now, 0) ELSE (m->>'change')::bigint END;
    CONTINUE WHEN v_change = 0;
    IF FOUND THEN
      UPDATE product_shop_stock SET in_stock = coalesce(in_stock, 0) + v_change, updated_at = now()
       WHERE id = (SELECT id FROM product_shop_stock WHERE product_id = v_product AND shop_id = v_shop ORDER BY id LIMIT 1);
    ELSE
      INSERT INTO product_shop_stock (product_id, shop_id, in_stock, price, updated_at)
        SELECT v_product, v_shop, v_change, p.price, now() FROM products p WHERE p.id = v_product;
    END IF;
    INSERT INTO inventory_history (transaction_date, product_id, shop_id, transaction_type, transaction_ref, additions, deductions)
      VALUES (now(), v_product, v_shop, p_type, p_ref, greatest(v_change, 0), greatest(-v_change, 0));
    n := n + 1;
  END LOOP;
  RETURN n;
END;
$function$;

-- New selling prices: [{id, price}]. Without a shop: the product's price and every shop's price
-- (the tills sell at the shop price). With a shop: only that shop's price.
CREATE OR REPLACE FUNCTION public.set_product_prices(p_items jsonb, p_shop uuid DEFAULT NULL)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path = public, pg_catalog
AS $function$
DECLARE n integer;
BEGIN
  IF p_shop IS NULL THEN
    UPDATE products p SET price = (i->>'price')::numeric, updated_at = now()
      FROM jsonb_array_elements(p_items) i WHERE p.id = (i->>'id')::uuid;
    GET DIAGNOSTICS n = ROW_COUNT;
    UPDATE product_shop_stock s SET price = (i->>'price')::numeric, updated_at = now()
      FROM jsonb_array_elements(p_items) i WHERE s.product_id = (i->>'id')::uuid;
  ELSE
    UPDATE product_shop_stock s SET price = (i->>'price')::numeric, updated_at = now()
      FROM jsonb_array_elements(p_items) i WHERE s.product_id = (i->>'id')::uuid AND s.shop_id = p_shop;
    GET DIAGNOSTICS n = ROW_COUNT;
  END IF;
  RETURN n;
END;
$function$;

-- Everything the sales reports show, for one period (and optionally one shop), in one answer.
CREATE OR REPLACE FUNCTION public.report_sales(p_from timestamptz, p_to timestamptz, p_shop text DEFAULT NULL)
 RETURNS json
 LANGUAGE sql
 STABLE
 SET search_path = public, pg_catalog
AS $function$
  WITH r AS (
    SELECT tr.id, tr.amount, tr.date_time, tr.sale_id, tr.payment_type::text AS payment_type, s.payment_method, s.employee_id
      FROM transaction_receipts tr LEFT JOIN sales s ON s.id = tr.sale_id
     WHERE tr.date_time >= p_from AND tr.date_time <= p_to AND (p_shop IS NULL OR tr.shop_id::text = p_shop)
  ), i AS (
    SELECT product_id, coalesce(nullif(product_name, ''), 'Unknown Product') AS product,
           coalesce(nullif(product_category, ''), 'Uncategorised') AS category,
           quantity, round((unit_price * quantity)::numeric, 2) AS gross, round((coalesce(cost, 0) * quantity)::numeric, 2) AS cost,
           (sale_date AT TIME ZONE 'Africa/Harare')::date AS day
      FROM sale_items_with_costs
     WHERE sale_date >= p_from AND sale_date <= p_to AND (p_shop IS NULL OR shop_id::text = p_shop)
  )
  SELECT json_build_object(
    'days', (SELECT coalesce(json_agg(d ORDER BY d.day), '[]') FROM (
        SELECT x.day, coalesce(rr.receipts, 0) AS receipts, coalesce(rr.gross, 0) AS gross, coalesce(ii.cost, 0) AS cost,
               coalesce(ii.items, 0) AS items
          FROM (SELECT (date_time AT TIME ZONE 'Africa/Harare')::date AS day FROM r UNION SELECT day FROM i) x
          LEFT JOIN (SELECT (date_time AT TIME ZONE 'Africa/Harare')::date AS day, count(*) AS receipts, sum(amount) AS gross FROM r GROUP BY 1) rr USING (day)
          LEFT JOIN (SELECT day, sum(cost) AS cost, sum(quantity) AS items FROM i GROUP BY 1) ii USING (day)) d),
    'products', (SELECT coalesce(json_agg(p), '[]') FROM (
        SELECT product_id, product, category, sum(quantity) AS qty, sum(gross) AS gross, sum(cost) AS cost
          FROM i GROUP BY 1, 2, 3 ORDER BY 5 DESC) p),
    'payments', (SELECT coalesce(json_agg(p ORDER BY p.total DESC), '[]') FROM (
        SELECT coalesce(nullif(payment_method, ''), payment_type, 'Unknown') AS method, count(*) AS receipts, sum(amount) AS total
          FROM r GROUP BY 1) p),
    'employees', (SELECT coalesce(json_agg(e ORDER BY e.total DESC), '[]') FROM (
        SELECT employee_id, count(*) AS receipts, sum(amount) AS total FROM r GROUP BY 1) e));
$function$;

-- Till sessions (access_logs) with the sales the cashier made during each one.
CREATE OR REPLACE FUNCTION public.report_shifts(p_from timestamptz, p_to timestamptz, p_shop text DEFAULT NULL)
 RETURNS json
 LANGUAGE sql
 STABLE
 SET search_path = public, pg_catalog
AS $function$
  SELECT coalesce(json_agg(x ORDER BY x.login_time DESC), '[]') FROM (
    SELECT a.id, a.employee_id, a.shop_id, a.login_time, a.logout_time, t.receipts, t.total
      FROM access_logs a
      CROSS JOIN LATERAL (
        SELECT count(*) AS receipts, coalesce(sum(tr.amount), 0) AS total
          FROM transaction_receipts tr JOIN sales s ON s.id = tr.sale_id
         WHERE s.employee_id = a.employee_id AND tr.shop_id = a.shop_id AND tr.date_time >= a.login_time
           AND tr.date_time < coalesce(a.logout_time,
                 (SELECT min(b.login_time) FROM access_logs b WHERE b.employee_id = a.employee_id AND b.login_time > a.login_time),
                 a.login_time + interval '16 hours')) t
     WHERE a.login_time >= p_from AND a.login_time <= p_to AND (p_shop IS NULL OR a.shop_id::text = p_shop)) x;
$function$;

-- Products whose total stock differs from the sum of their shops' stock.
CREATE OR REPLACE FUNCTION public.report_stock_mismatches()
 RETURNS json
 LANGUAGE sql
 STABLE
 SET search_path = public, pg_catalog
AS $function$
  SELECT coalesce(json_agg(x ORDER BY x.name), '[]') FROM (
    SELECT p.id, p.name, p.code, coalesce(p.in_stock, 0) AS total, coalesce(sum(s.in_stock), 0) AS shops
      FROM products p LEFT JOIN product_shop_stock s ON s.product_id = p.id
     GROUP BY p.id HAVING coalesce(p.in_stock, 0) <> coalesce(sum(s.in_stock), 0)) x;
$function$;

-- Running costs (rent, wages, ...) for the Profit & Loss statement. No shop = shared by all shops.
CREATE TABLE IF NOT EXISTS public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_date date NOT NULL DEFAULT current_date,
  shop_id uuid REFERENCES public.shops (id) ON DELETE SET NULL,
  category text NOT NULL,
  description text,
  amount numeric(12, 2) NOT NULL CHECK (amount >= 0),
  payment_method text,
  reference text,
  recurring boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS expenses_date ON public.expenses (expense_date);
DROP TRIGGER IF EXISTS zz_notify_change ON public.expenses;
CREATE TRIGGER zz_notify_change AFTER INSERT OR UPDATE OR DELETE ON public.expenses
  FOR EACH STATEMENT EXECUTE FUNCTION public.notify_change();

-- Profit & Loss for one period (and optionally one shop). Days are Zimbabwe days.
-- Sales come from the receipts, cost of goods from the sale lines (cost when sold), stock losses
-- from adjustments and counts (valued at today's cost), expenses from the expenses table
-- (with a shop: that shop's and the shared ones, told apart by shop_id).
CREATE OR REPLACE FUNCTION public.report_pnl(p_from timestamptz, p_to timestamptz, p_shop text DEFAULT NULL)
 RETURNS json
 LANGUAGE sql
 STABLE
AS $function$
  WITH r AS (
    SELECT (date_time AT TIME ZONE 'Africa/Harare')::date AS day, shop_id, amount
      FROM transaction_receipts
     WHERE date_time >= p_from AND date_time <= p_to AND (p_shop IS NULL OR shop_id::text = p_shop)
  ), i AS (
    SELECT (sale_date AT TIME ZONE 'Africa/Harare')::date AS day, shop_id, product_id,
           coalesce(nullif(product_name, ''), 'Unknown product') AS product,
           coalesce(nullif(product_category, ''), 'Uncategorised') AS category,
           quantity, unit_price * quantity AS sales, coalesce(cost, 0) * quantity AS cogs, coalesce(cost, 0) = 0 AS no_cost
      FROM sale_items_with_costs
     WHERE sale_date >= p_from AND sale_date <= p_to AND (p_shop IS NULL OR shop_id::text = p_shop)
  ), l AS (
    SELECT (h.transaction_date AT TIME ZONE 'Africa/Harare')::date AS day, h.shop_id, h.transaction_type AS type,
           (coalesce(h.deductions, 0) - coalesce(h.additions, 0)) * coalesce(p.cost, 0) AS value
      FROM inventory_history h LEFT JOIN products p ON p.id = h.product_id
     WHERE h.transaction_type IN ('Stock Adjustment', 'Stock Count')
       AND h.transaction_date >= p_from AND h.transaction_date <= p_to
       AND (p_shop IS NULL OR h.shop_id::text = p_shop)
  ), e AS (
    SELECT expense_date AS day, shop_id, category, amount
      FROM expenses
     WHERE expense_date >= (p_from AT TIME ZONE 'Africa/Harare')::date
       AND expense_date <= (p_to AT TIME ZONE 'Africa/Harare')::date
       AND (p_shop IS NULL OR shop_id IS NULL OR shop_id::text = p_shop)
  )
  SELECT json_build_object(
    'sales_days', (SELECT coalesce(json_agg(x ORDER BY x.day), '[]') FROM (
        SELECT day, count(*) AS receipts, round(sum(amount), 2) AS sales FROM r GROUP BY day) x),
    'cost_days', (SELECT coalesce(json_agg(x ORDER BY x.day), '[]') FROM (
        SELECT day, round(sum(cogs), 2) AS cogs, sum(quantity) AS items FROM i GROUP BY day) x),
    'loss_days', (SELECT coalesce(json_agg(x ORDER BY x.day), '[]') FROM (
        SELECT day, round(sum(value), 2) AS value FROM l GROUP BY day) x),
    'losses', (SELECT coalesce(json_agg(x ORDER BY x.value DESC), '[]') FROM (
        SELECT type, round(sum(value) FILTER (WHERE value > 0), 2) AS lost, round(-sum(value) FILTER (WHERE value < 0), 2) AS found,
               round(sum(value), 2) AS value, count(*) AS lines FROM l GROUP BY type) x),
    'expenses', (SELECT coalesce(json_agg(x ORDER BY x.day), '[]') FROM (
        SELECT day, shop_id, category, round(sum(amount), 2) AS amount FROM e GROUP BY day, shop_id, category) x),
    'shops', (SELECT coalesce(json_agg(x ORDER BY x.sales DESC), '[]') FROM (
        SELECT coalesce(a.shop_id, b.shop_id) AS shop_id, coalesce(a.receipts, 0) AS receipts, coalesce(a.sales, 0) AS sales,
               coalesce(b.cogs, 0) AS cogs, coalesce(b.items, 0) AS items, coalesce(c.losses, 0) AS losses
          FROM (SELECT shop_id, count(*) AS receipts, round(sum(amount), 2) AS sales FROM r GROUP BY shop_id) a
          FULL JOIN (SELECT shop_id, round(sum(cogs), 2) AS cogs, sum(quantity) AS items FROM i GROUP BY shop_id) b USING (shop_id)
          LEFT JOIN (SELECT shop_id, round(sum(value), 2) AS losses FROM l GROUP BY shop_id) c
                 ON c.shop_id = coalesce(a.shop_id, b.shop_id)) x),
    'categories', (SELECT coalesce(json_agg(x ORDER BY x.sales DESC), '[]') FROM (
        SELECT category, count(DISTINCT product_id) AS products, sum(quantity) AS qty,
               round(sum(sales), 2) AS sales, round(sum(cogs), 2) AS cogs FROM i GROUP BY category) x),
    'products', (SELECT coalesce(json_agg(x), '[]') FROM (
        SELECT product_id, product, category, sum(quantity) AS qty, round(sum(sales), 2) AS sales, round(sum(cogs), 2) AS cogs
          FROM i GROUP BY product_id, product, category) x),
    'no_cost', (SELECT json_build_object('lines', count(*), 'sales', round(coalesce(sum(sales), 0), 2)) FROM i WHERE no_cost),
    'stock_value', (SELECT round(coalesce(sum(greatest(s.in_stock, 0) * coalesce(p.cost, 0)), 0), 2)
                      FROM product_shop_stock s JOIN products p ON p.id = s.product_id
                     WHERE p_shop IS NULL OR s.shop_id::text = p_shop));
$function$;

-- POS app (anon): read everything; write only the tables it writes today
RESET ROLE;
GRANT USAGE ON SCHEMA public TO anon;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO anon;
GRANT INSERT ON access_logs, activity_logs, cashier_messages, transaction_receipts TO anon;
GRANT UPDATE (logout_time, shop_id) ON access_logs TO anon;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.handle_pos_sale(text, jsonb, text, numeric, text, text, text, timestamptz) TO anon;
GRANT EXECUTE ON FUNCTION public.login(text, text) TO anon, web_anon;
GRANT EXECUTE ON FUNCTION public.check_session(), public.reset_password(text, text) TO anon, web_anon, admin_user;
GRANT EXECUTE ON FUNCTION public.change_password(text, text) TO admin_user;

-- Admin website (admin_user): full access to the data, plus its functions
GRANT USAGE ON SCHEMA public TO admin_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO admin_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO admin_user;
GRANT EXECUTE ON FUNCTION public.recalculate_product_stock(uuid), public.increment_supplier_stats(uuid, numeric),
  public.dashboard_stats(timestamptz, timestamptz, timestamptz, timestamptz, text),
  public.move_stock(jsonb, text, text), public.set_product_prices(jsonb, uuid),
  public.report_sales(timestamptz, timestamptz, text), public.report_shifts(timestamptz, timestamptz, text),
  public.report_stock_mismatches(), public.report_pnl(timestamptz, timestamptz, text),
  public.handle_pos_sale(text, jsonb, text, numeric, text, text, text, timestamptz) TO admin_user;

COMMIT;
NOTIFY pgrst, 'reload schema';
