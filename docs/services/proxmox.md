# Proxmox VE

SignalBox can show your nodes, VMs and containers, start and stop them, back them up, take snapshots, make new ones and open their terminals.

## Connect it

1. In Proxmox, go to **Datacenter → Permissions → API Tokens → Add**. Pick a user (like `root@pam`), call the token `signalbox` and copy the secret. Proxmox only shows it once.
2. Go to **Datacenter → Permissions → Add → API Token Permission** and give the token these on the path `/`, depending on what you want to do:
   - **PVEAuditor** to see nodes, VMs and containers
   - **VM.PowerMgmt** for Start, Shut down, Reboot and Force stop
   - **PVEVMAdmin** and **PVEDatastoreUser** for snapshots, backups and changing a machine (see [what the token may do](#what-the-token-may-do))
   - **Sys.Console** and **VM.Console** for the built-in terminal
   - **PVEVMAdmin**, **PVEDatastoreAdmin** and (on Proxmox 8 or newer) **PVESDNUser** to [make new containers and VMs](#making-containers-and-vms)
3. In SignalBox, open **Settings → Services → Servers → Proxmox VE** and enter `https://<ip>:8006`. Paste the token as `user@realm!tokenname=secret`, for example `root@pam!signalbox=1234abcd-…`, and press **Test and save**.

If you unticked "Privilege Separation" on the token, you can skip step 2, because the token can do whatever its user can.

Proxmox uses its own self-signed certificate. SignalBox trusts the one it sees when you first save and shows you its SHA-256 fingerprint. After that it refuses to connect if the certificate is different. If you replace the certificate, save Proxmox again.

The **Servers** card then has each node with its CPU, memory, root disk and uptime, and its VMs and containers with their CPU, memory and uptime. **Start**, **Shut down** and **Reboot** ask you to confirm.

## One machine

Press a VM's or container's name to open it. **Overview** has its IP addresses, charts of its CPU, memory and network going back up to a year, and its cores, memory and disks, which you can change there. A container gets new cores and memory right away. A VM has to be shut down and started again first. Disks can only grow, and in a VM you still have to make the partition bigger yourself. **Force stop** is for a machine that doesn't react to **Shut down** any more. If you have more than one node, you can move the machine to another one here too.

**Snapshots** takes one, goes back to one or deletes one. Take one before a risky update. Going back throws away everything that changed since. Not every storage can do snapshots, and a container with a folder of the node mounted in it often can't have them either. SignalBox tells you when that's the case.

**Backups** lists the backups Proxmox has of this machine, on every storage of its node that holds them, including a Proxmox Backup Server. **Back up now** makes another one and never removes an older one. **Restore** makes a copy next to the original unless you choose to replace it, and replacing only works while the machine is off. If none of your scheduled backups in Proxmox includes the machine, it says so at the top.

You can close the window while something is running. Proxmox carries on, and SignalBox tells you how it ended if you still have the page open.

## One node

Press a node's name for its charts, how full each storage is, the updates that are waiting and its latest tasks. Press a task to read its log. You can also reboot the node or shut it down, which stops everything on it. If that includes SignalBox, you can't turn it back on from SignalBox. A node that's off can be woken by another one, if Wake-on-LAN is set up for it in Proxmox.

SignalBox [alerts you](/docs/notifications/) when a backup, a restore or a move fails, and when a Proxmox storage is more than 90% full.

## What the token may do

**PVEAuditor** is enough to look at everything on these pages, except that a VM's IP address needs PVEVMAdmin and the QEMU guest agent running inside it. For the rest:

- **PVEVMAdmin** covers snapshots, backups, settings, disks and moving.
- **PVEDatastoreUser** lets it write to your storage, which backups, restores and bigger disks need.
- Rebooting, shutting down or waking a node takes **Sys.PowerMgmt**. Of Proxmox's own roles only Administrator has it, so make a role with just that one if you want it.

If something's missing, Proxmox refuses and SignalBox shows you the name of the permission.

## Making containers and VMs

Press **+ New** at the top of the Servers card, pick **Container (LXC)** or **Virtual machine** and fill in the form. The nodes, templates, ISOs, storage and network bridges in it come from your Proxmox, and the ID is the next free one. You can close the window while Proxmox works. When it's done, there's an **Open its terminal** button for a container, or **Open its screen** for a VM.

A container needs a template, a disk, cores, memory and a network, which can be DHCP or a fixed address with an optional VLAN tag. Set a root password or an SSH key too, or you won't be able to sign in. The templates you've already downloaded are at the top of the list. Under them are the plain OS ones Proxmox offers, like Debian, Ubuntu and Alpine. If you pick one of those, SignalBox downloads it first, which takes a minute or two. Containers are unprivileged, and nesting is on by default so Docker works in them.

You can install a VM from any ISO you've uploaded to Proxmox, or copy a VM template. A copy is always a full one, so it doesn't need the template afterwards. If you pick Windows, the VM gets UEFI, a TPM and a SATA disk, so you can install Windows 11 without looking for drivers. Linux VMs get VirtIO disks and networking and the QEMU guest agent.

If Proxmox refuses, the message names the permission that's missing, like "VM.Allocate on /vms/120". PVEVMAdmin is for making and configuring guests. PVEDatastoreAdmin is for disks and downloading templates (PVEDatastoreUser is enough if you never download one). PVESDNUser lets new guests use your bridges on Proxmox 8 and newer. If you don't want to give the token all that, everything else on the card still works without it.

On older Proxmox versions, only `root@pam` can turn on nesting. SignalBox then makes the container without it and tells you. You can turn it on in Proxmox under the container's **Options → Features**.

## Terminals

Press **Shell** on a node or **Terminal** on a running container to open a terminal in SignalBox. It handles colors, arrow keys, tab completion, htop, nano and vim. On a phone you get an extra row of keys with Esc, Tab, Ctrl and the arrows. VMs have a [**Screen**](#the-screen-of-a-vm) button instead. The small arrow next to either one opens Proxmox's own console in a new tab.

To copy, select text with the mouse (or long-press on a phone) and press **Copy**, Ctrl+C or Cmd+C. Ctrl+C only stops the running program when nothing is selected, like in Windows Terminal. If you press **Copy** without selecting anything, you get the whole screen.

To paste, press **Paste**, Ctrl+V, Cmd+V or Ctrl+Shift+V. Browsers only let a page read the clipboard on an https address. On a plain http address, or on a phone, **Paste** opens a small box for you to paste into, and sends that to the terminal.

A terminal closes after 30 minutes without typing, after 12 hours either way, or when you sign out. Each admin can have 4 open at once, and SignalBox logs who opened which.

### The screen of a VM

Press **Screen** on a running VM to see it and use it with your mouse and keyboard, from the moment it boots. **Ctrl+Alt+Del** has its own button, because your computer keeps that one for itself. **Real size** stops shrinking the picture to fit, and you drag to move around in it.

On a phone, tap to click, tap with two fingers for a right click, and hold and move to drag. **Keyboard** opens the phone's keyboard, and the row at the bottom has Esc, Ctrl, the arrows and some of the F keys. Ctrl, Alt and Win stay down until you press the next key. It's a lot easier to read with the phone on its side.

**Type a text** is for a long password. A VM only gets key presses, so SignalBox types the way a US keyboard would. If the VM is set to another layout, some characters come out different.

If a VM uses a serial port as its display, as cloud images often do, you get a terminal instead. There's no sound, and copying text out of a VM's screen doesn't work. The limits on time and number are the same as for terminals.

### If a terminal won't connect

**"Proxmox said no"** means the token doesn't have Sys.Console (for a node's shell) or VM.Console (for a container or a VM).

**"This Proxmox doesn't let API tokens open terminals"** means your version of Proxmox needs a real sign-in. Add a **Console sign-in** in SignalBox's Proxmox settings, with a Proxmox user (including its realm, like `root@pam`) and password. SignalBox checks it when you save, and only uses it for terminals.

That user can have two-factor sign-in, with a TOTP app or a recovery key. SignalBox asks for the code the first time you open a terminal. It doesn't keep the code or your secret, only the ticket Proxmox gives it, and it renews that every 45 minutes like Proxmox's own web page does. You'll have to enter a code again after SignalBox restarts, or after a day without opening a terminal.

**If it works at home but not through your domain**, your reverse proxy isn't passing WebSockets. [Remote access](/docs/remote-access/) shows how to fix that.

## Docker Compose

There's no compose file for Proxmox, because it's the system your server runs. You [install it on the machine itself](https://www.proxmox.com/en/proxmox-virtual-environment/get-started). To run SignalBox on Proxmox, use the [one-line script](/docs/install/).
