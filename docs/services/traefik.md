# Traefik

If Traefik is your reverse proxy, SignalBox can list every site it serves and point out the ones that are broken.

## Set it up

SignalBox reads Traefik's API, the same one its dashboard uses, so the API needs to be turned on.

The simple way is `api.insecure=true`, which puts the API on port `8080`. That's fine on a home network as long as port 8080 isn't open to the internet. With Docker labels or flags that looks like:

```yaml
    command:
      - --api.insecure=true
    ports:
      - 8080:8080
```

If you've already set up the dashboard on its own router with basic auth, you can use that address instead.

In SignalBox, open **Settings → Services → Network → Traefik**, put in the API address (like `http://192.168.1.5:8080`), and press **Test and save**. Leave the username and password empty unless the dashboard is behind basic auth.

## What you get

A **Reverse proxy** card with every HTTP router Traefik has: the domains it answers on, where it sends people, and whether it's working. Routers Traefik has disabled, ones with errors, and ones whose backend servers are down move to the top, with the reason. Traefik's own built-in routers (like the dashboard) are left out.

If you also run [Nginx Proxy Manager](/docs/services/npm/), its sites go on the same card.
