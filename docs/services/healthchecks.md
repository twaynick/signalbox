# Healthchecks

Healthchecks tells you when a scheduled job (backups, cron scripts) stops checking in. It works with healthchecks.io and with the self-hosted version.

## Set it up

1. In Healthchecks, open your project's **Settings → API Access** and make a read-only key.
2. In SignalBox, open **Settings → Services → Monitoring → Healthchecks**.
3. Put in the address (`https://healthchecks.io` or your own), paste the key and press **Test and save**.

## What you get

A **Scheduled jobs** card with your checks, down and late ones first, and when each last checked in.
