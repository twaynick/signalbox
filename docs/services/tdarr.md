# Tdarr

Tdarr quietly transcodes and health-checks your library in the background. SignalBox shows you how it's getting on.

## Set it up

1. You'll need the address of the **Tdarr server** (not one of the nodes). It's usually on port `8265`.
2. If you've turned on authentication in Tdarr, make a key under **Tools → API keys**. If you haven't, leave the key blank.
3. In SignalBox, open **Settings → Services → Library → Tdarr**, fill it in and press **Test and save**.

## What you get

A **Transcoding** card. It shows how many files are queued for transcoding and health checks, how many are done or failed, and how much space you've saved so far. It also shows what each node is working on right now: the file, how far along it is, the time left, whether it's using the GPU or CPU, and the fps.

## Good to know

The numbers come from Tdarr's own statistics, so they'll match its Statistics page. Libraries you've switched off in Tdarr aren't counted.
