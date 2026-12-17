# Immich

Connect Immich to see your photo library at a glance.

## Set it up

1. Sign in to Immich as an admin and go to **your avatar → Account Settings → API Keys → New API Key**. Give it **All** permissions, or at least `server.statistics`, `server.storage`, `queue.read`, `asset.read` and `asset.view`.
2. In SignalBox, open **Settings → Services → Photos → Immich**, put in its address (usually port `2283`), paste the key and press **Test and save**.

## What you get

A **Photos** card with your photo and video counts, how big the library is and how much disk it's using, background jobs that are running or waiting, any failed jobs, how much each person is using, and the 8 latest uploads. The thumbnails come through SignalBox, so the key stays on your server.
