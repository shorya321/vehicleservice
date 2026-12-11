-- Wallet step 2: drop the spending-limit and freeze columns. Nothing reads them since
-- 20261209123038 (code 0cbb2ba1), which is deployed on both hosts.
--
-- trg_log_business_account_settings lists five of these columns in its UPDATE OF list.
-- Postgres refuses to drop a column a trigger depends on, and CASCADE would drop the whole
-- trigger and silently stop settings activity logging. So the trigger is dropped and
-- recreated with the same function and the remaining columns. Stripping the two stored
-- preference keys happens while it is absent, so no fake "wallet alerts updated" entry
-- lands in the business activity feed.

DROP TRIGGER trg_log_business_account_settings ON public.business_accounts;

UPDATE public.business_accounts
SET notification_preferences = notification_preferences - 'spending_limit_reached' - 'wallet_frozen'
WHERE notification_preferences ?| ARRAY['spending_limit_reached', 'wallet_frozen'];

ALTER TABLE public.business_accounts
  DROP COLUMN max_transaction_amount,
  DROP COLUMN max_daily_spend,
  DROP COLUMN max_monthly_spend,
  DROP COLUMN spending_limits_enabled,
  DROP COLUMN wallet_frozen,
  DROP COLUMN wallet_frozen_at,
  DROP COLUMN wallet_frozen_by,
  DROP COLUMN wallet_frozen_reason;

CREATE TRIGGER trg_log_business_account_settings
  AFTER UPDATE OF business_name, business_email, business_phone, contact_person_name, address,
    city, country_code, brand_name, theme_config, quotation_number_prefix, preferred_currency,
    payment_element_enabled, save_payment_methods, notification_preferences, custom_domain,
    subdomain
  ON public.business_accounts
  FOR EACH ROW EXECUTE FUNCTION public.log_business_account_settings_change();
