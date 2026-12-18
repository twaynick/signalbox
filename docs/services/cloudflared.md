# Cloudflare Tunnels

If you use Cloudflare Tunnels to reach things from outside without opening ports, SignalBox can tell you when one drops.

## Set it up

1. In the Cloudflare dashboard, open **My Profile → API Tokens → Create Token → Custom token**. Give it **Account → Cloudflare Tunnel → Read** for your account.
2. Copy your **Account ID** from the right side of your account's overview page.
3. In SignalBox, open **Settings → Services → Network → Cloudflare Tunnels**.
4. Leave the address as it is, paste the token and the account ID, and press **Test and save**.

## What you get

A **Tunnels** card with each tunnel marked healthy, degraded or down, how many connections it has and which Cloudflare locations they go to.
