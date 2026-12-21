#!/usr/bin/env bash
# Load SYNTHETIC North Pole seed data into all 5 source systems (idempotent).
#   bash seed.sh            # all sources
#   bash seed.sh pg|mysql|s3|kafka
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"
if [[ ! -f .env ]]; then echo "Missing .env — run: python3 init_env.py" >&2; exit 2; fi
set -a
source .env
set +a

PG_C="${NP_PG_CONTAINER:-np-pg}"
MY_C="${NP_MYSQL_CONTAINER:-np-mysql}"
S3_C="${NP_S3_CONTAINER:-np-s3}"
KA_C="${NP_KAFKA_CONTAINER:-np-kafka}"
NET="${COMPOSE_PROJECT_NAME:-northpole-free}_default"

wait_for() {
  local label="$1"; shift
  for i in $(seq 1 90); do
    if "$@" >/dev/null 2>&1; then return 0; fi
    sleep 2
  done
  echo "timeout waiting for ${label}" >&2
  return 1
}

psql_exec() {
  local db="$1"; shift
  docker exec -i -e PGPASSWORD="$NP_PG_SUPERPASS" "$PG_C" \
    psql -q -U "$NP_PG_SUPERUSER" -v ON_ERROR_STOP=1 -d "$db" "$@"
}

mysql_exec() {
  docker exec -i -e MYSQL_PWD="$NP_MYSQL_ROOT_PASSWORD" "$MY_C" \
    mysql --local-infile=1 -uroot "$NP_MYSQL_DATABASE" "$@"
}

step="${1:-all}"

if [[ "$step" == all || "$step" == pg ]]; then
  wait_for postgres docker exec "$PG_C" pg_isready -U "$NP_PG_SUPERUSER" -d postgres
  psql_exec postgres -v ro_user="$NP_PG_RO_USER" -v ro_pw="$NP_PG_RO_PASSWORD" -f /seed/sql/pg_00_roles.sql
  psql_exec "$NP_PG_DATABASE" -f /seed/sql/pg_workshop_erp.sql
  psql_exec "$NP_PG_DATABASE" -v ro_user="$NP_PG_RO_USER" -f /seed/sql/pg_grants.sql
  echo "PostgreSQL seeded ($NP_PG_DATABASE)"
fi

if [[ "$step" == all || "$step" == mysql ]]; then
  wait_for mysql docker exec -e MYSQL_PWD="$NP_MYSQL_ROOT_PASSWORD" "$MY_C" mysql -uroot -e "SELECT 1"
  mysql_exec < "$ROOT/seed/sql/mysql_regional_post.sql"
  n_hubs="$(mysql_exec -N -e "SELECT COUNT(*) FROM regional_mail_hubs" | tr -d '[:space:]')"
  if [[ "$n_hubs" == "0" ]]; then
    mysql_exec <<'SQL'
LOAD DATA LOCAL INFILE '/seed/out/regional_mail_hubs.csv'
INTO TABLE regional_mail_hubs
FIELDS TERMINATED BY ',' OPTIONALLY ENCLOSED BY '"'
LINES TERMINATED BY '\n'
IGNORE 1 LINES;
SQL
  fi
  n_wishes="$(mysql_exec -N -e "SELECT COUNT(*) FROM wish_list_intake" | tr -d '[:space:]')"
  if [[ "$n_wishes" == "0" ]]; then
    mysql_exec <<'SQL'
LOAD DATA LOCAL INFILE '/seed/out/wish_list_intake.csv'
INTO TABLE wish_list_intake
FIELDS TERMINATED BY ',' OPTIONALLY ENCLOSED BY '"'
LINES TERMINATED BY '\n'
IGNORE 1 LINES;
SQL
  fi
  mysql_exec -e "CREATE USER IF NOT EXISTS '${NP_MYSQL_RO_USER}'@'%' IDENTIFIED BY '${NP_MYSQL_RO_PASSWORD}'; GRANT SELECT ON ${NP_MYSQL_DATABASE}.* TO '${NP_MYSQL_RO_USER}'@'%'; FLUSH PRIVILEGES;"
  mysql_exec -e "SELECT 'regional_post' AS db, (SELECT COUNT(*) FROM regional_mail_hubs) AS hubs, (SELECT COUNT(*) FROM wish_list_intake) AS wishes;"
fi

if [[ "$step" == all || "$step" == s3 ]]; then
  aws_s3() {
    timeout 60 docker run --rm --network "$NET" -v "$ROOT/seed/out:/out:ro" \
      -e AWS_ACCESS_KEY_ID="$NP_S3_ROOT_USER" -e AWS_SECRET_ACCESS_KEY="$NP_S3_ROOT_PASSWORD" -e AWS_DEFAULT_REGION="${NP_S3_REGION:-us-east-1}" \
      amazon/aws-cli --cli-connect-timeout 5 --cli-read-timeout 30 --endpoint-url "http://${S3_C}:9000" "$@"
  }
  s3_ok=0
  for i in $(seq 1 12); do
    if aws_s3 s3 ls >/dev/null 2>&1; then s3_ok=1; break; fi
    sleep 2
  done
  if [[ "$s3_ok" != 1 ]]; then echo "RustFS not reachable on ${NET} (${S3_C}:9000)" >&2; exit 1; fi
  aws_s3 s3 ls "s3://${NP_S3_BUCKET}" >/dev/null 2>&1 || aws_s3 s3 mb "s3://${NP_S3_BUCKET}" >/dev/null
  for p in 1 2 3 4; do
    aws_s3 s3 cp --only-show-errors "/out/naughty_nice/recipient_behaviour_part${p}.parquet" "s3://${NP_S3_BUCKET}/naughty_nice/recipient_behaviour_part${p}.parquet"
  done
  aws_s3 s3 cp --only-show-errors "/out/route_cache/global_delivery_sectors.parquet" "s3://${NP_S3_BUCKET}/route_cache/global_delivery_sectors/global_delivery_sectors.parquet"
  aws_s3 s3 cp --only-show-errors "/out/route_cache/route_waypoints.parquet" "s3://${NP_S3_BUCKET}/route_cache/route_waypoints/route_waypoints.parquet"
  aws_s3 s3 ls --recursive "s3://${NP_S3_BUCKET}"
fi

if [[ "$step" == all || "$step" == kafka ]]; then
  K=/opt/kafka/bin
  wait_for kafka docker exec "$KA_C" "$K/kafka-topics.sh" --bootstrap-server localhost:9092 --list
  for topic in "$NP_KAFKA_SLEIGH_TOPIC" "$NP_KAFKA_WEATHER_TOPIC"; do
    docker exec "$KA_C" "$K/kafka-topics.sh" --bootstrap-server localhost:9092 --create --if-not-exists \
      --topic "$topic" --partitions 1 --replication-factor 1 >/dev/null
  done
  off_s="$(docker exec "$KA_C" "$K/kafka-get-offsets.sh" --bootstrap-server localhost:9092 --topic "$NP_KAFKA_SLEIGH_TOPIC" | awk -F: '{s+=$3} END {print s+0}')"
  if [[ "$off_s" == "0" ]]; then
    docker exec -i "$KA_C" "$K/kafka-console-producer.sh" --bootstrap-server localhost:9092 --topic "$NP_KAFKA_SLEIGH_TOPIC" \
      < "$ROOT/seed/out/sleigh_telemetry_baseline.jsonl"
  fi
  off_w="$(docker exec "$KA_C" "$K/kafka-get-offsets.sh" --bootstrap-server localhost:9092 --topic "$NP_KAFKA_WEATHER_TOPIC" | awk -F: '{s+=$3} END {print s+0}')"
  if [[ "$off_w" == "0" ]]; then
    docker exec -i "$KA_C" "$K/kafka-console-producer.sh" --bootstrap-server localhost:9092 --topic "$NP_KAFKA_WEATHER_TOPIC" \
      < "$ROOT/seed/out/weather_alerts_baseline.jsonl"
  fi
  echo "Kafka $NP_KAFKA_SLEIGH_TOPIC offsets: $(docker exec "$KA_C" "$K/kafka-get-offsets.sh" --bootstrap-server localhost:9092 --topic "$NP_KAFKA_SLEIGH_TOPIC")"
  echo "Kafka $NP_KAFKA_WEATHER_TOPIC offsets: $(docker exec "$KA_C" "$K/kafka-get-offsets.sh" --bootstrap-server localhost:9092 --topic "$NP_KAFKA_WEATHER_TOPIC")"
fi
