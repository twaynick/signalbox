# Beszel

Beszel watches several machines at once, with a small agent on each. SignalBox gets everything from the Beszel hub, so you only connect it once.

It signs in with an email and password. You can use your own, but I'd make a read-only user in Beszel for this and share your systems with it.

In SignalBox, open **Settings → Services → Monitoring → Beszel**, enter the hub's address (usually port `8090`) with the email and password, and press **Test and save**. The test says how many systems it can see.

They're all on the **Hosts** card, with any that are down at the top. You can see each one's CPU, memory, disk, load, uptime and temperature. If the agent reports pending package updates or failed services, those are there too. Systems you've paused in Beszel are grayed out.

## Docker Compose

If you don't have Beszel yet, save this as `docker-compose.yml` in an empty folder. Go through [what to change first](/docs/docker-compose/), then run `docker compose up -d`. This is the hub, which has the web page.

```yaml
services:
  beszel:
    image: henrygd/beszel:latest
    container_name: beszel
    restart: unless-stopped
    volumes:
      - ./beszel_data:/beszel_data
    ports:
      - 8090:8090
```

Once it's running, open `http://<server-ip>:8090`. To watch a machine, press **Add System** there. Beszel gives you a second compose file for that machine's agent, with the key already filled in.
