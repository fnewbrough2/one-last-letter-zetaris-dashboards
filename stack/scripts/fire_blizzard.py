#!/usr/bin/env python3
"""Publish a live Northern Europe BLIZZARD batch to Kafka (12 weather alerts + 600 sleigh telemetry events)."""
import datetime as dt, json, os, random, subprocess, sys, uuid

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENV = {}
env_path = os.path.join(ROOT, ".env")
if os.path.isfile(env_path):
    with open(env_path) as f:
        for line in f:
            s = line.strip()
            if s and not s.startswith("#") and "=" in s:
                k, v = s.split("=", 1)
                ENV[k.strip()] = v.strip().strip('"').strip("'")

KA_C = ENV.get("NP_KAFKA_CONTAINER", "np-kafka")
WEATHER_TOPIC = ENV.get("NP_KAFKA_WEATHER_TOPIC", "northpole.weather_alerts")
SLEIGH_TOPIC = ENV.get("NP_KAFKA_SLEIGH_TOPIC", "northpole.sleigh_telemetry")

BLIZZARD_SECTORS = [
    ("NA-0412", "NORTH_ATLANTIC", "SL-01", 60.39, 5.32),
    ("NA-0413", "NORTH_ATLANTIC", "SL-01", 59.33, 18.07),
    ("NA-0414", "NORTH_ATLANTIC", "SL-01", 55.68, 12.57),
]

now = dt.datetime.now(dt.timezone.utc)
batch_tag = uuid.uuid4().hex[:6].upper()
rng = random.Random()

alerts = []
for i in range(12):
    sid, sg, _sl, _lat, _lon = BLIZZARD_SECTORS[i % len(BLIZZARD_SECTORS)]
    alerts.append(json.dumps({
        "alert_id": f"WX-BLZ-{batch_tag}-{i+1:02d}",
        "sector_id": sid,
        "sector_group": sg,
        "event_ts": (now + dt.timedelta(seconds=i)).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "alert_type": "BLIZZARD",
        "severity": 5 if i % 2 == 0 else 4,
        "wind_kts": round(rng.uniform(58.0, 84.0), 1),
        "visibility_m": round(rng.uniform(40.0, 180.0), 0),
        "reroute_required": True,
        "synthetic": True,
    }))

telemetry = []
for i in range(600):
    sid, sg, sleigh, lat, lon = BLIZZARD_SECTORS[i % len(BLIZZARD_SECTORS)]
    telemetry.append(json.dumps({
        "event_id": f"TEL-BLZ-{batch_tag}-{i+1:04d}",
        "sleigh_id": sleigh,
        "sector_id": sid,
        "event_ts": (now + dt.timedelta(milliseconds=i * 150)).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "lat": round(lat + rng.uniform(-0.25, 0.25), 4),
        "lon": round(lon + rng.uniform(-0.25, 0.25), 4),
        "altitude_m": round(rng.uniform(950.0, 1450.0), 1),
        "airspeed_kts": round(rng.uniform(92.0, 128.0), 1),
        "payload_kg": round(rng.uniform(24000.0, 31000.0), 1),
        "reindeer_fatigue_pct": round(rng.uniform(62.0, 84.0), 1),
        "chimney_stops_done": 2400 + i,
        "synthetic": True,
    }))

def produce(topic, lines):
    cmd = ["docker", "exec", "-i", KA_C, "/opt/kafka/bin/kafka-console-producer.sh",
           "--bootstrap-server", "localhost:9092", "--topic", topic]
    p = subprocess.run(cmd, input=("\n".join(lines) + "\n").encode(), capture_output=True)
    if p.returncode != 0:
        raise SystemExit(f"Kafka produce to {topic} failed: {p.stderr.decode()}")

produce(WEATHER_TOPIC, alerts)
produce(SLEIGH_TOPIC, telemetry)
print(f"Published blizzard batch {batch_tag}: 12 BLIZZARD alerts -> {WEATHER_TOPIC}, 600 telemetry events -> {SLEIGH_TOPIC}")
