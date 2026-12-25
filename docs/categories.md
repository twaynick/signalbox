# Categories

If you're in the mood for a Christmas movie, open the **Library** and pick **Categories**. You get your movies and shows sorted by what they are: Christmas, comedy, horror, space, heists and so on. It works the same on the web and in the TV apps.

Open a category to see what's in it. If it has both movies and shows, you can switch between them at the top. On a computer you can also stay on the normal Library page and pick a category from the menu next to the search box, which is handy when you want to sort it or see what's missing.

Search knows them too. Type "christmas" and the category is the first thing you see. On the web, the categories on a movie or show's page are links to everything else like it.

A category only appears when you have something in it. Christmas moves to the front in November and December, and Halloween does in October.

## Where they come from

You don't set anything up or tag anything yourself. Genres like comedy and drama come from Radarr and Sonarr. The two don't always use the same name for the same thing, so SignalBox puts "Sci-Fi" and "Science Fiction" together, for example.

Christmas isn't a genre to either of them. For that, and things like time travel, zombies or true stories, SignalBox looks at the keywords people have added on TMDB. For movies they come along with Radarr, from version 5.25 on. Sonarr doesn't have them for shows, so SignalBox asks Seerr if you've connected it, or TMDB if you've saved a free key under **Settings → Video playback**. It reads them in the background and keeps them for a week.

When there are no keywords for a title, SignalBox goes by its name and description. That catches a show called "A Christmas Something", but it can miss one that never mentions it.

A show counts as a whole. One with a single Christmas episode usually isn't under Christmas.

## Kids

[Kids' limits](/docs/people-and-requests/#kids-limits) apply here as well. Someone with a limit only sees the movies and shows they're allowed to watch, and a category with nothing left in it disappears for them.
