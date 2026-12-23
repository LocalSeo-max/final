## Instagram downloader not working: the fixes

![steps](steps-diagram)

When a fetch fails here, the result area says why in plain words and names the next step. That message is the diagnosis — each cause has a different fix, and guessing wastes more time than reading it. The causes below are ordered from most to least common.

## Fix 1: The link is wrong, incomplete, or points elsewhere

**Symptoms:** "not a supported link" errors, a fetch that finds nothing, or a preview showing different media than expected.

- Copy the link again from Instagram's share menu instead of typing it. Hand-typed links drop characters, and one missing letter names nothing.
- Make sure the link points to a post, Reel, Story, or profile — not to a search result, a direct-message thread, or an explore page. Links copied from chat threads sometimes name the thread instead of the post.
- Check the detect chip under the box: it names the format it read (Reel, Post, Story). If the chip disagrees with what you copied, the clipboard still holds an older link — copy again from the exact post.
- Extra tracking text after the link is fine and ignored. A link cut short mid-code is not.
- Short links (instagr.am, ig.me) work. Screenshots of links do not — paste the text.

A link that fails the same way every time, while other links succeed, is almost always one of these link problems. A fresh copy from the post itself settles it in seconds.

## Fix 2: The Story expired or the post was deleted

**Symptoms:** a link that worked yesterday fails today.

Expired Stories are the most common dead end, and [viewing Instagram Stories without an account](/guides/how-to-view-instagram-stories-without-account/) explains what can still be reached while a Story is live.

Stories live for 24 hours. After that, Instagram deletes the file and every tool fails on it, permanently. Deleted posts behave the same way. Highlights are the exception — they last until the account removes them, so a Highlight link failing usually means the item was removed or the set was rebuilt. Nothing recovers an expired Story; the fix is speed next time, or asking the creator to pin it as a Highlight.

## Fix 3: Instagram is limiting requests

**Symptoms:** failures across many different links, often after several successful downloads in a row, or at busy hours.

Instagram caps how many anonymous requests it answers in a window. When the cap trips, fetches get refused temporarily. The fix is patience: wait a few minutes and retry. Batch runs fetch links one after another rather than all at once, which keeps them gentler — but a heavy session can still trip the limit. Retrying instantly and repeatedly makes it worse, not better.

## Fix 4: The download saved, but you cannot find it

**Symptoms:** the download completed, yet Photos or Gallery shows nothing.

- **iPhone:** Safari saves to Files → Downloads, not Photos. Open the file there, tap Share, then Save Video or Save Image. This single step resolves most iPhone confusion.
- **Android:** check the Downloads folder in your file manager. Some gallery apps need a moment to index new files; the file is still in Downloads meanwhile.
- **Computer:** check the browser's download list (Ctrl+J on Windows, Cmd+J on Mac) for the exact save location.

## Fix 5: The preview loads but the download stalls

A preview with a stalled download usually means the media link expired between fetch and save — Instagram's file addresses are time-limited. Fetch the post link again to get a fresh address, then download promptly. On slow connections, large videos also need time; the browser's download indicator shows real progress.

## Fix 6: Audio extraction or ZIP building failed

Audio extraction runs in your browser and needs an audio track to exist. Silent clips have no audio track to extract, and rare encodings can defeat a browser decoder — the MP4 download still works, and any editor can separate the sound. ZIP building also runs locally; if it fails on a weak device, download slides individually instead. Both fallbacks keep you moving.

When a ZIP or audio job fails twice in a row, shrink the job before retrying: [saving one Reel as MP3](/guides/how-to-save-instagram-reels-as-mp3/) isolates whether the audio step or the fetch step is the problem.

## Fix 7: The wrong post loaded

**Symptoms:** the preview shows a different video than the one you copied.

A carousel that loads only its cover usually needs the full slide set instead: [downloading Instagram carousel posts completely](/guides/how-to-download-instagram-carousel-posts/) walks through fetching every frame in order.

This happens when the clipboard still holds an older link — easy to do after copying several in a row. Copy the link again from the exact post, check the detect chip matches the format you expect (Reel, Post, Story), and fetch again. The preview exists precisely for this check: confirm the clip before downloading, every time.

## Fix 8: The browser blocked the save

**Symptoms:** the preview and buttons work, but tapping Download does nothing, or the file never arrives.

Browser download blockers and in-app browsers are the usual suspects. Instagram's built-in browser and some chat-app browsers cannot save files reliably — open the same page in Safari or Chrome instead. On desktop, check the browser's download list for a blocked or paused entry, and confirm the device has free storage: long videos and ZIPs need room to land. A fresh fetch followed by an immediate save also rules out an expired media address.

## When to stop retrying

Retries help exactly one cause: temporary rate limits. Everything else — a deleted post, an expired Story, a mistyped link — fails identically forever, and repeated attempts only deepen rate limits. A practical rule: try twice, a few minutes apart. If the message stays the same, believe it, and use the matching fix above instead of a third attempt.

## A two-minute self-check

Before writing to support, run this sequence — it resolves most reports on the spot:

1. Fetch a different link you know works. Success there means the tools are healthy and the problem sits with the first link.
2. Re-copy the failing link from Instagram and confirm the detect chip names the format you expect.
3. Wait five minutes and retry once. Rate limits fade; deleted and expired content does not change.
4. Check the save location for your device (Files on iPhone, Downloads elsewhere) before assuming a download vanished.

## Still stuck?

Try the link in an incognito window to rule out a stuck cache, and try a second link you know works to confirm the tools are healthy. If one specific link keeps failing while others succeed, the cause sits with that post — deleted, expired, or mistyped — and the message in the result area will say which. For everything else, the [how-it-works explanation](/how-it-works/) describes the fetching process in full.

## Questions

## Where to go next

If the link itself is fine but the result looks wrong, the [video quality guide](/guides/instagram-video-quality-explained/) explains what resolution Instagram actually stored. On iPhone, the [Reels on iPhone guide](/guides/how-to-download-instagram-reels-on-iphone/) shows the Files-app step that hides most finished downloads. For photos that saved smaller than expected, the [full-size photo guide](/guides/how-to-save-instagram-photos-full-size/) shows how to check the real dimensions before saving. And when several links need saving at once, the [batch downloader](/instagram-batch-downloader/) fetches up to ten together.
