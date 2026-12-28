# SEO audit

Done December 27, 2026 on https://tzigmond.github.io/upslope/, before and after the fixes.
Scores are from Lighthouse 13.9, one run each on a pretend slow phone or a computer. Runs vary by a few points.

## Scores

| Page | | Speed | Accessibility | Good practice | SEO | Layout jumps | Biggest item shows |
|---|---|---|---|---|---|---|---|
| Home, phone | before | 92 | 100 | 96 | 100 | 0.063 | 3.0 s |
| | after | 96 | 100 | 100 | 100 | 0 | 2.6 s |
| Home, computer | before | 81 | 100 | 96 | 100 | 0.106 | 2.1 s |
| | after | 83 | 100 | 100 | 100 | 0.001 | 2.1 s |
| Copper, phone | before | 52 | 100 | 96 | 100 | 0.712 | 2.4 s |
| | after | 73 | 100 | 100 | 100 | 0 | 1.9 s |

The SEO score was 100 before too, while Google could only see one nearly empty page. It checks a short list of basics, so don't read it as "good SEO".

## What was wrong, most important first, and what was fixed
1. **Every mountain was hidden behind a `#` link.** Search engines ignore that part, so 12 pages looked like one. Now each has a real address, such as `/mountains/copper-mountain-co/`. Old links still work.
2. **Pages were sent almost empty** and filled in by code. Now each arrives with its heading, facts and links already in it. The live numbers still need code.
3. **One title and description for everything** ("Upslope Snow"). Now each page has its own.
4. **No useful text about a mountain.** Each page now has facts from our own data: heights, usual temperature difference, where the snow number comes from, drive times and nearby mountains.
5. **Main heading on Home was only a mountain's name.** It now reads "Tomorrow's pick Winter Park", and the page explains itself below the table.
6. **No sitemap, canonical links or structured data.** All added. Structured data only says what is on the page: no ratings or reviews.
7. **Buttons where links belong.** Mountain names, map labels and "All mountains" are now real links that search engines and "open in new tab" can follow.
8. **The page jumped as it loaded,** worst on mountain pages. Space is now saved for the words.
9. **The font came from Google in two extra steps.** It is now one file on our own site, which is also more private.
10. **Missing descriptions on pictures, no icon, and no "page not found" page.** All added.
11. **Link previews** show each mountain's own picture and name.

## Checked again after the packing list, simpler home page and trail maps

| Page | Speed | Accessibility | Good practice | SEO | Layout jumps | Biggest item shows |
|---|---|---|---|---|---|---|
| Home, phone | 94 | 100 | 100 | 100 | 0 | 2.9 s |
| Home, computer | 94 | 100 | 100 | 100 | 0.004 | 1.0 s |
| Copper, phone | 75 | 100 | 100 | 100 | 0 | 1.5 s |

Three things came up, and all were changed:
1. **Home on a computer sometimes downloaded 15 MB.** The map started before the pick was known, so it loaded all of Colorado and then flew to the mountain. Now it waits for the pick, and downloads 8.8 MB.
2. **The trail map made a slow phone busier.** Runs are now drawn after the scenery, run names load only when the trail map is opened, and phones skip extra edge smoothing. Measured side by side on this computer, the page keeps a slow phone busy for about 1.35 seconds, against 1.15 without the trail map. The score is within 1 to 2 points.
3. **Runs and lifts can't be read on the map by a screen reader.** Copper's full list is on the page as text, under "Lifts and runs". The other 8 have no text list yet.

## What is left
- **Mountain pages on a phone keep it busy for about 1.3 to 1.8 seconds** while the 3D map starts. The numbers show first, so it is only noticeable if you scroll right away.
- **Home on a computer downloads about 8.8 MB,** nearly all of it the live 3D map. A still picture would be far lighter. That is a design choice, so it was left alone.
- **No robots.txt.** Search engines only read it at the very top of a website, `tzigmond.github.io/robots.txt`. A file inside `/upslope/` would be ignored. So we can't point to the sitemap from there or set rules for crawlers. Nothing is blocked today, so this does no harm.
- **Being on github.io** means sharing an address with everything else there. A custom domain would help people remember it, costs about $10 to $15 a year, and is easiest to move to early.

## What you need to do
1. **Google Search Console** (free, about 10 minutes): add `https://tzigmond.github.io/upslope/` as a "URL prefix" property. Choose the "HTML tag" check, and send Claude the tag to add.
2. In Search Console, open **Sitemaps** and enter `sitemap.xml`. Without this, Google may take a long time to find the pages.
3. Use **URL inspection**, then "Request indexing", for Home and two or three mountains.
4. **Bing Webmaster Tools** can copy everything from Search Console in one step.
5. Links from real people matter most now. Share it where it helps, such as a ski club or a school project page. Don't buy links.

New sites often wait weeks or months to show up. "Upslope" alone will be hard to win, because of the brewery and the weather word. Searches like "Copper Mountain summit wind chill tomorrow" are more realistic.
