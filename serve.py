#!/usr/bin/env python3
"""Serves the page and reads TeslaMate for it.

Only reads: teslamateapi through GET on a handful of paths, Grafana through the
queries below, Tessie through GET on three. The browser names a query, it never
sends one, and the Tessie key stays here.

TESLAMATEAPI_URL   http://host:8080, the example data is shown without it
GRAFANA_URL        http://host:3000, optional
TESLAMATE_URL      http://host:4000, optional, for the link to a charge's cost
TESSIE_TOKEN       a key to Tessie's API, optional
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
from urllib.parse import parse_qs, quote, urlencode, urlsplit
from urllib.request import Request, urlopen

API = os.environ.get("TESLAMATEAPI_URL", "").rstrip("/")
GRAFANA = os.environ.get("GRAFANA_URL", "").rstrip("/")
TESLAMATE = os.environ.get("TESLAMATE_URL", "").rstrip("/")
TESSIE = "https://api.tessie.com"
TESSIE_TOKEN = os.environ.get("TESSIE_TOKEN", "").strip()
BIND = os.environ.get("BIND", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8767"))

API_PATHS = re.compile(r"/api/v1/cars(/\d+/(status|updates|drives(/\d+)?|charges(/\d+)?))?")
API_PARAMS = {"show", "page", "startDate"}
# an open list kept by its users. it is fetched whole, so nobody is told where the car is
CHARGERS = "https://supercharge.info/service/supercharge/allSites"

# the rated range of a full battery after every finished charge
READINGS = """
        select distinct on (s.charging_process_id) p.end_date, p.position_id,
               s.rated_battery_range_km * 100.0 / s.usable_battery_level as km
        from charges s
        join charging_processes p on p.id = s.charging_process_id
        where p.car_id = {car} and p.end_date is not null and p.charge_energy_added > 2
          and s.usable_battery_level > 0
        order by s.charging_process_id, s.date desc"""

# name: (seconds the answer is kept, sql). the lists scan whole tables, and a
# reload of the page is no reason to do that again
QUERIES = {
    "marketing-name": (3600, "select marketing_name from cars where id = {car}"),
    # a position is stored every five minutes while the car is awake
    "heater-now": (0, """
        select battery_heater::text from positions
        where car_id = {car} and date > now() at time zone 'utc' - interval '10 minutes'
        order by date desc limit 1"""),
    # the drives counted by where they ended
    "countries": (600, """
        select a.raw->'address'->>'country_code', count(*)::text, round(sum(d.distance)::numeric)::text,
               extract(epoch from max(d.start_date))::bigint::text
        from drives d
        join addresses a on a.id = d.end_address_id
        where d.car_id = {car} and a.country is not null and a.raw->'address'->>'country_code' is not null
        group by 1 order by sum(d.distance) desc"""),
    # a drive across a border belongs to both sides
    "borders": (600, """
        select 'drive', d.id::text, s.raw->'address'->>'country_code', e.raw->'address'->>'country_code'
        from drives d
        left join addresses s on s.id = d.start_address_id
        left join addresses e on e.id = d.end_address_id
        where d.car_id = {car}
        union all
        select 'charge', c.id::text, a.raw->'address'->>'country_code', null
        from charging_processes c
        join addresses a on a.id = c.address_id
        where c.car_id = {car}"""),
    # the 98th percentile stands for new, the twenty latest for now. a car without the
    # constant gets the middle of what its charges have put in per kilometre
    "range": (3600, f"""
        with readings as ({READINGS})
        select round((percentile_cont(0.98) within group (order by km))::numeric, 1)::text,
               round((select avg(km) from (select km from readings order by end_date desc limit 20) latest)::numeric, 1)::text,
               coalesce(
                 (select efficiency from cars where id = {{car}} and efficiency > 0),
                 (select percentile_cont(0.5) within group (order by charge_energy_added / (end_rated_range_km - start_rated_range_km))
                  from charging_processes
                  where car_id = {{car}} and end_rated_range_km > start_rated_range_km + 1
                    and charge_energy_added > 2 and duration_min >= 10))::text
        from readings having count(*) >= 5"""),
    "capacity": (3600, f"""
        with readings as ({READINGS})
        select round(o.odometer)::text, round(r.km::numeric, 1)::text
        from readings r join positions o on o.id = r.position_id
        order by o.odometer"""),
    # a level is held until the next reading, so a night asleep counts for the level the
    # car slept at. a drive logs every other second and is thinned to once a minute
    "levels": (3600, """
        with samples as (
          select date, battery_level from positions
          where car_id = {car} and battery_level is not null
            and (drive_id is null or mod(floor(extract(epoch from date))::bigint, 60) = 0)
          union all
          select c.date, c.battery_level from charges c
          join charging_processes p on p.id = c.charging_process_id
          where p.car_id = {car} and c.battery_level is not null
        ),
        held as (
          select battery_level, extract(epoch from lead(date) over (order by date) - date) as seconds
          from samples
        )
        select battery_level::text, round(sum(seconds))::text from held
        where seconds is not null group by battery_level order by battery_level"""),
    # one reading says little, the middle one of a day says where the tyre sits
    "tyres": (3600, """
        select extract(epoch from date_trunc('day', date))::bigint::text,
               percentile_cont(0.5) within group (order by tpms_pressure_fl)::text,
               percentile_cont(0.5) within group (order by tpms_pressure_fr)::text,
               percentile_cont(0.5) within group (order by tpms_pressure_rl)::text,
               percentile_cont(0.5) within group (order by tpms_pressure_rr)::text
        from positions
        where car_id = {car} and tpms_pressure_fl is not null and tpms_pressure_fr is not null
          and tpms_pressure_rl is not null and tpms_pressure_rr is not null
        group by 1 order by 1"""),
    # kilometres of road per kilometre in a straight line, the middle one of all drives
    "detour": (3600, """
        select round(percentile_cont(0.5) within group (order by ratio)::numeric, 2)::text from (
          select d.distance / nullif(6371 * acos(least(1, greatest(-1,
                   sin(radians(s.latitude)) * sin(radians(e.latitude)) +
                   cos(radians(s.latitude)) * cos(radians(e.latitude)) * cos(radians(e.longitude - s.longitude))))), 0) as ratio
          from drives d
          join positions s on s.id = d.start_position_id
          join positions e on e.id = d.end_position_id
          where d.car_id = {car} and d.distance > 5
        ) t where ratio between 1 and 5"""),
    # where the car has been, thinner the longer the period is
    "tracks": (0, """
        select extract(epoch from date)::bigint, round(latitude::numeric, 5)::float8, round(longitude::numeric, 5)::float8
        from positions
        where car_id = {car} and date >= '{start}' and date < '{end}'
          and mod(floor(extract(epoch from date))::bigint, {every}) = 0
        order by date"""),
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

# what the car says about itself, out of everything Tessie knows about it
CONFIG = [
    "front_drive_unit", "rear_drive_unit", "performance_package", "has_ludicrous_mode", "has_air_suspension",
    "exterior_color", "exterior_trim", "roof_color", "wheel_type", "spoiler_type", "headlamp_type",
    "interior_trim_type", "rear_seat_heaters", "has_seat_cooling", "third_row_seats",
    "charge_port_type", "motorized_charge_port", "driver_assist", "efficiency_package",
]

source_uid = None
vins = {}
kept = {}
locks = {name: threading.Lock() for name in [*QUERIES, "superchargers", "charges", "temps", "car"]}


class Refused(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def fetch(url, body=None, timeout=60, token=None):
    # supercharge.info turns urllib's own name away
    request = Request(url, body, {"User-Agent": "python"})
    if body:
        request.add_header("Content-Type", "application/json")
    if token:
        # stays behind if the answer points somewhere else
        request.add_unredirected_header("Authorization", f"Bearer {token}")
    with urlopen(request, timeout=timeout) as answer:
        return answer.read()


def remember(name, key, seconds, make):
    """The last answer while it is fresh, and when there is no new one to be had."""
    with locks[name]:
        until, answer = kept.get(key, (0, None))
        now = time.monotonic()
        if now < until:
            return answer
        try:
            new = json.dumps(make(), ensure_ascii=False).encode()
        except (URLError, TimeoutError, ConnectionError):
            if answer is None:
                raise
            return answer
        if seconds:
            for old, (until, _) in list(kept.items()):
                if until < now - 86400:
                    kept.pop(old, None)
            kept[key] = (now + seconds, new)
        return new


def datasource():
    global source_uid
    if source_uid is None:
        sources = json.loads(fetch(f"{GRAFANA}/api/datasources", timeout=15))
        source_uid = next((s["uid"] for s in sources if "postgres" in s["type"]), None)
        if source_uid is None:
            raise Refused(404, "Grafana has no PostgreSQL data source")
    return source_uid


def number(params, key):
    # an id, or a time in milliseconds
    text = params.get(key, "")
    if not re.fullmatch("[0-9]{1,13}", text):
        raise Refused(400, f"No usable {key}")
    return int(text)


def stamp(milliseconds):
    # positions hold naive UTC timestamps
    return datetime.fromtimestamp(milliseconds / 1000, timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def ask(name, params):
    if not GRAFANA:
        raise Refused(404, "No Grafana address")
    seconds, sql = QUERIES[name]
    values = {"car": number(params, "car")}
    if "{start}" in sql:
        start, end = number(params, "from"), number(params, "to")
        # ninety days at a point every twenty seconds, and the rest in proportion.
        # the odd hour is for the days when the clocks change
        days = (end - start + 36e5) / 864e5
        values.update(start=stamp(start), end=stamp(end), every=max(1, min(90, int(days / 4.5))))
    sql = sql.format(**values)

    def answer():
        query = {"refId": "A", "datasource": {"uid": datasource()}, "rawSql": sql, "format": "table"}
        result = json.loads(fetch(f"{GRAFANA}/api/ds/query", json.dumps({"queries": [query]}).encode()))
        frames = result["results"]["A"].get("frames") or []
        return frames[0]["data"]["values"] if frames else []

    return remember(name, sql, seconds, answer)


def superchargers():
    sites = json.loads(fetch(CHARGERS, timeout=30))
    return [[site["name"], site["gps"]["latitude"], site["gps"]["longitude"]]
            for site in sites if site.get("status") == "OPEN" and site.get("gps")]


def vin(car):
    if car not in vins:
        cars = json.loads(fetch(f"{API}/api/v1/cars"))["data"]["cars"]
        vins.update({c["car_id"]: (c.get("car_details") or {}).get("vin") for c in cars})
    return vins.get(car)


def ask_tessie(name, params):
    if not API or not TESSIE_TOKEN:
        raise Refused(404, "No Tessie key")
    car = number(params, "car")
    since, until = (number(params, key) // 1000 if key in params else None for key in ("from", "to"))

    def results(path):
        return json.loads(fetch(f"{TESSIE}{path}", timeout=30, token=TESSIE_TOKEN)).get("results") or []

    def here():
        number = vin(car)
        if not number:
            raise Refused(404, "TeslaMate has no VIN for the car")
        return quote(number, safe="")

    def charges():
        rows = [(c.get("started_at"), c.get("cost")) for c in results(f"/{here()}/charges?from={since or 0}")]
        # seconds, or milliseconds
        return [[at if at > 1e12 else at * 1000, cost] for at, cost in rows if at and (cost or 0) > 0]

    # Tesla sends the temperature of the battery to Tessie and not to TeslaMate. there is a
    # row every half minute, plenty for a fast charge and more than a night needs
    def temps():
        end = until or int(time.time())
        start = since or end - 2700
        step = max(30, (end - start) // 300)
        rows = results(f"/{here()}/states?from={start}&to={end}&interval={step}&condense=false")
        found = [(r.get("timestamp"), r.get("module_temp_min"), r.get("module_temp_max")) for r in rows]
        return [[at * 1000, min(low, high), max(low, high)] for at, low, high in found if None not in (at, low, high)]

    def vehicle():
        # retired cars stay in the account
        cars = results("/vehicles?only_active=true")
        found = next((c for c in cars if c.get("vin") == vin(car)), cars[0] if len(cars) == 1 else None)
        state = (found or {}).get("last_state") or {}
        config = state.get("vehicle_config")
        if not config:
            raise Refused(404, "Tessie does not know the car")
        return {**{key: config.get(key) for key in CONFIG},
                "lifetime_energy_used": (state.get("charge_state") or {}).get("lifetime_energy_used")}

    make, seconds = {"charges": (charges, 900), "temps": (temps, 0 if since else 120), "car": (vehicle, 900)}[name]
    return remember(name, (name, car, since, until), seconds, make)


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
                return self.reply(200, json.dumps({
                    "demo": not API, "grafana": bool(GRAFANA), "tessie": bool(TESSIE_TOKEN), "teslamate": TESLAMATE,
                }).encode())
            if url.path.startswith("/api/"):
                if not API or not API_PATHS.fullmatch(url.path):
                    raise Refused(404, "Not found")
                query = urlencode({key: value for key, value in params.items() if key in API_PARAMS})
                return self.reply(200, fetch(f"{API}{url.path}?{query}"))
            if url.path == "/superchargers":
                return self.reply(200, remember("superchargers", "superchargers", 86400, superchargers))
            if url.path.startswith("/extra/"):
                name = url.path.removeprefix("/extra/")
                if name not in QUERIES:
                    raise Refused(404, "Not found")
                return self.reply(200, ask(name, params))
            if url.path in ("/tessie/charges", "/tessie/temps", "/tessie/car"):
                return self.reply(200, ask_tessie(url.path.removeprefix("/tessie/"), params))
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
