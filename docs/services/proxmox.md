# Proxmox VE

## Set it up

1. In Proxmox, go to **Datacenter → Permissions → API Tokens → Add**. Pick a user (like `root@pam`), call the token `signalbox`, and copy the secret. You'll only see it once.
2. Give it permissions under **Datacenter → Permissions → Add → API Token Permission**, on the path `/`:
   - **PVEAuditor** so it can read nodes, VMs and containers
   - **VM.PowerMgmt** for Start, Shut down and Reboot
   - **Sys.Console** and **VM.Console** for the built-in terminal
3. In SignalBox, open **Settings → Services → Servers → Proxmox VE**. Put in `https://<ip>:8006` and paste the token as `user@realm!tokenname=secret`, for example `root@pam!signalbox=1234abcd-…`. Then press **Test and save**.

If you left "Privilege Separation" ticked on the token, the permissions need to be on the token itself. If you unticked it, the token just gets whatever the user has.

Proxmox uses its own self-signed certificate. The first time you save, SignalBox trusts the certificate it sees and shows you its SHA-256 fingerprint. From then on it'll only talk to that address if it shows that exact certificate. If you ever replace the certificate, just save again.

## What you get

A **Servers** card. Each node shows its CPU, memory, root disk and uptime, and every VM and container is listed with its CPU, memory and uptime. **Start**, **Shut down** and **Reboot** all ask you to confirm first.

## Terminals

Press **Shell** on a node, or **Terminal** on a running container, and you get a proper terminal right inside SignalBox. Colours, arrow keys, tab completion, htop, nano and vim all work. On a phone there's an extra row of keys for Esc, Tab, Ctrl and the arrows. VMs get a **Console** button instead, which opens Proxmox's own console in a new tab.

If the terminal won't connect, it's usually one of these:
- **"Proxmox said no"** means the token is missing Sys.Console (for node shells) or VM.Console (for containers).
- **"This Proxmox doesn't let API tokens open terminals"** means your Proxmox version won't accept tokens for this. Add a **Console sign-in** in SignalBox's Proxmox settings, using a Proxmox user (with its realm, like `root@pam`) and its password. It's only used for terminals, and it gets checked when you save.

If that user has two-factor sign-in (a TOTP app, or a recovery key), that's fine. The first time you open a terminal SignalBox asks for the code. It never keeps the code or your secret, only the signed-in ticket Proxmox hands back, and it renews that ticket every 45 minutes the same way Proxmox's own web page does. So you're asked again only after SignalBox restarts or after a day without opening a terminal.
- **It works at home but never connects through your domain**, which means your reverse proxy isn't passing WebSockets. [Remote access](/docs/remote-access/) shows how to fix that.

A terminal closes itself after 30 minutes without any typing, after 12 hours no matter what, or when you sign out. Each admin can have 4 open at a time, and SignalBox logs who opened which.
