-- Source 3: Naughty and Nice Registry (Parquet on RustFS S3, read in place). SYNTHETIC.
CREATE LIGHTNING DATABASE NP_NAUGHTY_NICE_S3 DESCRIBE BY "Naughty and Nice Registry Parquet on local S3. SYNTHETIC. Queried in place.";;

CREATE LIGHTNING FILESTORE TABLE recipient_behaviour FROM NP_NAUGHTY_NICE_S3 FORMAT PARQUET OPTIONS (
  path "s3a://${NP_S3_BUCKET}/naughty_nice/",
  s3Endpoint "http://${NP_S3_HOST}:${NP_S3_INTERNAL_PORT}",
  useS3PathStyleAccess "true",
  awsAccessKeyId "${NP_S3_ROOT_USER}",
  awsSecretAccessKey "${NP_S3_ROOT_PASSWORD}",
  inferSchema "true");;

SELECT COUNT(*) AS recipient_behaviour FROM NP_NAUGHTY_NICE_S3.recipient_behaviour;;

-- Source 5: Global Delivery Sectors and Route Cache (Parquet working set on RustFS S3). SYNTHETIC.
CREATE LIGHTNING DATABASE NP_ROUTE_CACHE_S3 DESCRIBE BY "Global Delivery Sectors and Route Cache Parquet snapshot on local S3. SYNTHETIC.";;

CREATE LIGHTNING FILESTORE TABLE global_delivery_sectors FROM NP_ROUTE_CACHE_S3 FORMAT PARQUET OPTIONS (
  path "s3a://${NP_S3_BUCKET}/route_cache/global_delivery_sectors/",
  s3Endpoint "http://${NP_S3_HOST}:${NP_S3_INTERNAL_PORT}",
  useS3PathStyleAccess "true",
  awsAccessKeyId "${NP_S3_ROOT_USER}",
  awsSecretAccessKey "${NP_S3_ROOT_PASSWORD}",
  inferSchema "true");;

CREATE LIGHTNING FILESTORE TABLE route_waypoints FROM NP_ROUTE_CACHE_S3 FORMAT PARQUET OPTIONS (
  path "s3a://${NP_S3_BUCKET}/route_cache/route_waypoints/",
  s3Endpoint "http://${NP_S3_HOST}:${NP_S3_INTERNAL_PORT}",
  useS3PathStyleAccess "true",
  awsAccessKeyId "${NP_S3_ROOT_USER}",
  awsSecretAccessKey "${NP_S3_ROOT_PASSWORD}",
  inferSchema "true");;

SELECT COUNT(*) AS global_delivery_sectors FROM NP_ROUTE_CACHE_S3.global_delivery_sectors;;
SELECT SUM(recipient_count) AS global_recipients FROM NP_ROUTE_CACHE_S3.global_delivery_sectors;;
SELECT COUNT(*) AS route_waypoints FROM NP_ROUTE_CACHE_S3.route_waypoints;;

-- Source 4: Kafka Streaming (Sleigh Telemetry + Weather Alerts). SYNTHETIC.
REGISTER STREAMING DATASOURCE NP_SLEIGH_STREAM
INPUT_SOURCE KAFKA
INPUT_FORMAT JSON
INPUT_OPTIONS(
  inferSchema "false",
  kafka.bootstrap.servers "${NP_KAFKA_HOST}:${NP_KAFKA_INTERNAL_PORT}",
  kafka.topic "${NP_KAFKA_SLEIGH_TOPIC}",
  security.protocol "${NP_KAFKA_SECURITY_PROTOCOL}",
  startingOffsets "${NP_KAFKA_STARTING_OFFSETS}"
)
INPUT_SAMPLE
{"event_id": "TEL-0000001", "sleigh_id": "SL-01", "sector_id": "NA-0001", "event_ts": "2026-12-23T20:00:02Z", "lat": 56.1, "lon": -3.8, "altitude_m": 2200.0, "airspeed_kts": 225.5, "payload_kg": 24000.0, "reindeer_fatigue_pct": 18.5, "chimney_stops_done": 450, "synthetic": true};;

REGISTER STREAMING AGGREGATION ${NP_SLEIGH_STREAM_TABLE} FROM NP_SLEIGH_STREAM
OUTPUT_MODE APPEND
OUTPUT_FORMAT PARQUET
OUTPUT_OPTIONS(path "${NP_SLEIGH_STREAM_PATH}")
AS SELECT timestamp, json_body.* FROM NP_SLEIGH_STREAM;;

REGISTER STREAMING DATASOURCE NP_WEATHER_STREAM
INPUT_SOURCE KAFKA
INPUT_FORMAT JSON
INPUT_OPTIONS(
  inferSchema "false",
  kafka.bootstrap.servers "${NP_KAFKA_HOST}:${NP_KAFKA_INTERNAL_PORT}",
  kafka.topic "${NP_KAFKA_WEATHER_TOPIC}",
  security.protocol "${NP_KAFKA_SECURITY_PROTOCOL}",
  startingOffsets "${NP_KAFKA_STARTING_OFFSETS}"
)
INPUT_SAMPLE
{"alert_id": "WX-BASE-0001", "sector_id": "NA-0001", "sector_group": "NORTH_ATLANTIC", "event_ts": "2026-12-23T20:03:00Z", "alert_type": "FOG", "severity": 2, "wind_kts": 24.5, "visibility_m": 1800.0, "reroute_required": false, "synthetic": true};;

REGISTER STREAMING AGGREGATION ${NP_WEATHER_STREAM_TABLE} FROM NP_WEATHER_STREAM
OUTPUT_MODE APPEND
OUTPUT_FORMAT PARQUET
OUTPUT_OPTIONS(path "${NP_WEATHER_STREAM_PATH}")
AS SELECT timestamp, json_body.* FROM NP_WEATHER_STREAM;;

SHOW STREAMING DATASOURCE
