-- Business wallets are prepaid: the balance is the only spending rule.
--
-- Spending limits (per booking, daily, monthly) and the wallet freeze could only be set
-- through set_spending_limits / freeze_business_wallet / unfreeze_business_wallet, whose
-- one caller (the admin wallet page) was deleted on 2026-08-22. No account ever had a
-- limit or a freeze. This removes the checks from deduct_from_wallet, the freeze and limit
-- branches from the settings activity trigger, and the three admin functions.
--
-- The columns stay for now: code that still selects them may be deployed. A later
-- migration drops them once the app no longer reads them.

CREATE OR REPLACE FUNCTION public.deduct_from_wallet(
  p_business_account_id uuid,
  p_amount numeric,
  p_description text,
  p_booking_id uuid DEFAULT NULL::uuid,
  p_currency character varying DEFAULT 'AED'::character varying
)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_current_balance DECIMAL(12, 2);
  v_new_balance DECIMAL(12, 2);
  v_transaction_id UUID;
BEGIN
  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Deduction amount must be positive';
  END IF;

  -- Row lock: two bookings paid at once cannot both read the same balance.
  SELECT wallet_balance
  INTO v_current_balance
  FROM business_accounts
  WHERE id = p_business_account_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Business account not found';
  END IF;

  IF v_current_balance < p_amount THEN
    RAISE EXCEPTION 'Insufficient wallet balance. Current balance: %, Required: %',
      v_current_balance, p_amount;
  END IF;

  v_new_balance := v_current_balance - p_amount;

  UPDATE business_accounts
  SET
    wallet_balance = v_new_balance,
    updated_at = NOW()
  WHERE id = p_business_account_id;

  INSERT INTO wallet_transactions (
    business_account_id,
    transaction_type,
    amount,
    currency,
    description,
    balance_after,
    reference_id,
    metadata,
    created_by
  ) VALUES (
    p_business_account_id,
    'booking_deduction',
    -p_amount,
    p_currency,
    p_description,
    v_new_balance,
    p_booking_id,
    jsonb_build_object(
      'booking_id', p_booking_id,
      'deducted_at', NOW()
    ),
    'system'
  )
  RETURNING id INTO v_transaction_id;

  RETURN json_build_object(
    'success', true,
    'transaction_id', v_transaction_id,
    'previous_balance', v_current_balance,
    'new_balance', v_new_balance,
    'amount_deducted', p_amount
  );

EXCEPTION
  WHEN OTHERS THEN
    RAISE EXCEPTION 'Failed to deduct from wallet: %', SQLERRM;
END;
$function$;

CREATE OR REPLACE FUNCTION public.log_business_account_settings_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  a RECORD;
  v_changes jsonb;
BEGIN
  SELECT * INTO a FROM resolve_business_actor(NEW.id);

  v_changes := '{}'::jsonb;
  IF NEW.business_name IS DISTINCT FROM OLD.business_name THEN
    v_changes := v_changes || jsonb_build_object('business_name',
      jsonb_build_object('from', OLD.business_name, 'to', NEW.business_name)); END IF;
  IF NEW.business_email IS DISTINCT FROM OLD.business_email THEN
    v_changes := v_changes || jsonb_build_object('business_email',
      jsonb_build_object('from', OLD.business_email, 'to', NEW.business_email)); END IF;
  IF NEW.business_phone IS DISTINCT FROM OLD.business_phone THEN
    v_changes := v_changes || jsonb_build_object('business_phone',
      jsonb_build_object('from', OLD.business_phone, 'to', NEW.business_phone)); END IF;
  IF NEW.contact_person_name IS DISTINCT FROM OLD.contact_person_name THEN
    v_changes := v_changes || jsonb_build_object('contact_person_name',
      jsonb_build_object('from', OLD.contact_person_name, 'to', NEW.contact_person_name)); END IF;
  IF NEW.address IS DISTINCT FROM OLD.address THEN
    v_changes := v_changes || jsonb_build_object('address',
      jsonb_build_object('from', OLD.address, 'to', NEW.address)); END IF;
  IF NEW.city IS DISTINCT FROM OLD.city THEN
    v_changes := v_changes || jsonb_build_object('city',
      jsonb_build_object('from', OLD.city, 'to', NEW.city)); END IF;
  IF NEW.country_code IS DISTINCT FROM OLD.country_code THEN
    v_changes := v_changes || jsonb_build_object('country_code',
      jsonb_build_object('from', OLD.country_code, 'to', NEW.country_code)); END IF;

  IF v_changes <> '{}'::jsonb THEN
    PERFORM log_business_activity(
      p_business_account_id => NEW.id, p_action => 'settings.company_profile_updated',
      p_category => 'settings', p_actor_type => a.actor_type, p_actor_name => a.actor_name,
      p_actor_auth_user_id => a.actor_auth_user_id,
      p_actor_business_user_id => a.actor_business_user_id, p_actor_role => a.actor_role,
      p_severity => 'info', p_entity_type => 'setting', p_entity_id => NEW.id,
      p_entity_label => NEW.business_name, p_changes => v_changes);
  END IF;

  IF NEW.brand_name IS DISTINCT FROM OLD.brand_name THEN
    PERFORM log_business_activity(
      p_business_account_id => NEW.id, p_action => 'settings.brand_name_changed',
      p_category => 'settings', p_actor_type => a.actor_type, p_actor_name => a.actor_name,
      p_actor_auth_user_id => a.actor_auth_user_id,
      p_actor_business_user_id => a.actor_business_user_id, p_actor_role => a.actor_role,
      p_severity => 'info', p_entity_type => 'setting', p_entity_id => NEW.id,
      p_changes => jsonb_build_object('brand_name',
        jsonb_build_object('from', OLD.brand_name, 'to', NEW.brand_name)));
  END IF;

  IF NEW.theme_config IS DISTINCT FROM OLD.theme_config THEN
    PERFORM log_business_activity(
      p_business_account_id => NEW.id, p_action => 'settings.theme_colors_changed',
      p_category => 'settings', p_actor_type => a.actor_type, p_actor_name => a.actor_name,
      p_actor_auth_user_id => a.actor_auth_user_id,
      p_actor_business_user_id => a.actor_business_user_id, p_actor_role => a.actor_role,
      p_severity => 'info', p_entity_type => 'setting', p_entity_id => NEW.id,
      p_changes => jsonb_build_object('theme_config',
        jsonb_build_object('from', OLD.theme_config, 'to', NEW.theme_config)));
  END IF;

  IF NEW.quotation_number_prefix IS DISTINCT FROM OLD.quotation_number_prefix THEN
    PERFORM log_business_activity(
      p_business_account_id => NEW.id, p_action => 'settings.quotation_prefix_changed',
      p_category => 'settings', p_actor_type => a.actor_type, p_actor_name => a.actor_name,
      p_actor_auth_user_id => a.actor_auth_user_id,
      p_actor_business_user_id => a.actor_business_user_id, p_actor_role => a.actor_role,
      p_severity => 'important', p_entity_type => 'setting', p_entity_id => NEW.id,
      p_changes => jsonb_build_object('quotation_number_prefix',
        jsonb_build_object('from', OLD.quotation_number_prefix, 'to', NEW.quotation_number_prefix)));
  END IF;

  v_changes := '{}'::jsonb;
  IF NEW.preferred_currency IS DISTINCT FROM OLD.preferred_currency THEN
    v_changes := v_changes || jsonb_build_object('preferred_currency',
      jsonb_build_object('from', OLD.preferred_currency, 'to', NEW.preferred_currency)); END IF;
  IF NEW.payment_element_enabled IS DISTINCT FROM OLD.payment_element_enabled THEN
    v_changes := v_changes || jsonb_build_object('payment_element_enabled',
      jsonb_build_object('from', OLD.payment_element_enabled, 'to', NEW.payment_element_enabled)); END IF;
  IF NEW.save_payment_methods IS DISTINCT FROM OLD.save_payment_methods THEN
    v_changes := v_changes || jsonb_build_object('save_payment_methods',
      jsonb_build_object('from', OLD.save_payment_methods, 'to', NEW.save_payment_methods)); END IF;

  IF v_changes <> '{}'::jsonb THEN
    PERFORM log_business_activity(
      p_business_account_id => NEW.id, p_action => 'settings.payment_settings_updated',
      p_category => 'settings', p_actor_type => a.actor_type, p_actor_name => a.actor_name,
      p_actor_auth_user_id => a.actor_auth_user_id,
      p_actor_business_user_id => a.actor_business_user_id, p_actor_role => a.actor_role,
      p_severity => 'important', p_entity_type => 'setting', p_entity_id => NEW.id,
      p_changes => v_changes);
  END IF;

  IF NEW.notification_preferences IS DISTINCT FROM OLD.notification_preferences THEN
    PERFORM log_business_activity(
      p_business_account_id => NEW.id, p_action => 'settings.wallet_alerts_updated',
      p_category => 'settings', p_actor_type => a.actor_type, p_actor_name => a.actor_name,
      p_actor_auth_user_id => a.actor_auth_user_id,
      p_actor_business_user_id => a.actor_business_user_id, p_actor_role => a.actor_role,
      p_severity => 'info', p_entity_type => 'setting', p_entity_id => NEW.id,
      p_changes => jsonb_build_object('notification_preferences',
        jsonb_build_object('from', OLD.notification_preferences, 'to', NEW.notification_preferences)));
  END IF;

  IF NEW.custom_domain IS DISTINCT FROM OLD.custom_domain THEN
    PERFORM log_business_activity(
      p_business_account_id => NEW.id,
      p_action => CASE WHEN NEW.custom_domain IS NULL
                    THEN 'settings.domain_removed' ELSE 'settings.domain_added' END,
      p_category => 'settings', p_actor_type => a.actor_type, p_actor_name => a.actor_name,
      p_actor_auth_user_id => a.actor_auth_user_id,
      p_actor_business_user_id => a.actor_business_user_id, p_actor_role => a.actor_role,
      p_severity => 'important', p_entity_type => 'domain', p_entity_id => NEW.id,
      p_entity_label => COALESCE(NEW.custom_domain, OLD.custom_domain),
      p_changes => jsonb_build_object('custom_domain',
        jsonb_build_object('from', OLD.custom_domain, 'to', NEW.custom_domain)),
      p_metadata => jsonb_strip_nulls(jsonb_build_object(
        'domain', COALESCE(NEW.custom_domain, OLD.custom_domain),
        'was_verified', OLD.custom_domain_verified)));
  END IF;

  IF NEW.subdomain IS DISTINCT FROM OLD.subdomain THEN
    PERFORM log_business_activity(
      p_business_account_id => NEW.id, p_action => 'settings.subdomain_changed',
      p_category => 'settings', p_actor_type => a.actor_type, p_actor_name => a.actor_name,
      p_actor_auth_user_id => a.actor_auth_user_id,
      p_actor_business_user_id => a.actor_business_user_id, p_actor_role => a.actor_role,
      -- Every link using the old address stops working.
      p_severity => 'critical', p_entity_type => 'domain', p_entity_id => NEW.id,
      p_entity_label => NEW.subdomain,
      p_changes => jsonb_build_object('subdomain',
        jsonb_build_object('from', OLD.subdomain, 'to', NEW.subdomain)));
  END IF;

  RETURN NEW;

EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'account settings activity log failed: %', SQLERRM;
  RETURN NEW;
END;
$function$;

DROP FUNCTION public.set_spending_limits(uuid, uuid, numeric, numeric, numeric, boolean, text);
DROP FUNCTION public.freeze_business_wallet(uuid, uuid, text);
DROP FUNCTION public.unfreeze_business_wallet(uuid, uuid, text);
