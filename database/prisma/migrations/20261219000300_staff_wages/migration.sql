CREATE TABLE wage_plans (
  id uuid PRIMARY KEY, shop_id uuid NOT NULL, employee_id uuid NOT NULL, actor_id uuid NOT NULL,
  effective date NOT NULL, daily bigint CHECK (daily > 0), rates jsonb NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  FOREIGN KEY(shop_id,employee_id) REFERENCES users(shop_id,id),
  FOREIGN KEY(shop_id,actor_id) REFERENCES users(shop_id,id)
);
CREATE INDEX wage_plans_shop_id_employee_id_effective_id_idx ON wage_plans(shop_id,employee_id,effective,id);
CREATE TABLE wage_entries (
  id uuid PRIMARY KEY, shop_id uuid NOT NULL, employee_id uuid NOT NULL, actor_id uuid NOT NULL,
  date date NOT NULL, kind text NOT NULL CHECK(kind IN ('piece','day','payment','credit','deduction')),
  amount bigint NOT NULL CHECK(amount <> 0 AND (amount < 0) = (kind IN ('payment','deduction'))),
  note text NOT NULL, piece_id uuid UNIQUE, created_at timestamptz(3) NOT NULL DEFAULT now(),
  CHECK ((kind='piece') = (piece_id IS NOT NULL)),
  FOREIGN KEY(shop_id,employee_id) REFERENCES users(shop_id,id),
  FOREIGN KEY(shop_id,actor_id) REFERENCES users(shop_id,id),
  FOREIGN KEY(shop_id,piece_id) REFERENCES pieces(shop_id,id)
);
CREATE INDEX wage_entries_shop_id_employee_id_date_id_idx ON wage_entries(shop_id,employee_id,date,id);
CREATE UNIQUE INDEX wage_entries_day ON wage_entries(shop_id,employee_id,date) WHERE kind='day';
ALTER TABLE wage_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE wage_plans FORCE ROW LEVEL SECURITY;
ALTER TABLE wage_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE wage_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY shop_isolation ON wage_plans TO tailor_app USING(shop_id=current_shop_id()) WITH CHECK(shop_id=current_shop_id());
CREATE POLICY shop_isolation ON wage_entries TO tailor_app USING(shop_id=current_shop_id()) WITH CHECK(shop_id=current_shop_id());
GRANT SELECT,INSERT ON wage_entries,wage_plans TO tailor_app;
WITH granted AS (
 INSERT INTO role_permissions(shop_id,role_id,permission_key)
 SELECT shop_id,id,'wages.manage' FROM roles WHERE starter_key IN ('super_admin','owner') AND version=1
 ON CONFLICT DO NOTHING RETURNING shop_id,role_id
)
UPDATE roles r SET version=version+1,updated_at=now() FROM granted g WHERE r.shop_id=g.shop_id AND r.id=g.role_id;
