# <img src="web/icon.png" alt="" width="40"> EVLog for the web

The look of [EVLog](https://github.com/mews-se/evlog-ios), the iPhone client for
[TeslaMate](https://github.com/teslamate-org/teslamate), in a browser. On a phone it is laid out
like the app, on a big screen the list stands beside whatever is chosen in it.

It has the overview, the timeline with a page for every drive and charge, and the statistics: weeks,
months and years against the ones before, charging costs, destinations, consumption by temperature
and speed, and records. Behind the overview's tiles are the battery's health, the tyre pressures, the
countries, the software versions, the car's specification, a map of how far the charge reaches and
one of where the car has been. It shows one car, in kilometres, Celsius and kronor.

## Running it

Python 3.9 or later, nothing to install:

```
TESLAMATEAPI_URL=http://teslamate.lan:8080 GRAFANA_URL=http://teslamate.lan:3000 python3 serve.py
```

Then open http://localhost:8767. Or with Docker, beside TeslaMate or on any machine that reaches it:

```
git clone https://github.com/mews-se/evlog-web.git && cd evlog-web
cp .env.example .env    # and put your own addresses in it
docker compose up -d --build
```

Inside a container `localhost` is the container itself, so write the host's address in `.env`. To
update, `git pull` and run the last line again.

Or as a service on a small Debian machine or LXC, without Docker. It gets a user of its own and may
listen on port 80:

```
apt install python3 git
git clone https://github.com/mews-se/evlog-web.git /opt/evlog-web
cd /opt/evlog-web
cp .env.example /etc/evlog-web.env    # your addresses, and BIND=0.0.0.0 and PORT=80
cp evlog-web.service /etc/systemd/system/
systemctl enable --now evlog-web
```

To update, `git pull` in `/opt/evlog-web` and `systemctl restart evlog-web`.

Without any addresses it shows the app's example data, and so does `?demo` in the address on a
server that has the real thing.

| Variable | |
|---|---|
| `TESLAMATEAPI_URL` | [teslamateapi](https://github.com/tobiasehlert/teslamateapi), where the drives and charges come from |
| `GRAFANA_URL` | TeslaMate's Grafana with `GF_AUTH_ANONYMOUS_ENABLED=true`, for what teslamateapi does not carry: battery health, tyre pressures, countries, tracks, battery heater, peak charging power. The overview links to it too, so give an address the browser reaches as well. Optional |
| `TESLAMATE_URL` | TeslaMate itself, for the link to it and from a charge's cost to the page where it is typed in. Optional |
| `TESSIE_TOKEN` | A key to [Tessie](https://tessie.com)'s API, for what TeslaMate does not know: the cost of charges that have none, the battery's temperature and the car's own configuration. Optional |
| `BIND`, `PORT` | `127.0.0.1` and `8767`. The image listens on every address |

`serve.py` only reads. It passes on a handful of teslamateapi's paths and answers the rest from
queries written in the file; the browser cannot send a query of its own. A Tessie key stays on the
server and is never sent to the browser. `chmod 600` the file it is in.

There is no login. Anyone who reaches the page sees where the car has been, so keep it on your own
network or behind a VPN. The map tiles come from OpenStreetMap, which can tell roughly which areas
are looked at. The Superchargers come from [supercharge.info](https://supercharge.info); the server
fetches the whole list once a day, so the site is not told where the car is.

## License

[MIT](LICENSE). This is an unofficial community tool, not affiliated with, endorsed by, or supported
by the TeslaMate project or Tesla.
