#!/usr/bin/env bash
# SignalBox: one-step install on Proxmox VE.
#
# Run on the Proxmox host as root:
#   bash signalbox-lxc.sh
#
# It creates an unprivileged Debian LXC, installs Docker inside it, and starts SignalBox.
# Optional extras it asks about: the Intel/AMD graphics chip (for converting video) and a media
# folder (for the built-in player, read-only).
#
# Every question has a default; press Enter to take it. To skip all questions, set the answers
# as environment variables, e.g.:  CTID=120 MEDIA_DIR=/mnt/media GPU=yes YES=1 bash signalbox-lxc.sh

set -Eeuo pipefail
# Commands run inside the container inherit this shell's locale; a fresh Debian template only has C.UTF-8
export LANG=C.UTF-8 LC_ALL=C.UTF-8

SB_IMAGE="${SB_IMAGE:-ghcr.io/twaynick/signalbox:latest}"
SB_PORT="${SB_PORT:-1111}"

# ---------- Looks ----------
if [ -t 1 ]; then C=$'\e[36m'; G=$'\e[32m'; Y=$'\e[33m'; R=$'\e[31m'; B=$'\e[1m'; N=$'\e[0m'; else C=; G=; Y=; R=; B=; N=; fi
say()  { printf '%s\n' "${C}▸${N} $*"; }
ok()   { printf '%s\n' "${G}✓${N} $*"; }
warn() { printf '%s\n' "${Y}!${N} $*"; }
die()  { printf '%s\n' "${R}✗ $*${N}" >&2; exit 1; }
CREATED=
stopped() {
  printf '%s\n' "${R}✗ Stopped at line $1. Nothing after this step was done.${N}" >&2
  if [ -n "$CREATED" ]; then printf '%s\n' "  To remove the half-made container and start over:  pct stop $CREATED; pct destroy $CREATED" >&2; fi
  exit 1
}
trap 'stopped $LINENO' ERR

ask() { # ask VAR "Question" default
  local var=$1 q=$2 def=$3 ans
  if [ -n "${!var:-}" ]; then return; fi
  if [ -n "${YES:-}" ]; then printf -v "$var" '%s' "$def"; return; fi
  read -r -p "  ${q} [${def}]: " ans </dev/tty || true
  printf -v "$var" '%s' "${ans:-$def}"
}
yes_no() { case "${1,,}" in y|yes|true|1) return 0 ;; *) return 1 ;; esac; }

cat <<'BANNER'

   ___ _                _ ___
  / __(_)__ _ _ _  __ _| | _ ) _____ __
  \__ \ / _` | ' \/ _` | | _ \/ _ \ \ /
  |___/_\__, |_||_\__,_|_|___/\___/_\_\
        |___/      Proxmox LXC installer

BANNER

# ---------- Checks ----------
[ "$(id -u)" -eq 0 ] || die "Run this as root on the Proxmox host."
command -v pct >/dev/null && command -v pveam >/dev/null || die "This has to run on a Proxmox VE host (pct and pveam weren't found)."
if [[ "$SB_IMAGE" == *CHANGE-ME* ]]; then
  die "Set the image first: edit SB_IMAGE at the top of this script (ghcr.io/<your-github-name>/signalbox:latest), or run with SB_IMAGE=... in front."
fi

# ---------- Questions ----------
say "${B}Container${N}"
NEXT_ID=$(pvesh get /cluster/nextid)
ask CTID      "Container ID" "$NEXT_ID"
ask HOSTNAME_ "Hostname" "signalbox"
ask CORES     "CPU cores" "2"
ask MEMORY    "Memory (MB)" "2048"
ask DISK      "Disk (GB)" "8"
ROOT_STORAGE_DEF=$(pvesm status -content rootdir 2>/dev/null | awk 'NR>1 && $3=="active" {print $1; exit}')
ask STORAGE   "Storage for the disk" "${ROOT_STORAGE_DEF:-local-lvm}"
ask BRIDGE    "Network bridge" "vmbr0"
ask IP        "IP address (dhcp, or like 192.168.1.140/24)" "dhcp"
GW=""
if [ "$IP" != "dhcp" ]; then ask GW "Gateway" "$(ip route | awk '/default/ {print $3; exit}')"; fi
HOST_TZ=$(timedatectl show -p Timezone --value 2>/dev/null || echo "America/Chicago")
ask TZ_ "Time zone" "${HOST_TZ:-America/Chicago}"

echo
say "${B}Extras${N}"
GPU_DEF="no"
if [ -c /dev/dri/renderD128 ]; then GPU_DEF="yes"; fi
ask GPU "Use the graphics chip for converting video (Intel Quick Sync / AMD)?" "$GPU_DEF"
if yes_no "$GPU"; then
  ask GPU_DEV "Graphics device" "/dev/dri/renderD128"
  [ -c "$GPU_DEV" ] || die "$GPU_DEV isn't a device on this host. Check 'ls -l /dev/dri' (the host needs its graphics driver loaded)."
fi
ask MEDIA_DIR "Media folder on this host for the video player (blank to skip)" ""
if [ -n "$MEDIA_DIR" ] && [ ! -d "$MEDIA_DIR" ]; then die "$MEDIA_DIR isn't a folder on this host."; fi
ask CONSOLE "Log in to this container's Console in Proxmox automatically, as root?" "yes"

echo
say "${B}About to create:${N} CT $CTID '$HOSTNAME_', $CORES cores, ${MEMORY} MB, ${DISK} GB on $STORAGE, $BRIDGE ($IP)"
yes_no "$GPU" && say "  graphics: $GPU_DEV" || say "  graphics: none (software converting)"
[ -n "$MEDIA_DIR" ] && say "  media: $MEDIA_DIR → /mnt/media (read-only)" || say "  media: none (add later)"
yes_no "$CONSOLE" && say "  console: logs in as root automatically" || say "  console: asks for root's password (set one after)"
say "  image: $SB_IMAGE"
if [ -z "${YES:-}" ]; then
  read -r -p "  Go ahead? [y/N]: " GO </dev/tty || true
  yes_no "${GO:-no}" || die "Cancelled. Nothing was changed."
fi
pct status "$CTID" >/dev/null 2>&1 && die "Container $CTID already exists. Pick another ID."

# ---------- Template ----------
TPL_STORAGE=$(pvesm status -content vztmpl 2>/dev/null | awk 'NR>1 && $3=="active" {print $1; exit}')
[ -n "$TPL_STORAGE" ] || die "No storage here holds container templates (content type 'vztmpl')."
say "Finding the newest Debian template…"
pveam update >/dev/null
# Proxmox 9 runs Debian 13 containers; older Proxmox versions top out at Debian 12
PVE_MAJOR=$(pveversion 2>/dev/null | sed -nE 's#.*pve-manager/([0-9]+).*#\1#p')
if [ "${PVE_MAJOR:-0}" -ge 9 ]; then DEB_PATTERN='^debian-[0-9]+-standard_'; else DEB_PATTERN='^debian-12-standard_'; fi
# The list has templates for other processors too (arm64 sorts after amd64), so match this host's
ARCH=$(dpkg --print-architecture 2>/dev/null || echo amd64)
TEMPLATE="${TEMPLATE:-$(pveam available --section system | awk '{print $2}' | grep -E "$DEB_PATTERN" | grep -E "_${ARCH}\.tar\." | sort -V | tail -1)}"
[ -n "$TEMPLATE" ] || die "Couldn't find a Debian template for ${ARCH} in 'pveam available'."
if ! pveam list "$TPL_STORAGE" | grep -q "$TEMPLATE"; then
  say "Downloading $TEMPLATE…"
  pveam download "$TPL_STORAGE" "$TEMPLATE" >/dev/null
fi
ok "Template: $TEMPLATE"

# ---------- Create ----------
NET="name=eth0,bridge=${BRIDGE},ip=${IP}"
[ "$IP" != "dhcp" ] && [ -n "$GW" ] && NET="${NET},gw=${GW}"
say "Creating container $CTID…"
pct create "$CTID" "${TPL_STORAGE}:vztmpl/${TEMPLATE}" \
  --hostname "$HOSTNAME_" --cores "$CORES" --memory "$MEMORY" --swap 512 \
  --rootfs "${STORAGE}:${DISK}" --net0 "$NET" \
  --unprivileged 1 --features nesting=1,keyctl=1 --onboot 1 --ostype debian \
  --timezone "$TZ_" --description "SignalBox · http://<ip>:${SB_PORT}" >/dev/null
CREATED=$CTID
if [ -n "$MEDIA_DIR" ]; then pct set "$CTID" -mp0 "${MEDIA_DIR},mp=/mnt/media,ro=1"; fi
ok "Created"

pct start "$CTID"
say "Waiting for the network…"
for _ in $(seq 1 60); do
  if pct exec "$CTID" -- getent hosts deb.debian.org >/dev/null 2>&1; then break; fi
  sleep 2
done
pct exec "$CTID" -- getent hosts deb.debian.org >/dev/null 2>&1 || die "The container has no internet. Check the bridge/IP settings."
ok "Online"

# ---------- Console ----------
# Like the Proxmox community scripts: the Console tab opens a root shell without asking for a password.
# Only people who can already open this container's Console in Proxmox get it.
if yes_no "$CONSOLE"; then
  pct exec "$CTID" -- bash -c 'mkdir -p /etc/systemd/system/container-getty@1.service.d && cat > /etc/systemd/system/container-getty@1.service.d/override.conf <<"EOF"
[Service]
ExecStart=
ExecStart=-/sbin/agetty --autologin root --noclear --keep-baud tty%I 115200,38400,9600 $TERM
EOF
systemctl daemon-reload && systemctl restart container-getty@1.service'
  ok "Console logs in as root"
fi

# ---------- Graphics chip ----------
RENDER_GID=""
if yes_no "$GPU"; then
  RENDER_GID=$(pct exec "$CTID" -- getent group render | cut -d: -f3 || true)
  if [ -z "$RENDER_GID" ]; then
    pct exec "$CTID" -- groupadd -r render
    RENDER_GID=$(pct exec "$CTID" -- getent group render | cut -d: -f3)
  fi
  say "Passing $GPU_DEV in (render group $RENDER_GID)…"
  pct stop "$CTID"
  pct set "$CTID" -dev0 "${GPU_DEV},gid=${RENDER_GID}"
  pct start "$CTID"
  for _ in $(seq 1 30); do pct exec "$CTID" -- true >/dev/null 2>&1 && break; sleep 1; done
  pct exec "$CTID" -- test -c "$GPU_DEV" || die "The graphics device didn't show up inside the container."
  ok "Graphics chip passed in"
fi

# ---------- Docker ----------
say "Installing Docker (this takes a minute or two)…"
pct exec "$CTID" -- bash -c 'export DEBIAN_FRONTEND=noninteractive; apt-get update -qq && apt-get install -y -qq curl ca-certificates >/dev/null && apt-get upgrade -y -qq >/dev/null'
pct exec "$CTID" -- bash -c 'curl -fsSL https://get.docker.com | sh >/dev/null 2>&1'
pct exec "$CTID" -- docker version --format '{{.Server.Version}}' >/dev/null || die "Docker didn't start inside the container."
ok "Docker installed"

# ---------- SignalBox ----------
TMP=$(mktemp -d)
{
  echo "# SignalBox (made by signalbox-lxc.sh). Update with: signalbox-update"
  echo "services:"
  echo "  signalbox:"
  echo "    image: ${SB_IMAGE}"
  echo "    container_name: signalbox"
  echo "    restart: unless-stopped"
  echo "    security_opt:"
  echo "      - no-new-privileges:true"
  echo "    cap_drop:"
  echo "      - ALL"
  echo "    ports:"
  echo "      - \"${SB_PORT}:1111\""
  echo "    environment:"
  echo "      - TZ=${TZ_}"
  if [ -n "$RENDER_GID" ] && [ "$GPU_DEV" != "/dev/dri/renderD128" ]; then echo "      - SB_DRI_DEVICE=${GPU_DEV}"; fi
  echo "      # - SB_TRUST_PROXY=1   # only behind a reverse proxy"
  echo "    volumes:"
  echo "      - signalbox-config:/config"
  if [ -n "$MEDIA_DIR" ]; then
    echo "      - /mnt/media:/media:ro   # in Settings → Video playback, map your Radarr/Sonarr folders to /media/..."
  else
    echo "      # - /mnt/media:/media:ro"
  fi
  if [ -n "$RENDER_GID" ]; then
    echo "    devices:"
    echo "      - ${GPU_DEV}:${GPU_DEV}"
    echo "    group_add:"
    echo "      - \"${RENDER_GID}\""
  fi
  echo ""
  echo "volumes:"
  echo "  signalbox-config:"
} > "$TMP/docker-compose.yml"
cat > "$TMP/signalbox-update" <<'UPD'
#!/usr/bin/env bash
# Pulls the newest SignalBox image and restarts it. Your settings stay.
set -e
cd /opt/signalbox
docker compose pull
docker compose up -d
docker image prune -f >/dev/null
echo "SignalBox is up to date."
UPD
pct exec "$CTID" -- mkdir -p /opt/signalbox
pct push "$CTID" "$TMP/docker-compose.yml" /opt/signalbox/docker-compose.yml
pct push "$CTID" "$TMP/signalbox-update" /usr/local/bin/signalbox-update --perms 0755
rm -rf "$TMP"

say "Pulling and starting SignalBox…"
pct exec "$CTID" -- bash -c 'cd /opt/signalbox && docker compose pull -q && docker compose up -d' \
  || die "Couldn't pull ${SB_IMAGE}. Is the package public on GitHub (or did the first release finish building)?"

CODE=""
for _ in $(seq 1 30); do
  CODE=$(pct exec "$CTID" -- bash -c "docker logs signalbox 2>&1 | grep -oE 'setup code: +[0-9]{4} [0-9]{4}' | tail -1 | sed -E 's/setup code: +//'" || true)
  [ -n "$CODE" ] && break
  sleep 2
done
CT_IP=$(pct exec "$CTID" -- hostname -I | awk '{print $1}')
pct set "$CTID" --description "SignalBox · http://${CT_IP}:${SB_PORT}" >/dev/null 2>&1 || true

echo
ok "${B}SignalBox is running.${N}"
echo
echo "  Open:        ${B}http://${CT_IP}:${SB_PORT}${N}"
if [ -n "$CODE" ]; then
  echo "  Setup code:  ${B}${CODE}${N}"
else
  echo "  Setup code:  run  pct exec ${CTID} -- docker logs signalbox"
fi
echo "  Update:      pct exec ${CTID} -- signalbox-update   (or signalbox-update in the container's Console)"
yes_no "$CONSOLE" || echo "  Console:     set root's password first:  pct exec ${CTID} -- passwd"
[ -n "$MEDIA_DIR" ] && echo "  Media:       in SignalBox, Settings → Video playback: map Radarr/Sonarr folders to /media/…
               (the files must be readable by everyone, e.g. chmod -R o+rX, since the container is unprivileged)"
[ -n "$RENDER_GID" ] && echo "  Graphics:    in SignalBox, Settings → Video playback → Converting: pick VA-API and press Test"
echo
