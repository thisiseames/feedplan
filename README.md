# Feed

A private Instagram planner that lives on your iPhone. Plan the grid, build carousels and Reels, copy captions at posting time, and get calendar alarms.

There is no account, no server, and no subscription. Posts, photos and videos stay in the app's storage on the phone.

The GitHub repository and site address still use `feedplan` on purpose. That keeps the current Home Screen installation and its saved posts intact. The app itself is **Feed**.

## Install on iPhone

1. Open the site in **Safari**.
2. Tap **Share** → **Add to Home Screen**.
3. Open **Feed** from the new icon before adding any photos.
4. Tap the gear → **Back up now** and save the file to iCloud Drive.

Safari and the Home Screen app keep separate data on iPhone. Add content only inside the Home Screen app, otherwise it will look like the plan is missing.

## Everyday use

- **Feed** — the 3-across Instagram grid. Posted posts are newest first; scheduled posts show their date badge. Tap any post to open it full-screen and swipe through a carousel; **Edit** opens the editor. Tap **Swap**, then tap two posts with the same status to trade their places (scheduled posts swap their times; drafts and posted posts swap their order). Dragging works too.
- **+** — add photos and videos. Select several in the Library and tap **Make carousel** to combine them.
- **Editor** — reorder with Left/Right, use **Swap** to trade two items, or Remove. The first carousel item is the cover. For a Reel, choose a custom cover frame from the video.
- **Today** — the next 7 days (plus anything overdue). Copy the caption, save the media via the share sheet, open Instagram, or mark the post as posted.
- **Calendar** — month view with thumbnails. Tap a day to see its posts or add one for that date.
- **Settings → Calendar reminders** — download the next 14 days as alarms with captions and carousel order in the notes. If a post changes later, the app marks its event out of date and can download a replacement. Delete the old event in Calendar.
- **Settings → Backup** — one zip with every post and media file. Restoring replaces everything.

## Limits, deliberately

- No automatic posting. Instagram and TikTok only allow that through approved developer APIs and a server, with business accounts and ongoing maintenance. Feed prepares everything and hands it to Instagram through the phone's share sheet.
- No AI captions and no push notifications.
- Calendar events do not contain a link back into the app. iPhone keeps the Home Screen app's data separate from Safari, so a link would open an empty copy. The caption and carousel order are in the event notes instead.
- One phone, one person. There is no sync between devices; use **Back up now** to move or protect the plan.

## Cost

$0 to run. It is a static site with no backend.

## Local development

From this folder:

```sh
python3 -m http.server 4173 --bind 127.0.0.1
```

Then open <http://127.0.0.1:4173>.

## Files

- `index.html` — the app shell and screens
- `styles.css` — all styling, light and dark
- `app.js` — screens, feed arrangement, editor, calendar and backup
- `db.js` — IndexedDB storage
- `media.js` — photo/video import, thumbnails and Reel frames
- `sw.js` — offline cache
- `manifest.webmanifest` + `icons/` — Home Screen installation
- `vendor/jszip.min.js` — local zip support for backups (MIT/GPLv3, notice in `vendor/NOTICE.txt`)
