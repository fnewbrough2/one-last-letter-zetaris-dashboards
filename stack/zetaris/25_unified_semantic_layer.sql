-- North Pole Unified Semantic Layer (3 views in 1 Unified Semantic Layer entity: lightning.metastore.northpole_gov.command).
-- Spikes U1 (3 tables in 1 Unified Semantic Layer entity) and U2 (Kafka streaming aggregation inside Unified Semantic Layer) both passed on Zetaris 2.4.3.1.
-- JDBC subqueries use AgileTek's proven SELECT DISTINCT ... OVER (PARTITION BY ...) pattern to avoid
-- Spark NativeAggregate alias pushdown issues inside Unified Semantic Layer views. SYNTHETIC.

CREATE NAMESPACE lightning.metastore.northpole_gov;;

COMPILE USL command
DEPLOY NAMESPACE lightning.metastore.northpole_gov
DDL
CREATE TABLE north_pole_command_summary (
  region_code          varchar(16),
  sectors              bigint,
  recipients_total     bigint,
  wishes_received      bigint,
  wishes_matched_pct   double,
  mail_backlog         bigint,
  units_on_hand        bigint,
  units_queued         bigint,
  units_blocked        bigint,
  build_coverage_pct   double,
  elves_on_shift       bigint,
  nice_households_pct  double
);
CREATE TABLE sleigh_sector_readiness (
  sector_id            varchar(16),
  sector_name          varchar(120),
  sector_group         varchar(32),
  region_code          varchar(16),
  sleigh_id            varchar(16),
  recipient_count      bigint,
  households_cached    bigint,
  chimneys_blocked     bigint,
  chimneys_narrow      bigint,
  payload_kg_planned   double,
  active_alerts        bigint,
  max_alert_severity   int,
  reroute_required     boolean,
  latest_airspeed_kts  double
);
CREATE TABLE recipient_delivery_manifest (
  household_id         varchar(16),
  recipient_name       varchar(120),
  street_address       varchar(160),
  sector_id            varchar(16),
  sector_group         varchar(32),
  route_id             varchar(16),
  stop_seq             int,
  chimney_clearance_cm int,
  chimney_status       varchar(16),
  payload_kg           double,
  gifts_count          bigint,
  eta_utc              timestamp,
  nice_score           double,
  naughty_flag         boolean,
  behaviour_notes      varchar(255)
); ;;

ACTIVATE USL TABLE lightning.metastore.northpole_gov.command.north_pole_command_summary AS
SELECT
  CAST(sec.region_code AS varchar(16)) AS region_code,
  CAST(sec.sectors AS bigint) AS sectors,
  CAST(sec.recipients_total AS bigint) AS recipients_total,
  CAST(COALESCE(wsh.wishes_received, 0) AS bigint) AS wishes_received,
  CAST(ROUND(COALESCE(wsh.wishes_matched_pct, 0.0), 1) AS double) AS wishes_matched_pct,
  CAST(COALESCE(hub.mail_backlog, 0) AS bigint) AS mail_backlog,
  CAST(COALESCE(inv.total_on_hand, 0) / 12 AS bigint) AS units_on_hand,
  CAST(COALESCE(bq.units_queued, 0) AS bigint) AS units_queued,
  CAST(COALESCE(bq.units_blocked, 0) AS bigint) AS units_blocked,
  CAST(ROUND(CASE WHEN COALESCE(wsh.wishes_received, 0) > 0
       THEN LEAST(100.0, 100.0 * (COALESCE(bq.units_completed, 0) + COALESCE(inv.total_on_hand, 0) / 12.0) / wsh.wishes_received)
       ELSE 100.0 END, 1) AS double) AS build_coverage_pct,
  CAST(COALESCE(sh.elves_on_shift, 0) AS bigint) AS elves_on_shift,
  CAST(ROUND(COALESCE(nn.nice_pct, 0.0), 1) AS double) AS nice_households_pct
FROM (
  SELECT region_code, COUNT(*) AS sectors, SUM(recipient_count) AS recipients_total
  FROM NP_ROUTE_CACHE_S3.global_delivery_sectors
  GROUP BY region_code
) sec
LEFT JOIN (
  SELECT DISTINCT region_code, SUM(backlog_letters) OVER (PARTITION BY region_code) AS mail_backlog
  FROM NP_POST_OFFICES.regional_mail_hubs
) hub ON hub.region_code = sec.region_code
LEFT JOIN (
  SELECT DISTINCT h.region_code,
         COUNT(*) OVER (PARTITION BY h.region_code) AS wishes_received,
         100.0 * SUM(CASE WHEN w.wish_status IN ('MATCHED','QUEUED','FULFILLED') THEN 1 ELSE 0 END) OVER (PARTITION BY h.region_code) / COUNT(*) OVER (PARTITION BY h.region_code) AS wishes_matched_pct
  FROM NP_POST_OFFICES.wish_list_intake w
  JOIN NP_POST_OFFICES.regional_mail_hubs h ON h.hub_id = w.hub_id
) wsh ON wsh.region_code = sec.region_code
LEFT JOIN (
  SELECT DISTINCT region_code,
         SUM(units_queued) OVER (PARTITION BY region_code) AS units_queued,
         SUM(units_completed) OVER (PARTITION BY region_code) AS units_completed,
         SUM(CASE WHEN queue_status = 'BLOCKED' THEN units_queued ELSE 0 END) OVER (PARTITION BY region_code) AS units_blocked
  FROM NP_WORKSHOP_ERP.build_queues
) bq ON bq.region_code = sec.region_code
LEFT JOIN (
  SELECT region_code,
         100.0 * SUM(CASE WHEN naughty_flag = false THEN 1 ELSE 0 END) / COUNT(*) AS nice_pct
  FROM NP_NAUGHTY_NICE_S3.recipient_behaviour
  GROUP BY region_code
) nn ON nn.region_code = sec.region_code
CROSS JOIN (
  SELECT DISTINCT SUM(units_on_hand) OVER () AS total_on_hand FROM NP_WORKSHOP_ERP.toy_inventory
) inv
CROSS JOIN (
  SELECT DISTINCT COUNT(*) OVER () AS elves_on_shift FROM NP_WORKSHOP_ERP.elf_shifts WHERE shift_status = 'ON_SHIFT'
) sh;;

ACTIVATE USL TABLE lightning.metastore.northpole_gov.command.sleigh_sector_readiness AS
SELECT
  CAST(s.sector_id AS varchar(16)) AS sector_id,
  CAST(s.sector_name AS varchar(120)) AS sector_name,
  CAST(s.sector_group AS varchar(32)) AS sector_group,
  CAST(s.region_code AS varchar(16)) AS region_code,
  CAST(s.sleigh_id AS varchar(16)) AS sleigh_id,
  CAST(s.recipient_count AS bigint) AS recipient_count,
  CAST(COALESCE(wp.households_cached, 0) AS bigint) AS households_cached,
  CAST(COALESCE(wp.chimneys_blocked, 0) AS bigint) AS chimneys_blocked,
  CAST(COALESCE(wp.chimneys_narrow, 0) AS bigint) AS chimneys_narrow,
  CAST(ROUND(COALESCE(wp.payload_kg_planned, 0.0), 1) AS double) AS payload_kg_planned,
  CAST(COALESCE(wx.active_alerts, 0) AS bigint) AS active_alerts,
  CAST(COALESCE(wx.max_alert_severity, 0) AS int) AS max_alert_severity,
  CAST(COALESCE(wx.reroute_required, false) AS boolean) AS reroute_required,
  CAST(ROUND(COALESCE(tel.avg_airspeed_kts, 220.0), 1) AS double) AS latest_airspeed_kts
FROM NP_ROUTE_CACHE_S3.global_delivery_sectors s
LEFT JOIN (
  SELECT sector_id,
         COUNT(*) AS households_cached,
         SUM(CASE WHEN chimney_status = 'BLOCKED' THEN 1 ELSE 0 END) AS chimneys_blocked,
         SUM(CASE WHEN chimney_status = 'NARROW' THEN 1 ELSE 0 END) AS chimneys_narrow,
         SUM(payload_kg) AS payload_kg_planned
  FROM NP_ROUTE_CACHE_S3.route_waypoints
  WHERE route_id = 'PRIMARY'
  GROUP BY sector_id
) wp ON wp.sector_id = s.sector_id
LEFT JOIN (
  SELECT sector_id,
         COUNT(*) AS active_alerts,
         MAX(severity) AS max_alert_severity,
         MAX(CASE WHEN reroute_required = true THEN 1 ELSE 0 END) = 1 AS reroute_required
  FROM NP_WEATHER_STREAM.weather_alerts_stream
  GROUP BY sector_id
) wx ON wx.sector_id = s.sector_id
LEFT JOIN (
  SELECT sector_id, AVG(airspeed_kts) AS avg_airspeed_kts
  FROM NP_SLEIGH_STREAM.sleigh_telemetry_stream
  GROUP BY sector_id
) tel ON tel.sector_id = s.sector_id;;

ACTIVATE USL TABLE lightning.metastore.northpole_gov.command.recipient_delivery_manifest AS
SELECT
  CAST(r.household_id AS varchar(16)) AS household_id,
  CAST(r.recipient_name AS varchar(120)) AS recipient_name,
  CAST(r.street_address AS varchar(160)) AS street_address,
  CAST(r.sector_id AS varchar(16)) AS sector_id,
  CAST(r.sector_group AS varchar(32)) AS sector_group,
  CAST(w.route_id AS varchar(16)) AS route_id,
  CAST(w.stop_seq AS int) AS stop_seq,
  CAST(w.chimney_clearance_cm AS int) AS chimney_clearance_cm,
  CAST(w.chimney_status AS varchar(16)) AS chimney_status,
  CAST(w.payload_kg AS double) AS payload_kg,
  CAST(COALESCE(g.gifts_count, 0) AS bigint) AS gifts_count,
  CAST(w.eta_utc AS timestamp) AS eta_utc,
  CAST(r.nice_score AS double) AS nice_score,
  CAST(r.naughty_flag AS boolean) AS naughty_flag,
  CAST(r.behaviour_notes AS varchar(255)) AS behaviour_notes
FROM NP_NAUGHTY_NICE_S3.recipient_behaviour r
JOIN NP_ROUTE_CACHE_S3.route_waypoints w
  ON w.household_id = r.household_id AND w.route_id = 'PRIMARY'
LEFT JOIN (
  SELECT DISTINCT household_id, SUM(quantity) OVER (PARTITION BY household_id) AS gifts_count
  FROM NP_POST_OFFICES.wish_list_intake
) g ON g.household_id = r.household_id;;

UPDATE USL lightning.metastore.northpole_gov.command.north_pole_command_summary SET TABLE DESCRIPTION North Pole regional command summary across Workshop ERP, Regional Post, Naughty and Nice Registry, and Route Cache. SYNTHETIC.;;
UPDATE USL lightning.metastore.northpole_gov.command.sleigh_sector_readiness SET TABLE DESCRIPTION Sleigh sector readiness joining Route Cache waypoints with live Kafka weather alerts and sleigh telemetry. SYNTHETIC.;;
UPDATE USL lightning.metastore.northpole_gov.command.recipient_delivery_manifest SET TABLE DESCRIPTION Governed household delivery manifest across Naughty and Nice Registry, Route Cache, and Wish List Intake. SYNTHETIC.;;

SELECT COUNT(*) AS summary_regions FROM lightning.metastore.northpole_gov.command.north_pole_command_summary;;
SELECT COUNT(*) AS readiness_sectors FROM lightning.metastore.northpole_gov.command.sleigh_sector_readiness;;
SELECT COUNT(*) AS manifest_households FROM lightning.metastore.northpole_gov.command.recipient_delivery_manifest
