# Scrutiny

Scrutiny keeps an eye on the SMART data from your hard drives and SSDs, so you hear about a dying drive before it dies. SignalBox puts the results on your dashboard.

## Set it up

Scrutiny's API doesn't have a sign-in, so there's no key. In SignalBox, open **Settings → Services → Monitoring → Scrutiny**, put in the address of its web app (usually port `8080`), and press **Test and save**. The test tells you how many drives it found.

The Scrutiny collector on each machine keeps sending drive data to the web app as usual. You don't need to change anything there.

## What you get

A **Drives** card with every drive Scrutiny knows about. Anything failing goes to the top in red, then drives worth keeping an eye on in amber, then the healthy ones. Each drive shows its name, model, size, temperature and how long it's been powered on.

"Failing" means the drive's own SMART check failed. "Watch" means it passed SMART but crossed one of Scrutiny's stricter thresholds, which are based on real-world failure rates.

## Good to know

Drives you've archived in Scrutiny are left out. If you give a drive a friendly name in Scrutiny, SignalBox uses that name too.
