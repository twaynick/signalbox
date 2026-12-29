#!/usr/bin/env bash
# SignalBox: one-step install on Proxmox VE.
#
# Run on the Proxmox host as root:
#   bash signalbox-lxc.sh
#
# It creates an unprivileged Debian LXC, installs Docker inside it, and starts SignalBox.
# Default Install picks everything itself and asks only what it can't know (a media folder, and
# which storage to use if there's more than one). Advanced Install asks about every setting.
#
# Any answer can be given up front as an environment variable, and that question is then skipped.
# YES=1 skips every question, e.g.:
#   CTID=120 MEDIA_DIR=/mnt/media GPU=yes YES=1 bash signalbox-lxc.sh
# Names: CTID HOSTNAME_ CORES MEMORY DISK STORAGE TPL_STORAGE BRIDGE IP GW IP6 VLAN DNS TZ_
#        SB_PORT GPU GPU_DEV MEDIA_DIR CONSOLE VERBOSE TEMPLATE SB_IMAGE
#
# The look and the order of the menus follow the Proxmox VE community scripts
# (https://community-scripts.org). The code here is SignalBox's own.

set -Eeuo pipefail
# Commands run inside the container inherit this shell's locale; a fresh Debian template only has C.UTF-8
export LANG=C.UTF-8 LC_ALL=C.UTF-8

SB_IMAGE="${SB_IMAGE:-ghcr.io/twaynick/signalbox:latest}"
METHOD=default
CREATED=
SPIN_PID=
LOG=
WORK=

# ---------- Looks ----------
if [ -t 1 ]; then
  TTY=1; RD=$'\e[1;31m'; GN=$'\e[1;92m'; YW=$'\e[33m'; BL=$'\e[1;36m'; UL=$'\e[4m'; N=$'\e[0m'
  TO=$'\e[7G'  # terminals disagree on how wide some icons are, so go to a fixed column after one
else
  TTY=; RD=; GN=; YW=; BL=; UL=; N=; TO='  '
fi

header() {
  if [ -n "$TTY" ]; then printf '\e[H\e[2J'; fi
  cat <<'BANNER'
   _____ _                   ______
  / ___/(_)___ _____  ____ _/ / __ )____  _  __
  \__ \/ / __ `/ __ \/ __ `/ / __  / __ \| |/_/
 ___/ / / /_/ / / / / /_/ / / /_/ / /_/ />  <
/____/_/\__, /_/ /_/\__,_/_/_____/\____/_/|_|
       /____/

BANNER
}
heading() { printf '  %s%s%s%s%s\n' "$1" "$TO" "$RD" "$2" "$N"; }              # icon, text
detail()  { printf '  %s%s%s%s: %s%s%s\n' "$1" "$TO" "$GN" "$2" "$UL" "$3" "$N"; }  # icon, label, value
ok()      { spin_stop; printf '  ✔️%s%s%s%s\n' "$TO" "$GN" "$*" "$N"; }
warn()    { spin_stop; printf '  ⚠️%s%s%s%s\n' "$TO" "$YW" "$*" "$N"; }
die()     { spin_stop; printf '  ✖️%s%s%s%s\n' "$TO" "$RD" "$*" "$N" >&2; clean_up_offer; exit 1; }

spin_start() { # the message shown while something runs
  if [ -z "$TTY" ] || yes_no "${VERBOSE:-no}"; then printf '  ⏳  %s\n' "$1"; return; fi
  printf '\e[?25l'
  (
    trap - ERR EXIT
    trap 'exit 0' TERM
    while :; do
      for c in ⠋ ⠙ ⠹ ⠸ ⠼ ⠴ ⠦ ⠧ ⠇ ⠏; do printf '\r\e[2K %s%s %s%s' "$YW" "$c" "$1" "$N"; sleep 0.1; done
    done
  ) &
  SPIN_PID=$!
}
spin_stop() {
  if [ -z "$SPIN_PID" ]; then return 0; fi
  kill "$SPIN_PID" 2>/dev/null || true
  wait "$SPIN_PID" 2>/dev/null || true
  SPIN_PID=
  printf '\r\e[2K\e[?25h'
}

# run "Doing it" command…   Output goes to the log, or to the screen in verbose mode.
run() {
  local msg=$1 rc=0
  shift
  spin_start "$msg"
  if yes_no "${VERBOSE:-no}"; then "$@" 2>&1 | tee -a "$LOG" || rc=$?; else "$@" >>"$LOG" 2>&1 || rc=$?; fi
  spin_stop
  return "$rc"
}
# For die messages after a failed run: what the command itself said
show_log() {
  if yes_no "${VERBOSE:-no}" || [ ! -s "$LOG" ]; then return 0; fi
  printf '\n  The last lines it printed:\n' >&2
  tail -n 12 "$LOG" | sed 's/^/    /' >&2
  printf '  Everything is in %s\n\n' "$LOG" >&2
}

# ---------- When something goes wrong ----------
clean_up_offer() {
  if [ -z "$CREATED" ]; then return 0; fi
  local id=$CREATED ans=
  CREATED=
  if [ -z "${YES:-}" ] && has_tty; then
    printf '\n  Container %s is only half made. Remove it? [y/N]: ' "$id" >&2
    read -r ans </dev/tty || true
    if yes_no "$ans"; then
      pct stop "$id" >/dev/null 2>&1 || true
      if pct destroy "$id" >/dev/null 2>&1; then printf '  Removed container %s.\n' "$id" >&2; return 0; fi
      printf "  Couldn't remove it.\n" >&2
    fi
  fi
  printf '  To remove the half-made container and start over:  pct stop %s; pct destroy %s\n' "$id" "$id" >&2
}
stopped() { # exit code, line
  # Inside $(…) just pass the code on; the main script decides what it means
  if [ "$BASH_SUBSHELL" -gt 0 ]; then exit "$1"; fi
  spin_stop
  printf '  ✖️%s%sStopped at line %s. Nothing after this step was done.%s\n' "$TO" "$RD" "$2" "$N" >&2
  show_log
  clean_up_offer
  exit 1
}
exec 8>&1 9>&2
interrupted() {
  trap - INT TERM
  exec >&8 2>&9  # Ctrl+C can land while output is going to the log
  spin_stop
  printf '\n' >&2
  die "Stopped."
}
leave() {
  spin_stop
  if [ -n "$WORK" ]; then rm -rf "$WORK"; fi
  if [ -n "$LOG" ] && [ ! -s "$LOG" ]; then rm -f "$LOG"; fi  # nothing in it to look at
}
trap 'stopped $? $LINENO' ERR
trap interrupted INT TERM
trap leave EXIT

# ---------- Small helpers ----------
yes_no()  { case "${1,,}" in y|yes|true|1) return 0 ;; *) return 1 ;; esac; }
has_tty() { { : </dev/tty; } 2>/dev/null; }
is_int()  { [[ "$1" =~ ^[1-9][0-9]{0,8}$ ]]; }
is_ipv4() {
  local o
  [[ "$1" =~ ^([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})$ ]] || return 1
  for o in "${BASH_REMATCH[@]:1}"; do [ "$((10#$o))" -le 255 ] || return 1; done
}
gb() { awk -v k="$1" 'BEGIN { printf "%.1fGB", k / 1048576 }'; }

# Storages that can hold something, one per line: name type freeKB usedKB
storages() { pvesm status -content "$1" 2>/dev/null | awk 'NR > 1 && $3 == "active" { print $1, $2, $6, $5 }' || true; }
first_storage() { awk 'NR == 1 { print $1 }' <<<"$1"; }
has_storage() { awk -v s="$2" '$1 == s { f = 1 } END { exit !f }' <<<"$1"; }

gpu_vendor() { # /dev/dri/renderD128 → Intel, AMD, NVIDIA or nothing
  case "$(cat "${SYS_DRM:-/sys/class/drm}/${1##*/}/device/vendor" 2>/dev/null || true)" in
    0x8086) echo Intel ;; 0x1002) echo AMD ;; 0x10de) echo NVIDIA ;;
  esac
}

# ---------- Checking answers ----------
# Each one prints what's wrong with a value, or nothing if it's fine.
problem_with() { # NAME value
  local v=$2
  case "$1" in
    CTID)
      if ! is_int "$v" || [ "$v" -lt 100 ]; then echo "The container ID has to be a number, 100 or higher."
      # Asks the whole cluster, and counts VMs as well as containers
      elif ! pvesh get /cluster/nextid --vmid "$v" >/dev/null 2>&1; then echo "ID $v is already used by another container or VM. Pick another one."; fi ;;
    HOSTNAME_)
      [[ "$v" =~ ^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$ ]] || echo "A hostname can only have letters, numbers and dashes." ;;
    CORES)  if ! is_int "$v"; then echo "CPU cores has to be a whole number."
            elif [ "$v" -gt "$(nproc)" ]; then echo "This host only has $(nproc) CPU cores."; fi ;;
    MEMORY) if ! is_int "$v" || [ "$v" -lt 512 ]; then echo "Memory is in MiB and has to be at least 512."; fi ;;
    DISK)   if ! is_int "$v" || [ "$v" -lt 4 ]; then echo "Disk size is in GB and has to be at least 4."; fi ;;
    STORAGE)     has_storage "$ROOT_LIST" "$v" || echo "'$v' isn't an active storage that can hold container disks." ;;
    TPL_STORAGE) has_storage "$TPL_LIST" "$v" || echo "'$v' isn't an active storage that can hold container templates." ;;
    BRIDGE) [[ "$v" =~ ^[A-Za-z0-9_.-]+$ ]] || echo "That isn't a bridge name. It's usually vmbr0." ;;
    IP)
      if [ "$v" = dhcp ]; then :
      elif [[ "$v" != */* ]] || ! is_ipv4 "${v%/*}" || ! is_int "${v#*/}" || [ "${v#*/}" -gt 32 ]; then echo "Use dhcp, or an address with its mask, like 192.168.1.140/24."; fi ;;
    GW)   if [ -n "$v" ] && ! is_ipv4 "$v"; then echo "The gateway has to be an address like 192.168.1.1."; fi ;;
    IP6)  case "$v" in none|auto|dhcp) ;; *) echo "IPv6 can be none, auto or dhcp." ;; esac ;;
    VLAN) if [ -n "$v" ] && { ! is_int "$v" || [ "$v" -gt 4094 ]; }; then echo "A VLAN tag is a number from 1 to 4094. Leave it blank for none."; fi ;;
    DNS)  if [ -n "$v" ] && ! is_ipv4 "$v" && ! [[ "$v" =~ ^[0-9a-fA-F:]*:[0-9a-fA-F:]*$ ]]; then echo "The DNS server has to be an address like 192.168.1.1. Leave it blank to use the host's."; fi ;;
    TZ_)  if [[ "$v" == *..* || "$v" == /* || -z "$v" ]] || [ ! -f "/usr/share/zoneinfo/$v" ]; then echo "'$v' isn't a time zone. They look like America/Chicago."; fi ;;
    SB_PORT) if ! is_int "$v" || [ "$v" -gt 65535 ]; then echo "The port has to be a number from 1 to 65535."; fi ;;
    GPU_DEV) if yes_no "$GPU" && [ ! -c "$v" ]; then echo "$v isn't a device on this host. Check 'ls -l /dev/dri' (the host needs its graphics driver loaded)."; fi ;;
    MEDIA_DIR)
      if [ -z "$v" ]; then :
      elif [[ "$v" != /* ]] || [ ! -d "$v" ]; then echo "$v isn't a folder on this host. Use the full path, like /mnt/media."
      elif [[ "$v" == *,* ]]; then echo "Proxmox can't share a folder that has a comma in its name."; fi ;;
  esac
}

# ---------- Dialogs ----------
# How tall a box has to be for its text (60 letters fit on a line)
lines() { printf '%b\n' "$1" | fold -s -w 60 | wc -l; }
# Return 0 for an answer (in $ANS), 1 for Back. Esc leaves the installer.
# Without whiptail they turn into plain questions.
ANS=
BACK=Back
TITLE_BAR="SignalBox · Proxmox VE installer"
cancelled() { header; heading "🚪" "Cancelled. Nothing was changed."; exit 0; }
wt() { # whiptail, with its answer in $ANS
  local rc=0
  ANS=$(whiptail --backtitle "$TITLE_BAR" --cancel-button "$BACK" "$@" 3>&1 1>&2 2>&3 </dev/tty) || rc=$?
  if [ "$rc" -gt 1 ]; then cancelled; fi
  return "$rc"
}
plain() { # question, default
  printf '\n%s\n' "$1"
  read -r -p "  [${2:-blank}]: " ANS </dev/tty || cancelled
  ANS=${ANS:-$2}
}
ask_text() { # title, text, default
  if [ -n "$PLAIN" ]; then plain "$1: $2" "$3"; return; fi
  wt --title " $1 " --inputbox "\n$2" $(($(lines "$2") + 9)) 66 -- "$3"
}
ask_yes() { # title, text, yes|no by default → ANS yes/no
  if [ -n "$PLAIN" ]; then plain "$1: $2 (yes or no)" "$3"; if yes_no "$ANS"; then ANS=yes; else ANS=no; fi; return; fi
  # A menu, not a yes/no box, so that Back still fits
  wt --title " $1 " --notags --default-item "$3" --menu "\n$2" $(($(lines "$2") + 11)) 66 2 yes "Yes" no "No"
}
ask_menu() { # title, text, default, then value label pairs
  local title=$1 text=$2 def=$3 i
  shift 3
  if [ -n "$PLAIN" ]; then
    for ((i = 1; i <= $#; i += 2)); do text+=$'\n'"    ${!i}"; done
    plain "$title: $text" "$def"
    for ((i = 1; i <= $#; i += 2)); do if [ "$ANS" = "${!i}" ]; then return 0; fi; done
    ANS=$def; return 0
  fi
  local rows=$(($# / 2))
  if [ "$rows" -gt 8 ]; then rows=8; fi
  wt --title " $title " --notags --default-item "$def" --menu "\n$text" $((rows + $(lines "$text") + 9)) 66 "$rows" "$@"
}
complain() {
  if [ -n "$PLAIN" ]; then printf '  %s\n' "$1"; return; fi
  whiptail --backtitle "$TITLE_BAR" --title " That won't work " --msgbox "\n$1" 11 66 </dev/tty >/dev/tty 2>&1 || true
}
# Ask for text until it's something that works, then store it
set_text() { # VAR, title, text
  local p
  while :; do
    ask_text "$2" "$3" "${!1}" || return 1
    p=$(problem_with "$1" "$ANS")
    if [ -z "$p" ]; then printf -v "$1" '%s' "$ANS"; return 0; fi
    complain "$p"
  done
}
set_yes() { ask_yes "$2" "$3" "${!1}" || return 1; printf -v "$1" '%s' "$ANS"; }
set_storage() { # VAR, list, title, text
  local name type free used args=()
  while read -r name type free used; do
    if [ -n "$name" ]; then args+=("$name" "$(printf '%-16s %-9s %9s free' "$name" "$type" "$(gb "$free")")"); fi
  done <<<"$2"
  ask_menu "$3" "$4" "${!1}" "${args[@]}" || return 1
  printf -v "$1" '%s' "$ANS"
}

# ---------- Advanced: one function per screen ----------
ask_CTID()      { set_text CTID "Container ID" "The number Proxmox knows this container by."; }
ask_HOSTNAME_() { set_text HOSTNAME_ "Hostname" "The container's name on your network."; }
ask_DISK()      { set_text DISK "Disk size" "In GB. Pick more if you plan to keep offline downloads or lots of artwork."; }
ask_CORES()     { set_text CORES "CPU cores" "Two is plenty, unless SignalBox converts video without a graphics chip."; }
ask_MEMORY()    { set_text MEMORY "Memory" "In MiB. 2048 is 2 GB."; }
ask_STORAGE()   { set_storage STORAGE "$ROOT_LIST" "Container storage" "Where should the container's disk go?"; }
ask_TPL_STORAGE() { set_storage TPL_STORAGE "$TPL_LIST" "Template storage" "Where should the Debian template be kept?"; }
ask_BRIDGE() {
  local b args=()
  for b in "${SYS_NET:-/sys/class/net}"/*/bridge; do
    b=${b%/bridge}; b=${b##*/}
    case "$b" in '*'|fwbr*|docker*|br-*) ;; *) args+=("$b" "$b") ;; esac
  done
  if [ "${#args[@]}" -eq 0 ]; then set_text BRIDGE "Network bridge" "The Proxmox bridge to connect to."; return; fi
  ask_menu "Network bridge" "The Proxmox bridge to connect to." "$BRIDGE" "${args[@]}" || return 1
  BRIDGE=$ANS
}
ask_IP() {
  local kind=dhcp old=$IP
  if [ "$IP" != dhcp ]; then kind=static; fi
  while :; do
    ask_menu "IPv4 address" "How does the container get its address?" "$kind" \
      dhcp "Automatic (DHCP)" static "Static, I'll type it in" || { IP=$old; return 1; }
    kind=$ANS
    if [ "$kind" = dhcp ]; then IP=dhcp; return 0; fi
    if [ "$IP" = dhcp ]; then IP=""; fi
    if set_text IP "IPv4 address" "With its mask, like 192.168.1.140/24."; then
      if [ "$IP" != dhcp ]; then return 0; fi
      kind=dhcp
    fi
  done
}
ask_GW()   { set_text GW "Gateway" "Usually your router's address."; }
ask_IP6()  {
  ask_menu "IPv6" "Leave this alone if you don't use IPv6." "$IP6" \
    none "Don't set it up" auto "Automatic (SLAAC)" dhcp "DHCPv6" || return 1
  IP6=$ANS
}
ask_VLAN()    { set_text VLAN "VLAN tag" "Leave it blank if you don't use VLANs."; }
ask_DNS()     { set_text DNS "DNS server" "Leave it blank to use the same one as this host."; }
ask_TZ_()     { set_text TZ_ "Time zone" "Used for release dates and air times."; }
ask_SB_PORT() { set_text SB_PORT "Port" "The port you'll open SignalBox on."; }
ask_GPU()     { set_yes GPU "GPU passthrough" "Let SignalBox use the graphics chip to convert video?\nWorks with Intel and AMD."; }
ask_GPU_DEV() {
  local d args=()
  for d in /dev/dri/renderD*; do if [ -c "$d" ]; then args+=("$d" "$d  $(gpu_vendor "$d")"); fi; done
  if [ "${#args[@]}" -eq 0 ]; then set_text GPU_DEV "Graphics device" "The device to pass in."; return; fi
  ask_menu "Graphics device" "Which one should SignalBox use?" "$GPU_DEV" "${args[@]}" || return 1
  GPU_DEV=$ANS
}
ask_MEDIA_DIR() { set_text MEDIA_DIR "Media folder" "The folder on this host with your movies and shows, for the video player. SignalBox can only read it.\n\nLeave it blank to skip this for now."; }
ask_CONSOLE() { set_yes CONSOLE "Console" "Log in to this container's Console in Proxmox automatically, as root?"; }
ask_VERBOSE() { set_yes VERBOSE "Verbose mode" "Show everything the installer runs?"; }
ask_CONFIRM() {
  local net=$IP
  if [ "$net" != dhcp ]; then net+=" via ${GW:-no gateway}"; fi
  ask_menu "Ready to go" "Container $CTID '$HOSTNAME_'
$CORES cores, $MEMORY MiB memory, ${DISK} GB on $STORAGE
$BRIDGE${VLAN:+ (VLAN $VLAN)}, $net, port $SB_PORT
Graphics: $(if yes_no "$GPU"; then echo "$GPU_DEV"; else echo none; fi)
Media: ${MEDIA_DIR:-none}" go go "Create the container" stop "Cancel" || return 1
  if [ "$ANS" != go ]; then cancelled; fi
}
wanted() { # is this screen needed, given the other answers?
  if [[ " $GIVEN " == *" $1 "* ]]; then return 1; fi
  case "$1" in
    GW) [ "$IP" != dhcp ] ;;
    TPL_STORAGE) [ "$(wc -l <<<"$TPL_LIST")" -gt 1 ] ;;
    GPU_DEV) yes_no "$GPU" ;;
  esac
}
# Walk through screens; Back goes to the last one that was shown, or out of the first one (returns 1)
walk() {
  local shown=() i=0 screens=("$@")
  while [ "$i" -lt "${#screens[@]}" ]; do
    if ! wanted "${screens[$i]}"; then i=$((i + 1)); continue; fi
    if "ask_${screens[$i]}"; then
      shown+=("$i"); i=$((i + 1))
    elif [ "${#shown[@]}" -gt 0 ]; then
      i=${shown[-1]}; unset 'shown[-1]'
    else
      return 1
    fi
  done
}

# ---------- Checks ----------
header
[ "$(id -u)" -eq 0 ] || die "Run this as root on the Proxmox host."
{ command -v pct && command -v pveam && command -v pvesm; } >/dev/null || die "This has to run on a Proxmox VE host (pct and pveam weren't found)."
if [ -z "${YES:-}" ] && ! has_tty; then die "There's no keyboard to ask questions with. Set YES=1 to take the defaults."; fi
PLAIN=
if ! command -v whiptail >/dev/null || [ "${TERM:-dumb}" = dumb ]; then PLAIN=1; fi
LOG=$(mktemp /tmp/signalbox-install.XXXXXX)

ROOT_LIST=$(storages rootdir)
TPL_LIST=$(storages vztmpl)
[ -n "$ROOT_LIST" ] || die "No storage here can hold container disks (content type 'rootdir')."
[ -n "$TPL_LIST" ] || die "No storage here holds container templates (content type 'vztmpl')."

# ---------- Defaults ----------
# Remember what was given up front, so those questions are skipped
GIVEN=
for v in CTID HOSTNAME_ CORES MEMORY DISK STORAGE TPL_STORAGE BRIDGE IP GW IP6 VLAN DNS TZ_ SB_PORT GPU GPU_DEV MEDIA_DIR CONSOLE VERBOSE; do
  if [ -n "${!v:-}" ]; then GIVEN+=" $v"; fi
done
CTID="${CTID:-$(pvesh get /cluster/nextid | tr -d '"')}"
HOSTNAME_="${HOSTNAME_:-signalbox}"
CORES="${CORES:-$(n=$(nproc); echo $((n < 2 ? n : 2)))}"
MEMORY="${MEMORY:-2048}"
DISK="${DISK:-8}"
STORAGE="${STORAGE:-$(first_storage "$ROOT_LIST")}"
TPL_STORAGE="${TPL_STORAGE:-$(first_storage "$TPL_LIST")}"
BRIDGE="${BRIDGE:-vmbr0}"
IP="${IP:-dhcp}"
GW="${GW:-$(ip route 2>/dev/null | awk '/^default/ && !f { print $3; f = 1 }' || true)}"
IP6="${IP6:-none}"
VLAN="${VLAN:-}"
DNS="${DNS:-}"
TZ_="${TZ_:-$(timedatectl show -p Timezone --value 2>/dev/null || true)}"
TZ_="${TZ_:-America/Chicago}"
SB_PORT="${SB_PORT:-1111}"
MEDIA_DIR="${MEDIA_DIR:-}"
CONSOLE="${CONSOLE:-yes}"
VERBOSE="${VERBOSE:-no}"
# The first Intel or AMD chip. NVIDIA cards can't be used this way.
FOUND_GPU=
for d in /dev/dri/renderD*; do
  if [ -c "$d" ]; then case "$(gpu_vendor "$d")" in Intel|AMD) FOUND_GPU=$d; break ;; esac; fi
done
GPU="${GPU:-$(if [ -n "$FOUND_GPU" ]; then echo yes; else echo no; fi)}"
GPU_DEV="${GPU_DEV:-${FOUND_GPU:-/dev/dri/renderD128}}"

for v in $GIVEN; do
  p=$(problem_with "$v" "${!v}")
  if [ -n "$p" ]; then die "$v: $p"; fi
done

# ---------- Questions ----------
if [ -z "${YES:-}" ]; then
  while :; do
    BACK=Exit
    ask_menu "SignalBox" "This makes a new Debian container on $(hostname -s) and installs SignalBox in it.

Default: $CORES CPU cores, $MEMORY MiB memory, $DISK GB disk, $IP" default \
      default "Default Install" advanced "Advanced Install" exit "Exit" || cancelled
    METHOD=$ANS
    BACK=Back
    case "$METHOD" in
      exit) cancelled ;;
      default)
        screens=()
        if [ "$(wc -l <<<"$ROOT_LIST")" -gt 1 ]; then screens+=(STORAGE); fi
        screens+=(MEDIA_DIR)
        if walk "${screens[@]}"; then break; fi ;;
      advanced)
        if walk CTID HOSTNAME_ DISK CORES MEMORY STORAGE TPL_STORAGE BRIDGE IP GW IP6 VLAN DNS TZ_ SB_PORT \
          GPU GPU_DEV MEDIA_DIR CONSOLE VERBOSE CONFIRM; then break; fi ;;
    esac
  done
fi
# The defaults need checking too, before anything is made
for v in CTID TZ_ GPU_DEV; do
  p=$(problem_with "$v" "${!v}")
  if [ -n "$p" ]; then die "$p"; fi
done

# ---------- Summary ----------
header
if [ "$METHOD" = advanced ]; then heading "🧩" "Using Advanced Install on node $(hostname -s)"; else heading "⚙️" "Using Default Install on node $(hostname -s)"; fi
echo
PVE_VERSION=$(pveversion 2>/dev/null | sed -nE 's#.*pve-manager/([0-9][^/ ]*).*#\1#p' || true)
# Proxmox 9 runs Debian 13 containers; older Proxmox versions top out at Debian 12
PVE_MAJOR=${PVE_VERSION%%.*}
printf '  💡%s%sPVE Version %s (Kernel: %s)%s\n' "$TO" "$GN" "${PVE_VERSION:-unknown}" "$(uname -r)" "$N"
detail "🖥️" "Operating System" "debian"
detail "📦" "Container Type" "Unprivileged"
detail "🆔" "Container ID" "$CTID"
detail "🏠" "Hostname" "$HOSTNAME_"
detail "💾" "Disk Size" "$DISK GB"
detail "🧠" "CPU Cores" "$CORES"
detail "🛠️" "RAM Size" "$MEMORY MiB"
detail "🌉" "Bridge" "$BRIDGE"
detail "📡" "IPv4" "$IP"
if [ "$IP" != dhcp ]; then detail "🌐" "Gateway" "${GW:-none}"; fi
if [ "$IP6" != none ]; then detail "📡" "IPv6" "$IP6"; fi
if [ -n "$VLAN" ]; then detail "🏷️" "VLAN Tag" "$VLAN"; fi
if [ -n "$DNS" ]; then detail "🔍" "DNS Server" "$DNS"; fi
detail "🔌" "Port" "$SB_PORT"
if yes_no "$GPU"; then detail "🎮" "GPU Passthrough" "$GPU_DEV"; else detail "🎮" "GPU Passthrough" "no"; fi
detail "🎬" "Media Folder" "${MEDIA_DIR:-none}"
detail "🔑" "Console Auto Login" "$(if yes_no "$CONSOLE"; then echo yes; else echo no; fi)"
detail "🕒" "Timezone" "$TZ_"
detail "🔍" "Verbose Mode" "$(if yes_no "$VERBOSE"; then echo yes; else echo no; fi)"
heading "🚀" "Creating a SignalBox LXC using the above $METHOD settings"

# ---------- Storage and template ----------
validated() { # label, list, name, GB needed
  local type free used
  read -r type free used < <(awk -v s="$3" '$1 == s { print $2, $3, $4 }' <<<"$2") || true
  ok "$1 '$3' ($type) validated - Free: $(gb "$free")  Used: $(gb "$used")"
  if [ "$free" -lt "$(($4 * 1048576))" ]; then warn "'$3' has less than $4 GB free. The container may run out of room."; fi
}
validated "Storage" "$ROOT_LIST" "$STORAGE" "$DISK"
validated "Template storage" "$TPL_LIST" "$TPL_STORAGE" 0
if [ -f /etc/pve/corosync.conf ]; then
  QUORUM=$(pvecm status 2>/dev/null || true)
  [[ "$QUORUM" =~ Quorate:[[:space:]]+Yes ]] || die "This Proxmox cluster doesn't have a quorum, so it can't make containers. Check 'pvecm status'."
  ok "Cluster is quorate"
fi

if [ -z "${TEMPLATE:-}" ]; then
  # Without the internet, the list from last time is still fine
  run "Searching for a template" pveam update || warn "Couldn't refresh the template list, so I'm using the one that's already here."
  if [ "${PVE_MAJOR:-0}" -ge 9 ]; then DEB_PATTERN='^debian-[0-9]+-standard_'; else DEB_PATTERN='^debian-12-standard_'; fi
  # The list has templates for other processors too (arm64 sorts after amd64), so match this host's
  ARCH=$(dpkg --print-architecture 2>/dev/null || echo amd64)
  TEMPLATE=$(pveam available --section system | awk '{print $2}' | grep -E "$DEB_PATTERN" | grep -E "_${ARCH}\.tar\." | sort -V | tail -1 || true)
  [ -n "$TEMPLATE" ] || die "Couldn't find a Debian template for ${ARCH} in 'pveam available'."
  ok "Template search completed"
fi
HAVE=$(pveam list "$TPL_STORAGE" || true)
if [[ "$HAVE" == *"$TEMPLATE"* ]]; then
  WHERE=local
else
  run "Downloading $TEMPLATE" pveam download "$TPL_STORAGE" "$TEMPLATE" || { show_log; die "Couldn't download the template."; }
  WHERE=downloaded
fi
ok "Template ${BL}${TEMPLATE}${N} [$WHERE]"

# ---------- Create ----------
NET="name=eth0,bridge=${BRIDGE},ip=${IP}"
if [ "$IP" != dhcp ] && [ -n "$GW" ]; then NET+=",gw=${GW}"; fi
if [ "$IP6" != none ]; then NET+=",ip6=${IP6}"; fi
if [ -n "$VLAN" ]; then NET+=",tag=${VLAN}"; fi
# shellcheck disable=SC2054  # the commas are Proxmox's
ARGS=(
  --hostname "$HOSTNAME_" --cores "$CORES" --memory "$MEMORY" --swap 512
  --rootfs "${STORAGE}:${DISK}" --net0 "$NET"
  --unprivileged 1 --features nesting=1,keyctl=1 --onboot 1 --ostype debian
  --timezone "$TZ_" --description "SignalBox · http://<ip>:${SB_PORT}"
)
if [ -n "$DNS" ]; then ARGS+=(--nameserver "$DNS"); fi
if [ -n "$MEDIA_DIR" ]; then ARGS+=(--mp0 "${MEDIA_DIR},mp=/mnt/media,ro=1"); fi
run "Creating container $CTID" pct create "$CTID" "${TPL_STORAGE}:vztmpl/${TEMPLATE}" "${ARGS[@]}" \
  || { show_log; die "Proxmox couldn't create the container."; }
CREATED=$CTID
ok "Container ${BL}${CTID}${N} created"

# ---------- Start it, with the graphics chip ----------
inside() { pct exec "$CTID" -- "$@"; }
start_ct() {
  pct start "$CTID" || return 1
  for _ in $(seq 1 30); do if inside true >/dev/null 2>&1; then return 0; fi; sleep 1; done
  return 1
}
find_render_group() {
  RENDER_GID=$(inside getent group render | cut -d: -f3 || true)
  if [ -n "$RENDER_GID" ]; then return 0; fi
  inside groupadd -r render || return 1
  RENDER_GID=$(inside getent group render | cut -d: -f3 || true)
  [ -n "$RENDER_GID" ]
}
pass_gpu() {
  pct stop "$CTID" && pct set "$CTID" -dev0 "${GPU_DEV},gid=${RENDER_GID}" && start_ct && inside test -c "$GPU_DEV"
}
run "Starting container" start_ct || { show_log; die "The container didn't start."; }
RENDER_GID=""
if yes_no "$GPU"; then
  VENDOR=$(gpu_vendor "$GPU_DEV")
  heading "🎮" "Detected ${VENDOR:+$VENDOR }GPU"
  # Not through run: in verbose mode that's a pipe, and the group number would be lost
  find_render_group >>"$LOG" 2>&1 || { show_log; die "Couldn't make the render group in the container."; }
  run "Passing in $GPU_DEV" pass_gpu \
    || { show_log; die "Couldn't pass the graphics chip in. This needs a recent Proxmox 8 or newer. To go without it, run this again with GPU=no in front."; }
  ok "GPU passthrough configured (render:$RENDER_GID)"
fi
ok "Container started"

wait_online() {
  for _ in $(seq 1 60); do if inside getent hosts deb.debian.org; then return 0; fi; sleep 2; done
  return 1
}
run "Waiting for the network" wait_online || die "The container has no internet. Check the bridge and IP settings."
CT_IP=$(inside hostname -I | awk '{print $1}')
ok "Network reachable ($CT_IP)"

# ---------- Console ----------
# Like the Proxmox community scripts: the Console tab opens a root shell without asking for a password.
# Only people who can already open this container's Console in Proxmox get it.
if yes_no "$CONSOLE"; then
  # shellcheck disable=SC2016  # $TERM is for the container
  run "Setting up the Console" inside bash -c 'mkdir -p /etc/systemd/system/container-getty@1.service.d && cat > /etc/systemd/system/container-getty@1.service.d/override.conf <<"EOF"
[Service]
ExecStart=
ExecStart=-/sbin/agetty --autologin root --noclear --keep-baud tty%I 115200,38400,9600 $TERM
EOF
systemctl daemon-reload && systemctl restart container-getty@1.service' || { show_log; die "Couldn't set up the Console."; }
  ok "Console logs in as root"
fi

# ---------- Docker ----------
run "Customizing container" inside bash -c 'export DEBIAN_FRONTEND=noninteractive; apt-get update -qq && apt-get install -y -qq curl ca-certificates && apt-get upgrade -y -qq' \
  || { show_log; die "Couldn't update Debian inside the container."; }
ok "Container customized"
# shellcheck disable=SC2016  # $rc is for the container
run "Installing Docker (this takes a minute or two)" inside bash -c 'curl -fsSL https://get.docker.com -o /tmp/get-docker.sh && sh /tmp/get-docker.sh; rc=$?; rm -f /tmp/get-docker.sh; exit $rc' \
  || { show_log; die "Docker didn't install."; }
DOCKER_V=$(inside docker version --format '{{.Server.Version}}' 2>>"$LOG" || true)
[ -n "$DOCKER_V" ] || { show_log; die "Docker didn't start inside the container."; }
ok "Docker installed ($DOCKER_V)"

# ---------- SignalBox ----------
WORK=$(mktemp -d)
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
  echo "      # - /opt/repos:/repos   # optional, for GitHub, see signalbox.site/docs/services/github"
  if [ -n "$RENDER_GID" ]; then
    echo "    devices:"
    echo "      - ${GPU_DEV}:${GPU_DEV}"
    echo "    group_add:"
    echo "      - \"${RENDER_GID}\""
  fi
  echo ""
  echo "volumes:"
  echo "  signalbox-config:"
} > "$WORK/docker-compose.yml"
cat > "$WORK/signalbox-update" <<'UPD'
#!/usr/bin/env bash
# Pulls the newest SignalBox image and restarts it. Your settings stay.
set -e
cd /opt/signalbox
docker compose pull
docker compose up -d
docker image prune -f >/dev/null
echo "SignalBox is up to date."
UPD
inside mkdir -p /opt/signalbox
pct push "$CTID" "$WORK/docker-compose.yml" /opt/signalbox/docker-compose.yml
pct push "$CTID" "$WORK/signalbox-update" /usr/local/bin/signalbox-update --perms 0755

run "Downloading SignalBox" inside bash -c 'cd /opt/signalbox && docker compose pull -q' \
  || { show_log; die "Couldn't pull ${SB_IMAGE}. Is the package public on GitHub (or did the first release finish building)?"; }
ok "SignalBox downloaded"
run "Starting SignalBox" inside bash -c 'cd /opt/signalbox && docker compose up -d' || { show_log; die "SignalBox didn't start."; }
# From here on it's a working install, so a hiccup shouldn't offer to delete it
CREATED=

spin_start "Waiting for the setup code"
CODE=""
for _ in $(seq 1 30); do
  CODE=$(inside bash -c "docker logs signalbox 2>&1 | grep -oE 'setup code: +[0-9]{4} [0-9]{4}' | tail -1 | sed -E 's/setup code: +//'" || true)
  if [ -n "$CODE" ]; then break; fi
  sleep 2
done
spin_stop
pct set "$CTID" --description "SignalBox · http://${CT_IP}:${SB_PORT}" >/dev/null 2>&1 || true
ok "SignalBox started"
rm -f "$LOG"

# ---------- Done ----------
next() { printf '  %s%s%s%s%s\n        %s\n' "$1" "$TO" "$YW" "$2" "$N" "$3"; }  # icon, what it's for, the thing itself
echo
heading "🚀" "SignalBox is ready!"
next "🌐" "Open it at:" "${BL}http://${CT_IP}:${SB_PORT}${N}"
if [ -n "$CODE" ]; then
  next "🔐" "Your setup code:" "${BL}${CODE}${N}"
else
  next "🔐" "To see your setup code, run:" "pct exec ${CTID} -- docker logs signalbox"
fi
next "🔄" "To update later, run:" "pct exec ${CTID} -- signalbox-update"
if ! yes_no "$CONSOLE"; then next "🔑" "To use the Console, set a password first:" "pct exec ${CTID} -- passwd"; fi
if [ -n "$MEDIA_DIR" ]; then
  next "🎬" "To play your media:" "In Settings → Video playback, map your Radarr/Sonarr folders to /media/…"
  printf '        %s\n' "The files have to be readable by everyone, e.g. chmod -R o+rX"
fi
if [ -n "$RENDER_GID" ]; then next "🎮" "To convert video on the graphics chip:" "In Settings → Video playback → Converting, pick VA-API and press Test"; fi
echo
