# n8n

n8n runs automations on your own server, a bit like Zapier. SignalBox tells you when one fails.

In n8n, open **Settings → n8n API** and create an API key. Then open **Settings → Services → Everyday → n8n** in SignalBox, enter n8n's address (usually port `5678`), paste the key and press **Test and save**.

On the **Automations** card, you'll see how many workflows you have, how many are active, and which runs failed in the last week.

You can't start a workflow from here, because n8n's API has no way to do that. If you need a button for one, give the workflow a webhook trigger and bookmark its address.

## Docker Compose

If you don't have n8n yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`.

```yaml
services:
  n8n:
    image: docker.n8n.io/n8nio/n8n:latest
    container_name: n8n
    restart: always
    environment:
      - TZ=Etc/UTC
      - GENERIC_TIMEZONE=Etc/UTC
      - N8N_ENFORCE_SETTINGS_FILE_PERMISSIONS=true
      - N8N_SECURE_COOKIE=false    # lets you sign in over plain http at home
    volumes:
      - n8n_data:/home/node/.n8n
    ports:
      - 5678:5678

volumes:
  n8n_data:
```

Once it's running, open `http://<server-ip>:5678`. If you open it at an https address, take out the `N8N_SECURE_COOKIE` line.
