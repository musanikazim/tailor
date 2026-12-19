ALTER TABLE forms ADD COLUMN default_charge bigint CHECK (default_charge BETWEEN 0 AND 999999999999);
