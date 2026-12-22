#!/usr/bin/env bash
# A pretend Proxmox host for installer.test.js. The test copies this file under each command's name.
# Calls to pct are written to $FAKE_DIR/calls. FAKE_FAIL is a piece of a pct call that should fail.
cmd=${0##*/}
all="$cmd $*"
nap() { sleep "${FAKE_NAP:-0}"; }
case "$cmd" in
  id) echo 0 ;;
  sleep) if [ "$1" = 0.1 ] || [ -n "${FAKE_NAP:-}" ]; then exec /bin/sleep "$1"; fi ;;
  hostname) echo "${FAKE_NODE:-pve}" ;;
  uname) echo 6.17.13-2-pve ;;
  timedatectl) echo America/Chicago ;;
  dpkg) echo amd64 ;;
  nproc) echo 8 ;;
  ip) echo "default via 192.168.1.1 dev vmbr0" ;;
  pveversion) echo "pve-manager/9.3.1/abc (running kernel: 6.17.13-2-pve)" ;;
  pvesh) # get /cluster/nextid [--vmid N]
    if [ "${3:-}" = --vmid ]; then [ "$4" != 105 ] || { echo "VM 105 already exists" >&2; exit 2; }; echo "$4"; else echo 111; fi ;;
  pvesm)
    echo "Name Type Status Total Used Available %"
    echo "local dir active 23800000 12373196 11534336 50%"
    if [ "$3" = rootdir ] && [ -z "${FAKE_ONE_STORAGE:-}" ]; then echo "storage zfspool active 943100000 579547955 363541299 61%"; fi
    echo "offline nfs inactive 0 0 0 0%" ;;
  pveam)
    nap
    case "$1" in
      available)
        for t in debian-12-standard_12.12-1_amd64 debian-13-standard_13.1-2_amd64 debian-13-standard_13.1-2_arm64 ubuntu-24.04-standard_24.04-2_amd64; do echo "system $t.tar.zst"; done ;;
      list) echo "local:vztmpl/${FAKE_TEMPLATE:-debian-13-standard_13.1-2_amd64}.tar.zst zstd 123MB" ;;
    esac ;;
  pct)
    printf '%s\n' "$all" >> "$FAKE_DIR/calls"
    if [ -n "${FAKE_FAIL:-}" ] && [[ "$all" == *"$FAKE_FAIL"* ]]; then echo "it broke on purpose" >&2; exit 7; fi
    case "$all" in
      "pct push"*) cp "$3" "$FAKE_DIR/${4##*/}" ;;
      *"docker logs"*) echo "1234 5678" ;;
      *"docker version"*) echo 29.1.3 ;;
      *"hostname -I"*) echo "192.168.1.209 172.17.0.1" ;;
      *"getent group render"*) echo "render:x:992:" ;;
      "pct create"*|"pct start"*|*apt-get*|*get.docker*|*"compose pull"*) nap ;;
    esac ;;
esac
