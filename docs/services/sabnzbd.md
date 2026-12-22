# SABnzbd

SABnzbd is a Usenet downloader.

## Set it up

1. In SABnzbd, go to **Config → General → Security** and copy the **API Key**. Make sure it's the API key and not the NZB key just below it.
2. In SignalBox, open **Settings → Services → Downloads → SABnzbd**, put in its address (often port `8080`), paste the key and press **Test and save**.

## What you get

Your downloads on the dashboard's **Downloads** card and on the Downloads page, with speed, time left, and **Pause all** and **Resume all**. Anything being unpacked or repaired shows under "Unpacking & moving", and everyone's Watchlist shows the progress too.

You can manage them from the Downloads page as well. Each download has buttons to pause it, move it to the top or remove it, and **Select** removes several in one go. Removing one deletes what's been downloaded so far. If Radarr or Sonarr asked for it, you can choose **Remove and find another**, and they'll block that release and look for a different one.

A download that's stuck unpacking has a stop button, and failed ones in History can be downloaded again.

You'll also see your free disk space, how much data you've used today and this month, and a History of finished and failed downloads.

If you've set a maximum line speed in SABnzbd (under **Config → General → Speed**), you get 100%, 50% and 25% speed buttons as well.
