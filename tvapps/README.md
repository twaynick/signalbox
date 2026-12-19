# SignalBox for LG (webOS) and Samsung (Tizen) TVs

One start page (`shell/`) for both: it finds SignalBox on the network (port 1111, the TV's own /24) or takes a typed address, then shows the server's TV page (`/tv/?app=lg|samsung`) full screen in a frame. The TV page asks it to leave or change server with `postMessage({ sb: 'exit' | 'changeServer' })`. The server lets only local files (`frame-ancestors 'self' file:`) frame `/tv/`.

- `lg/appinfo.json` and icons: the webOS app. `disableBackHistoryAPI` hands the Back key (461) to the page.
- `samsung/config.xml` and icon: the Tizen app. Media keys are registered with `tizen.tvinputdevice`.
- `bash tvapps/build.sh` makes `dist/signalbox-lg-vX.Y.Z.ipk` (with LG's `ares-package` from npm) and `dist/signalbox-samsung-vX.Y.Z/`. Samsung apps must be signed with your own Samsung certificate in Tizen Studio; set `SB_TIZEN_PROFILE` to a signing profile and have the `tizen` CLI on your PATH to get a `.wgt` too.
- `python3 tests/ui_tvapps.py` checks the start page in Chromium, pretending to be an LG TV.
