# Inbox Swipe

![Inbox Swipe on laptop and phone](mock.png)

**Try the demo (sample emails, nothing real):** https://heenaahmed5243014-collab.github.io/inbox-swipe/app.html?demo&provider=outlook

A Chrome / Edge extension that tidies a huge **Gmail or Outlook** inbox (Outlook.com, Hotmail, Live and Microsoft 365).

**Just want to use it?** Open https://heenaahmed5243014-collab.github.io/inbox-swipe/ and sign in with Outlook. [SHARE.md](SHARE.md) has the 1-minute steps for friends.

**Setting it up yourself? Read [GUIDE.md](GUIDE.md):** step-by-step setup for your computer and the iPhone version.

The same folder is both the browser extension and the phone version: hosted as a website (e.g. GitHub Pages), `app.html` runs as a web app you add to your Home Screen.

Seven tabs:

| Tab | What it does |
|---|---|
| ⭐ **Today** | The few emails that need you: real people, bills, appointments and parcels from the last 4 days. Tick one off to mark it read and archive it. |
| 📬 **Unread** | Unread mail split by type (Promos, Updates, Social, Everything else) and age (this week, this month, older). Tap a box to mark that pile read. Nothing is deleted. |
| 💘 **Swipe** | One card per brand. ← unsubscribe and clear, ↑ clear only, → keep, Z undo (4-second grace period). |
| 👋 **Brands** | Every brand emailing you, with "emails in the last 30 days" and "% never opened". Choose Keep, Auto-read, Auto-bin or Unsubscribe per brand, or tick several and do them all at once. |
| 🗑️ **Clean up** | Bins old promos, old notifications, old social and never-opened mail in one click. Anything about orders, receipts, invoices, bookings, deliveries or payments is always skipped. Also has "remove everything from this sender". |
| 📂 **Folders** | Suggested folders (Receipts & orders, Travel, Appointments, Bills & payments, Jobs & career) or your own. Each one becomes a Gmail label with a filter, and past mail is sorted in too. |
| 💸 **Deals** | Promo emails from the last week that contain a real offer, with discount codes pulled out (tap to copy). Flags deals ending soon, and can bin deals that have already ended. |

**How unsubscribing works**, best method first:
1. **One-click** (RFC 8058): done silently, no page opens.
2. **By email**: sends the unsubscribe email from your Gmail.
3. **Web link only**: added to "Links to finish" for you to click; a filter already keeps them out of your inbox.
4. **No unsubscribe option**: a Gmail filter moves their future mail into an "Unsubscribed" label and out of your inbox.

Everything runs in your browser and talks only to Google. Binned email stays recoverable in Gmail's Bin for 30 days.

## Setup
See [GUIDE.md](GUIDE.md): install (Part 1), connect Outlook (Part 2A) or Gmail (Part 2B), then use it (Part 3).

**Outlook differences:** Unread is split into Focused / Other (Outlook has no Promos or Social tabs). Folders become coloured categories. Filters become inbox rules. Binned mail goes to Deleted Items.

## Notes
- Don't move the folder after loading it: the extension ID (and so the redirect URI) depends on its location.
- Gmail sign-in lasts an hour; it renews silently.
- Permissions requested: read and organise mail, send (unsubscribe emails), and filters/rules. Nothing is ever permanently deleted.
- Open `app.html` from any local web server outside the extension to try it with demo data (`?provider=outlook` for the Outlook layout).
