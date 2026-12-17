# Nextcloud

Connect Nextcloud for a quick look at how your server's doing.

## Set it up

1. Sign in to Nextcloud as an **admin** and go to **Personal settings → Security → Devices & sessions**. Type "SignalBox" and press **Create new app password**. Copy the username and app password it gives you.
2. In SignalBox, open **Settings → Services → Files → Nextcloud**, put in Nextcloud's address (like `https://cloud.example.com`) along with that username and app password, and press **Test and save**.

## What you get

A **Nextcloud** card with the version, how many users, files and shares there are, free space, how many people were active today, and which app updates are waiting.

## Good to know

- The numbers come from Nextcloud's built-in **Server info** app (under Administration settings → System). If it's switched off, the test will tell you.
- You can revoke an app password from that same page whenever you like, without touching your real password. If your account uses two-factor sign-in you'll need an app password anyway.
- If Nextcloud complains the address isn't a "trusted domain", add the address SignalBox uses to `trusted_domains` in Nextcloud's `config.php`.
