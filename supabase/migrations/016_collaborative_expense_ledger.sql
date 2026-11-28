-- Trip expenses are a shared, live ledger. Any trip member may correct a row
-- before settlement; every mutation invalidates that day's confirmations and
-- daily settlement so nobody can approve stale numbers.
CREATE OR REPLACE FUNCTION save_trip_expense(
  p_expense_id uuid,
  p_trip_id uuid,
  p_expense_date date,
  p_category text,
  p_title text,
  p_amount_cents bigint,
  p_currency text,
  p_payer_id uuid,
  p_participant_ids uuid[]
) RETURNS jsonb AS $$
DECLARE
  v_expense_id uuid;
  v_old_date date;
  v_participants uuid[];
  v_share_count int;
  v_base_share bigint;
  v_remainder int;
  v_shares jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT is_trip_member(p_trip_id) THEN
    RAISE EXCEPTION 'NOT_TRIP_MEMBER';
  END IF;

  SELECT array_agg(DISTINCT participant_id ORDER BY participant_id)
  INTO v_participants
  FROM unnest(p_participant_ids) AS participant_id;
  v_share_count := coalesce(array_length(v_participants, 1), 0);

  IF p_amount_cents <= 0
     OR coalesce(trim(p_title), '') = ''
     OR length(trim(p_title)) > 120
     OR p_category NOT IN ('food','transport','ticket','lodging','shopping','other')
     OR v_share_count = 0
     OR coalesce(length(p_currency), 0) <> 3 THEN
    RAISE EXCEPTION 'INVALID_EXPENSE';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM trip_members WHERE trip_id = p_trip_id AND user_id = p_payer_id
  ) OR EXISTS (
    SELECT 1 FROM unnest(v_participants) participant_id
    WHERE NOT EXISTS (
      SELECT 1 FROM trip_members
      WHERE trip_id = p_trip_id AND user_id = participant_id
    )
  ) THEN
    RAISE EXCEPTION 'INVALID_EXPENSE_MEMBERS';
  END IF;

  IF p_expense_id IS NULL THEN
    INSERT INTO expenses (
      trip_id, payer_id, expense_date, category, title,
      amount_cents, currency, source, confirmed
    ) VALUES (
      p_trip_id, p_payer_id, p_expense_date, p_category, trim(p_title),
      p_amount_cents, upper(p_currency), 'manual', false
    ) RETURNING id INTO v_expense_id;
  ELSE
    SELECT expense_date INTO v_old_date
    FROM expenses
    WHERE id = p_expense_id AND trip_id = p_trip_id
    FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'EXPENSE_NOT_FOUND'; END IF;

    UPDATE expenses SET
      payer_id = p_payer_id,
      expense_date = p_expense_date,
      category = p_category,
      title = trim(p_title),
      amount_cents = p_amount_cents,
      currency = upper(p_currency),
      confirmed = false
    WHERE id = p_expense_id;
    v_expense_id := p_expense_id;
    DELETE FROM expense_shares WHERE expense_id = v_expense_id;
  END IF;

  v_base_share := p_amount_cents / v_share_count;
  v_remainder := (p_amount_cents % v_share_count)::int;
  WITH ordered AS (
    SELECT participant_id AS user_id,
           row_number() OVER (ORDER BY participant_id) AS position
    FROM unnest(v_participants) participant_id
  ), inserted AS (
    INSERT INTO expense_shares (expense_id, user_id, share_cents)
    SELECT v_expense_id, user_id,
           v_base_share + CASE WHEN position <= v_remainder THEN 1 ELSE 0 END
    FROM ordered
    RETURNING user_id, share_cents
  )
  SELECT jsonb_agg(
    jsonb_build_object('user_id', user_id, 'share_cents', share_cents)
    ORDER BY user_id
  ) INTO v_shares FROM inserted;

  DELETE FROM daily_bill_confirmations
  WHERE trip_id = p_trip_id
    AND bill_date IN (p_expense_date, coalesce(v_old_date, p_expense_date));
  DELETE FROM settlements
  WHERE trip_id = p_trip_id AND scope = 'daily'
    AND bill_date IN (p_expense_date, coalesce(v_old_date, p_expense_date));

  RETURN jsonb_build_object(
    'id', v_expense_id,
    'trip_id', p_trip_id,
    'expense_date', p_expense_date,
    'category', p_category,
    'title', trim(p_title),
    'amount_cents', p_amount_cents,
    'currency', upper(p_currency),
    'payer_id', p_payer_id,
    'expense_shares', v_shares
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION delete_trip_expense(
  p_expense_id uuid,
  p_trip_id uuid
) RETURNS void AS $$
DECLARE
  v_expense_date date;
BEGIN
  IF auth.uid() IS NULL OR NOT is_trip_member(p_trip_id) THEN
    RAISE EXCEPTION 'NOT_TRIP_MEMBER';
  END IF;

  SELECT expense_date INTO v_expense_date
  FROM expenses
  WHERE id = p_expense_id AND trip_id = p_trip_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'EXPENSE_NOT_FOUND'; END IF;

  DELETE FROM expenses WHERE id = p_expense_id;
  DELETE FROM daily_bill_confirmations
  WHERE trip_id = p_trip_id AND bill_date = v_expense_date;
  DELETE FROM settlements
  WHERE trip_id = p_trip_id AND scope = 'daily' AND bill_date = v_expense_date;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION save_trip_expense(uuid,uuid,date,text,text,bigint,text,uuid,uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION delete_trip_expense(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION save_trip_expense(uuid,uuid,date,text,text,bigint,text,uuid,uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION delete_trip_expense(uuid,uuid) TO authenticated;
