CREATE UNIQUE INDEX IF NOT EXISTS settlements_daily_unique
  ON settlements (trip_id, scope, bill_date)
  WHERE scope = 'daily';

CREATE UNIQUE INDEX IF NOT EXISTS settlements_final_unique
  ON settlements (trip_id, scope)
  WHERE scope = 'final';
