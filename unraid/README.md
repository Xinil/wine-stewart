# Running Wine Stewart on Unraid

One container serves the API and the Expo Web app on port 4000, against your existing PostgreSQL 16
server. Two ways to get there — both take a few minutes.

## Before either workflow

1. **Database:** create an empty database, for example `wine_stewart`, on your Unraid PostgreSQL 16
   container (or any reachable Postgres 16). Note the host, port, user, password.
2. **Connection string:** from inside a bridge-network container, `localhost` is the container
   itself. Use the Unraid LAN IP, e.g.
   `postgresql://wine_stewart:secret@192.168.1.10:5432/wine_stewart`.
3. **Secret:** generate a JWT secret with `openssl rand -base64 48` (32+ characters required).

## Workflow A — Compose Manager plugin (fastest for local development)

Works well while you are still changing code, because `--build` rebuilds the image on the NAS.

```bash
# On the Unraid box, in the Compose Manager stack folder:
cd /boot/config/plugins/compose.manager/projects
git clone https://github.com/Xinil/wine-stewart.git
cd wine-stewart
cp .env.example .env
# edit .env: DATABASE_URL, JWT_SECRET, APP_PORT (optional), TZ

docker compose up -d --build app      # the postgres service stays behind the local-db profile
docker compose logs -f app            # watch migrations run, then "API listening on ..."
```

Open `http://<unraid-ip>:4000/`. The first account you register becomes the instance admin.

**Updating after Phase 5/6:**

```bash
git pull
docker compose up -d --build app
```

`RUN_MIGRATIONS=true` (the default) applies new Drizzle migrations at container start, so schema
changes ship with the image and need no manual SQL.

Keep the stack folder out of `/mnt/user` if you can — building from a shfs path is slower.

## Workflow B — GHCR image + DockerMan template (fastest for day-to-day use)

Build once, then Unraid just pulls the image.

```bash
# Any machine with Docker (Unraid itself is fine for amd64):
docker build -t ghcr.io/xinil/wine-stewart:latest .
docker push ghcr.io/xinil/wine-stewart:latest
```

Then install the template:

```bash
cp unraid/wine-stewart.xml /boot/config/plugins/dockerMan/templates-user/
```

1. Unraid → **Docker** tab → **Add Container**.
2. Pick **wine-stewart** from the template dropdown.
3. Fill in `DATABASE_URL` and `JWT_SECRET`; leave `RUN_MIGRATIONS=true`.
4. **Apply**. Open `http://<unraid-ip>:4000/`.

The template maps WebUI `http://[IP]:[PORT:4000]`, bridge networking, and masks `DATABASE_URL` and
`JWT_SECRET`. If the GHCR package is private, add the registry credentials under
*Docker → Registry* first (or make the package public).

**Updating:** push a new `:latest`, then **Force Update** on the container in the Docker tab (or wait
for the next CA update check). Migrations run automatically on start.

## Environment reference

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | required | PostgreSQL 16 connection string |
| `JWT_SECRET` | required | 32+ character token signing secret |
| `ALLOW_PUBLIC_SIGNUP` | `false` | `true` drops the invite requirement after the first user |
| `RUN_MIGRATIONS` | `true` | apply pending migrations at boot |
| `API_PORT` | `4000` | port inside the container (the template maps it unchanged) |
| `TZ` | `UTC` | container timezone |
| `STATIC_WEB_DIR` | `/app/apps/app/dist` | Expo Web bundle served at `/` |
| `CORS_ORIGIN` | `*` | usually unnecessary: the UI is same-origin |

## First-run checklist

1. Open the WebUI and register — that account is the instance admin and gets a default cellar.
2. Settings → Storage Unit Builder → create your first unit (codes preview live).
3. Settings → Members & invites → invite family members as `viewer` or `editor`.
4. Share `http://<unraid-ip>:4000/` — phones on the LAN can use it too; the app defaults to
   same-origin `/api`, so no CORS setup is needed.

## Troubleshooting

- **Healthcheck failing / container restarting:** `docker logs wine-stewart`. A migration error
  usually means the database is unreachable or the user lacks `CREATE` on the schema.
- **"Cannot reach the Wine Stewart API":** the app is open on a different host than the API. Use the
  same origin, or set a server URL from the login screen (Server button).
- **Login fails after a fresh deploy:** the database is empty, so register the first account.
- **Forgot the admin password:** there is no reset flow yet; create a new database or add a user
  directly in `users` with a bcrypt hash.

## Label photos (optional, Beta 19+)

Set `VISION_API_URL`, `VISION_MODEL` and `VISION_API_KEY` (your LiteLLM endpoint/key) and map a host
folder to `/app/data/images` — for example `/mnt/user/appdata/wine-stewart/images`. Photos are plain
files there; back up that folder alongside the database.
