-- Task 5.3: batch expense creation must be one database transaction.
CREATE OR REPLACE FUNCTION create_expenses_batch(
  p_trip_id uuid,
  p_expense_date date,
  p_expenses jsonb,
  p_user_id uuid
) RETURNS jsonb AS $$
DECLARE
  item jsonb;
  item_index int;
  v_expense_id uuid;
  amount bigint;
  share_count int;
  member_count int;
  base_share bigint;
  remainder int;
  shares_json jsonb;
  result jsonb := '[]'::jsonb;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM trip_members WHERE trip_id = p_trip_id AND user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'NOT_TRIP_MEMBER';
  END IF;

  IF jsonb_typeof(p_expenses) <> 'array' OR jsonb_array_length(p_expenses) = 0 THEN
    RAISE EXCEPTION 'INVALID_EXPENSE:0';
  END IF;

  -- Any new expense invalidates confirmations for that day.
  DELETE FROM daily_bill_confirmations
  WHERE trip_id = p_trip_id AND bill_date = p_expense_date;

  FOR item, item_index IN
    SELECT value, (ordinality - 1)::int
    FROM jsonb_array_elements(p_expenses) WITH ORDINALITY
  LOOP
    BEGIN
      amount := (item->>'amount_cents')::bigint;
      share_count := jsonb_array_length(item->'shares');

      IF amount <= 0
         OR coalesce(trim(item->>'title'), '') = ''
         OR share_count = 0
         OR (item->>'category') NOT IN ('food','transport','ticket','lodging','shopping','other')
         OR coalesce(item->>'source', 'manual') NOT IN ('manual','itinerary') THEN
        RAISE EXCEPTION 'invalid fields';
      END IF;

      SELECT count(DISTINCT share->>'user_id') INTO member_count
      FROM jsonb_array_elements(item->'shares') AS share
      JOIN trip_members tm
        ON tm.trip_id = p_trip_id AND tm.user_id = (share->>'user_id')::uuid;

      IF member_count <> share_count OR NOT EXISTS (
        SELECT 1 FROM trip_members
        WHERE trip_id = p_trip_id AND user_id = (item->>'payer_id')::uuid
      ) THEN
        RAISE EXCEPTION 'invalid members';
      END IF;

      INSERT INTO expenses (
        trip_id, payer_id, expense_date, category, title,
        amount_cents, currency, source
      ) VALUES (
        p_trip_id,
        (item->>'payer_id')::uuid,
        p_expense_date,
        item->>'category',
        trim(item->>'title'),
        amount,
        coalesce(item->>'currency', 'CNY'),
        coalesce(item->>'source', 'manual')
      ) RETURNING id INTO v_expense_id;

      base_share := amount / share_count;
      remainder := (amount % share_count)::int;

      WITH ordered AS (
        SELECT
          (share->>'user_id')::uuid AS user_id,
          row_number() OVER (ORDER BY share->>'user_id') AS position
        FROM jsonb_array_elements(item->'shares') AS share
      ), inserted AS (
        INSERT INTO expense_shares (expense_id, user_id, share_cents)
        SELECT v_expense_id, user_id, base_share + CASE WHEN position <= remainder THEN 1 ELSE 0 END
        FROM ordered
        RETURNING user_id, share_cents
      )
      SELECT jsonb_agg(
        jsonb_build_object('user_id', user_id, 'share_cents', share_cents)
        ORDER BY user_id
      ) INTO shares_json
      FROM inserted;

      result := result || jsonb_build_array(
        jsonb_build_object(
          'id', v_expense_id,
          'trip_id', p_trip_id,
          'expense_date', p_expense_date,
          'category', item->>'category',
          'title', trim(item->>'title'),
          'amount_cents', amount,
          'currency', coalesce(item->>'currency', 'CNY'),
          'payer_id', item->>'payer_id',
          'source', coalesce(item->>'source', 'manual'),
          'shares', shares_json
        )
      );
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'INVALID_EXPENSE:%', item_index;
    END;
  END LOOP;

  RETURN result;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
