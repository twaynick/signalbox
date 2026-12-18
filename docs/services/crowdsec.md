# CrowdSec

CrowdSec spots attacks in your logs and blocks the addresses behind them.

## Set it up

1. On the machine running CrowdSec, run `cscli bouncers add signalbox` and copy the key it prints.
2. In SignalBox, open **Settings → Services → Security → CrowdSec**.
3. Put in the local API's address (usually port `8080`), paste the key and press **Test and save**.

## What you get

A **CrowdSec** card with how many addresses are blocked, which ones your own machines caught most recently, and the most common reasons.

## Good to know

The bouncer key can only read decisions. SignalBox doesn't add or remove blocks.
