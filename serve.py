#!/usr/bin/env python3
"""Serves the page and reads TeslaMate for it.

Only reads: teslamateapi through GET on a handful of paths, Grafana through the
queries below. The browser names a query, it never sends one.

TESLAMATEAPI_URL   http://host:8080, the example data is shown without it
GRAFANA_URL        http://host:3000, optional
TESLAMATE_URL      http://host:4000, optional, for the link to a charge's cost
BIND, PORT         127.0.0.1 and 8767
"""

import gzip
import json
import os
import re
import threading
import time
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import Request, urlopen

API = os.environ.get("TESLAMATEAPI_URL", "").rstrip("/")
GRAFANA = os.environ.get("GRAFANA_URL", "").rstrip("/")
TESLAMATE = os.environ.get("TESLAMATE_URL", "").rstrip("/")
BIND = os.environ.get("BIND", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8767"))

API_PATHS = re.compile(r"/api/v1/cars(/\d+/(status|updates|drives(/\d+)?|charges(/\d+)?))?")
API_PARAMS = {"show", "page", "startDate"}

# name: (seconds the answer is kept, sql). the lists scan whole tables, and a
# reload of the page is no reason to do that again
QUERIES = {
    "marketing-name": (3600, "select marketing_name from cars where id = {car}"),
    # a position is stored every five minutes while the car is awake
    "heater-now": (0, """
        select battery_heater::text from positions
        where car_id = {car} and date > now() at time zone 'utc' - interval '10 minutes'
        order by date desc limit 1"""),
    # the last finished drive is where the car is now
    "country": (600, """
        select a.raw->'address'->>'country_code' from drives d
        join addresses a on a.id = d.end_address_id
        where d.car_id = {car} and a.raw->'address'->>'country_code' is not null
        order by d.start_date desc limit 1"""),
    # the rated range of a full battery after every finished charge: the 98th percentile
    # stands for new, the twenty latest for now
    "range": (3600, """
        with readings as (
          select distinct on (s.charging_process_id) p.end_date,
                 s.rated_battery_range_km * 100.0 / s.usable_battery_level as km
          from charges s
          join charging_processes p on p.id = s.charging_process_id
          where p.car_id = {car} and p.end_date is not null and p.charge_energy_added > 2
            and s.usable_battery_level > 0
          order by s.charging_process_id, s.date desc
        )
        select round((percentile_cont(0.98) within group (order by km))::numeric, 1)::text,
               round((select avg(km) from (select km from readings order by end_date desc limit 20) latest)::numeric, 1)::text
        from readings having count(*) >= 5"""),
    "heater-drives": (900, """
        select distinct drive_id::text from positions
        where car_id = {car} and battery_heater and drive_id is not null"""),
    "heater-charges": (900, """
        select distinct s.charging_process_id::text from charges s
        join charging_processes c on c.id = s.charging_process_id
        where c.car_id = {car} and s.battery_heater"""),
    "cold-charges": (900, """
        select c.id::text from charging_processes c
        join positions p on c.position_id = p.id
        where c.car_id = {car} and p.battery_level > p.usable_battery_level"""),
    # the car's energy counter only goes back to zero when the cable comes out, so a charge
    # whose first sample already counts energy began with the cable still in
    "still-plugged": (900, """
        select c.id::text from charging_processes c
        join lateral (
          select s.charge_energy_added from charges s
          where s.charging_process_id = c.id order by s.date limit 1
        ) first on true
        where c.car_id = {car} and first.charge_energy_added > 0.5"""),
    # the charge list has no power in it
    "charge-peaks": (900, """
        select s.charging_process_id::text, max(s.charger_power)::text from charges s
        join charging_processes c on c.id = s.charging_process_id
        where c.car_id = {car} group by s.charging_process_id"""),
    # minutes with the climate on while the car stood charging
    "climate": (0, """
        select round(sum(gap) / 60)::text from (
          select extract(epoch from date - lag(date) over (order by date)) as gap,
                 lag(is_climate_on) over (order by date) as was_on
          from positions
          where car_id = {car} and drive_id is null and date between '{start}' and '{end}'
        ) t where was_on and gap < 600"""),
}

source_uid = None
kept = {}
locks = {name: threading.Lock() for name in QUERIES}


class Refused(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def fetch(url, body=None, timeout=60):
    headers = {"Content-Type": "application/json"} if body else {}
    with urlopen(Request(url, body, headers), timeout=timeout) as answer:
        return answer.read()


def datasource():
    global source_uid
    if source_uid is None:
        sources = json.loads(fetch(f"{GRAFANA}/api/datasources", timeout=15))
        source_uid = next((s["uid"] for s in sources if "postgres" in s["type"]), None)
        if source_uid is None:
            raise Refused(404, "Grafana has no PostgreSQL data source")
    return source_uid


def stamp(milliseconds):
    # positions hold naive UTC timestamps
    return datetime.fromtimestamp(int(milliseconds) / 1000, timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def ask(name, params):
    if not GRAFANA:
        raise Refused(404, "No Grafana address")
    keep, sql = QUERIES[name]
    try:
        values = {"car": int(params["car"])}
        if name == "climate":
            values.update(start=stamp(params["from"]), end=stamp(params["to"]))
    except (KeyError, ValueError, OverflowError, OSError):
        raise Refused(400, "Bad parameters") from None
    sql = sql.format(**values)
    with locks[name]:
        until, answer = kept.get(sql, (0, None))
        if time.monotonic() < until:
            return answer
        query = {"refId": "A", "datasource": {"uid": datasource()}, "rawSql": sql, "format": "table"}
        result = json.loads(fetch(f"{GRAFANA}/api/ds/query", json.dumps({"queries": [query]}).encode()))
        frames = result["results"]["A"].get("frames") or []
        answer = json.dumps(frames[0]["data"]["values"] if frames else []).encode()
        if keep:
            kept[sql] = (time.monotonic() + keep, answer)
        return answer


class Handler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    # a phone that goes to sleep leaves its connection open
    timeout = 60

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(Path(__file__).parent / "web"), **kwargs)

    def do_GET(self):
        # another site could point its own name at this address, so the name is checked
        if BIND == "127.0.0.1" and self.headers.get("Host") not in (f"localhost:{PORT}", f"127.0.0.1:{PORT}"):
            return self.reply(403, b"{}")
        url = urlsplit(self.path)
        params = {key: values[0] for key, values in parse_qs(url.query).items()}
        try:
            if url.path == "/config.json":
                return self.reply(200, json.dumps({"demo": not API, "teslamate": TESLAMATE}).encode())
            if url.path.startswith("/api/"):
                if not API or not API_PATHS.fullmatch(url.path):
                    raise Refused(404, "Not found")
                query = urlencode({key: value for key, value in params.items() if key in API_PARAMS})
                return self.reply(200, fetch(f"{API}{url.path}?{query}"))
            if url.path.startswith("/extra/"):
                name = url.path.removeprefix("/extra/")
                if name not in QUERIES:
                    raise Refused(404, "Not found")
                return self.reply(200, ask(name, params))
        except Refused as refusal:
            return self.reply(refusal.status, json.dumps({"error": str(refusal)}).encode())
        except HTTPError as error:
            return self.reply(error.code, b"{}")
        except (URLError, TimeoutError, ConnectionError):
            return self.reply(504, b"{}")
        super().do_GET()

    def reply(self, status, body):
        # a long drive is several megabytes, and a fortieth of that packed
        packed = len(body) > 1400 and "gzip" in self.headers.get("Accept-Encoding", "")
        if packed:
            body = gzip.compress(body, 5)
        self.send_response(status)
        if packed:
            self.send_header("Content-Encoding", "gzip")
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_request(self, code="-", size="-"):
        # the paths say when and where the car went, so only trouble is logged
        if str(code)[:1] in "45":
            super().log_request(code, size)


if __name__ == "__main__":
    print(f"http://{BIND}:{PORT}", "with TeslaMate" if API else "with example data", flush=True)
    ThreadingHTTPServer((BIND, PORT), Handler).serve_forever()
