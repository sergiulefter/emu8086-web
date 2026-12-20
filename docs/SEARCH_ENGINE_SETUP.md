# Search and discovery

The [emulator](https://emu8086.sergiulefter.com/) and [guide](https://emu8086.sergiulefter.com/guide/)
are the two canonical URLs in [the sitemap](../public/sitemap.xml). Both have static HTML content
and links. The [robots file](../public/robots.txt) allows crawling and points to the sitemap.

## Original manual

The Vite plugin in [vite.config.ts](../vite.config.ts) adds a link to current compatibility
information on individual manual pages. It adds a `noindex` meta tag to menu and notice frames,
duplicate entry points, Windows setup instructions, licensing and legacy compatibility advice.
These pages remain accessible from Help. Keep them crawlable so search engines can see the tag.
Instruction references and tutorials remain eligible for indexing.

## After a release

1. Check both canonical pages and the sitemap on the [deployed site](DEPLOYMENT.md).
2. In [Google Search Console](https://search.google.com/search-console), select the
   `sergiulefter.com` domain property. In [Bing Webmaster Tools](https://www.bing.com/webmasters/),
   use the corresponding verified site. Submit the full
   [sitemap URL](https://emu8086.sergiulefter.com/sitemap.xml) if it is missing.
3. Inspect both URLs. Check the selected canonical, rendered text, guide links and indexing status.
   Inspect a legacy page such as `/documentation/requirements` separately to confirm the exclusion.
4. Compare clicks and impressions by page, query and device over comparable periods.
   Separate searches for the project by name from general searches for an 8086 emulator.
   Course schedules can affect traffic.

## GitHub and AI search

The repository's About field is managed on GitHub. Use the description in
[package.json](../package.json) as suggested copy and keep the homepage pointed at the live app.

When checking AI search answers, record the date, question and cited URL. Check claims about
supported programs against the [support matrix](SUPPORT_MATRIX.md) and
[known differences](KNOWN_UI_DIFFERENCES.md). An answer may describe the original Windows
application instead. Verify which source it cites before editing project documentation.
