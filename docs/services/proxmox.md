# Proxmox VE

## Set it up

1. In Proxmox, go to **Datacenter → Permissions → API Tokens → Add**. Pick a user (like `root@pam`), call the token `signalbox`, and copy the secret. You'll only see it once.
2. Give it permissions under **Datacenter → Permissions → Add → API Token Permission**, on the path `/`:
   - **PVEAuditor** so it can read nodes, VMs and containers
   - **VM.PowerMgmt** for Start, Shut down and Reboot
   - **Sys.Console** and **VM.Console** for the built-in terminal
   - **PVEVMAdmin**, **PVEDatastoreAdmin** and (on Proxmox 8 or newer) **PVESDNUser** if you want to make new containers and VMs from SignalBox. More on that [below](#making-containers-and-vms).
3. In SignalBox, open **Settings → Services → Servers → Proxmox VE**. Put in `https://<ip>:8006` and paste the token as `user@realm!tokenname=secret`, for example `root@pam!signalbox=1234abcd-…`. Then press **Test and save**.

If you left "Privilege Separation" ticked on the token, the permissions need to be on the token itself. If you unticked it, the token just gets whatever the user has.

Proxmox uses its own self-signed certificate. The first time you save, SignalBox trusts the certificate it sees and shows you its SHA-256 fingerprint. From then on it'll only talk to that address if it shows that exact certificate. If you ever replace the certificate, just save again.

## What you get

A **Servers** card. Each node shows its CPU, memory, root disk and uptime, and every VM and container is listed with its CPU, memory and uptime. **Start**, **Shut down** and **Reboot** all ask you to confirm first.

## Making containers and VMs

Press **+ New** at the top of the Servers card. Pick **Container (LXC)** or **Virtual machine**, fill in the form, and SignalBox asks Proxmox to make it. Everything you can pick (the node, templates, ISOs, storage, network bridges) comes straight from your Proxmox, and the ID starts at the next free one.

For a container you choose a template, a disk, cores, memory, the network (DHCP or a fixed address, plus an optional VLAN tag) and a root password or SSH key. You need at least one of those two to sign in afterwards. The template list has the ones you've already downloaded, and below them the plain OS templates Proxmox offers (Debian, Ubuntu, Alpine and friends). Pick one of those and SignalBox downloads it first, which takes a minute or two. Containers are made unprivileged, and nesting is on by default so Docker works inside.

For a VM you either install from an ISO or copy a VM template. ISOs are whatever you've uploaded to Proxmox. If you pick Windows, the VM gets UEFI, a TPM and a SATA disk so Windows 11 installs without hunting for drivers. Linux VMs get VirtIO disks and networking and the QEMU guest agent. Copying a template makes a full copy, so it doesn't depend on the template afterwards.

While Proxmox works, you see each step tick off. You can close the window and it keeps going. When it's done, a new container gets an **Open its terminal** button and a VM gets **Console**.

If Proxmox says no, the message names the missing permission, like "VM.Allocate on /vms/120". The roles above cover everything: PVEVMAdmin to make and configure guests, PVEDatastoreAdmin for disks and downloading templates (PVEDatastoreUser is enough if you'll never download one), and PVESDNUser so new guests can use your bridges on Proxmox 8 and newer. If you'd rather not give the token that much, read access plus power buttons still work without them.

Older Proxmox versions only let `root@pam` turn on container nesting. If yours does that, SignalBox makes the container without it and tells you, and you can switch it on in Proxmox under the container's **Options → Features**.

## Terminals

Press **Shell** on a node, or **Terminal** on a running container, and you get a proper terminal right inside SignalBox. Colours, arrow keys, tab completion, htop, nano and vim all work. On a phone there's an extra row of keys for Esc, Tab, Ctrl and the arrows. VMs get a **Console** button instead, which opens Proxmox's own console in a new tab.

Copy and paste work both ways. Select text with the mouse (or long-press on a phone) and press **Copy**, or use Ctrl+C or Cmd+C. While text is selected, Ctrl+C copies it instead of stopping whatever's running, just like in Windows Terminal. If nothing is selected, **Copy** takes the whole screen. To paste, press **Paste**, or use Ctrl+V or Cmd+V (Ctrl+Shift+V works too). Browsers only let a page read the clipboard on an https address. If you open SignalBox at a plain http address, or on a phone, **Paste** gives you a small box to paste into first, and then sends what's in it to the terminal.

If the terminal won't connect, it's usually one of these:
- **"Proxmox said no"** means the token is missing Sys.Console (for node shells) or VM.Console (for containers).
- **"This Proxmox doesn't let API tokens open terminals"** means your Proxmox version won't accept tokens for this. Add a **Console sign-in** in SignalBox's Proxmox settings, using a Proxmox user (with its realm, like `root@pam`) and its password. It's only used for terminals, and it gets checked when you save.

If that user has two-factor sign-in (a TOTP app, or a recovery key), that's fine. The first time you open a terminal SignalBox asks for the code. It never keeps the code or your secret, only the signed-in ticket Proxmox hands back, and it renews that ticket every 45 minutes the same way Proxmox's own web page does. So you're asked again only after SignalBox restarts or after a day without opening a terminal.
- **It works at home but never connects through your domain**, which means your reverse proxy isn't passing WebSockets. [Remote access](/docs/remote-access/) shows how to fix that.

A terminal closes itself after 30 minutes without any typing, after 12 hours no matter what, or when you sign out. Each admin can have 4 open at a time, and SignalBox logs who opened which.
