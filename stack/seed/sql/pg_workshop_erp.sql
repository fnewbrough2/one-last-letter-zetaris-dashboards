-- Workshop ERP schema & COPY load (PostgreSQL 16). SYNTHETIC data.
CREATE TABLE IF NOT EXISTS toy_inventory (
  sku_id         varchar(16) NOT NULL,
  workshop_id    varchar(8)  NOT NULL,
  toy_name       varchar(120) NOT NULL,
  toy_category   varchar(40) NOT NULL,
  age_band       varchar(8)  NOT NULL,
  units_on_hand  integer     NOT NULL,
  units_reserved integer     NOT NULL,
  units_target   integer     NOT NULL,
  unit_weight_kg numeric(6,3) NOT NULL,
  reorder_point  integer     NOT NULL,
  last_updated   timestamp   NOT NULL,
  PRIMARY KEY (sku_id, workshop_id)
);

CREATE TABLE IF NOT EXISTS elf_shifts (
  shift_id     varchar(16) PRIMARY KEY,
  elf_id       varchar(12) NOT NULL,
  elf_name     varchar(80) NOT NULL,
  workshop_id  varchar(8)  NOT NULL,
  line_id      varchar(12) NOT NULL,
  shift_date   date        NOT NULL,
  shift_start  timestamp   NOT NULL,
  shift_hours  numeric(4,1) NOT NULL,
  units_built  integer     NOT NULL,
  defect_units integer     NOT NULL,
  shift_status varchar(12) NOT NULL
);

CREATE TABLE IF NOT EXISTS build_queues (
  queue_id        varchar(16) PRIMARY KEY,
  workshop_id     varchar(8)  NOT NULL,
  line_id         varchar(12) NOT NULL,
  sku_id          varchar(16) NOT NULL,
  region_code     varchar(8)  NOT NULL,
  units_queued    integer     NOT NULL,
  units_completed integer     NOT NULL,
  priority        smallint    NOT NULL,
  due_by          timestamp   NOT NULL,
  queue_status    varchar(12) NOT NULL,
  blocked_reason  varchar(80)
);

CREATE INDEX IF NOT EXISTS idx_elf_shifts_ws_status ON elf_shifts (workshop_id, shift_status);
CREATE INDEX IF NOT EXISTS idx_build_queues_region ON build_queues (region_code, queue_status);
CREATE INDEX IF NOT EXISTS idx_build_queues_sku ON build_queues (sku_id);

DO $$
BEGIN
  IF (SELECT COUNT(*) FROM toy_inventory) = 0 THEN
    COPY toy_inventory FROM '/seed/out/toy_inventory.csv' WITH (FORMAT csv, HEADER true);
  END IF;
  IF (SELECT COUNT(*) FROM elf_shifts) = 0 THEN
    COPY elf_shifts FROM '/seed/out/elf_shifts.csv' WITH (FORMAT csv, HEADER true);
  END IF;
  IF (SELECT COUNT(*) FROM build_queues) = 0 THEN
    COPY build_queues FROM '/seed/out/build_queues.csv' WITH (FORMAT csv, HEADER true, NULL '');
  END IF;
END $$;

SELECT 'toy_inventory' AS tbl, COUNT(*) AS n FROM toy_inventory
UNION ALL SELECT 'elf_shifts', COUNT(*) FROM elf_shifts
UNION ALL SELECT 'build_queues', COUNT(*) FROM build_queues;
