# Despliegue en docker-lab

**URL:** https://soccer.traefik.localdomain (traefik, CT 125 en chuwi, certificado comodín `*.traefik.localdomain`).

| Pieza | Dónde |
|---|---|
| Stack | CT 130 `docker-lab` (firebat), `/opt/soccer-manager` (`compose.yml` + `.env` 600 con `POSTGRES_PASSWORD`) |
| Servicios | `web` :3100 · `api` :3101 (REST + Socket.IO `/live`) · `bots` (`bots run 15`) · `postgres` · `redis` · `migrate` (una vez por arranque) |
| Ruta | `/etc/traefik/conf.d/soccer.yaml` en CT 125 = `traefik-soccer.yaml` |
| Imagen | `tsm:latest`, compilada en bosgame y cargada con `docker save | docker load` (sin registry) |

## Desplegar una versión

```sh
deploy/docker-lab/deploy.sh   # desde la raíz del repo
```

## Operación

```sh
ssh firebat "pct exec 130 -- sh -c 'cd /opt/soccer-manager && docker compose ps'"
ssh firebat "pct exec 130 -- sh -c 'cd /opt/soccer-manager && docker compose logs -f --tail 50 api'"
# Bots de arranque (una vez; ~1 min por bot):
ssh firebat "pct exec 130 -- sh -c 'cd /opt/soccer-manager && docker compose run --rm bots npx tsx scripts/bots.ts seed 20 8 5'"
```

`docker compose down -v` **borra la base de datos** (volumen `pgdata`): no usarlo salvo para empezar de cero.
