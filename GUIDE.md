# Inbox Swipe: step-by-step guide

This guide covers your **computer** (Windows or Mac) and your **iPhone**.

**Short version:** set it up once on a computer in Google Chrome or Microsoft Edge. Everything it does happens inside your mailbox: unsubscribes, binned emails, folders and rules. So your iPhone's Mail or Outlook app shows the cleaner inbox too. The extension itself can't run on an iPhone (see Part 4).

---

## Part 1: Install the extension on your computer (5 minutes)

You need **Google Chrome** or **Microsoft Edge**. Safari and Firefox won't work.

1. Download `inbox-swipe.zip` and **unzip it**:
   - **Mac:** double-click the zip. You get a folder called `inbox-swipe`.
   - **Windows:** right-click the zip → **Extract All…** → **Extract**.
2. Move the `inbox-swipe` folder somewhere it can stay, such as **Documents**. Don't move it again later.
3. Open the extensions page:
   - **Chrome:** type `chrome://extensions` in the address bar and press Enter.
   - **Edge:** type `edge://extensions` and press Enter.
4. Turn on **Developer mode**. In Chrome it's a switch at the top right; in Edge it's at the bottom left.
5. Click **Load unpacked** and choose the `inbox-swipe` folder (the one that contains `manifest.json`).
6. Click the puzzle-piece icon 🧩 in the toolbar, then the pin 📌 next to **Inbox Swipe** so its pink envelope icon stays visible.
7. Click the pink envelope. Inbox Swipe opens in a new tab.
8. Choose **Outlook** or **Gmail**. Leave this tab open: you'll copy the **redirect URI** it shows (`https://….chromiumapp.org/`) in the next part.

---

## Part 2A: Connect Outlook / Hotmail / Microsoft 365 (5–10 minutes)

Microsoft needs you to register a free "app" once, so it knows Inbox Swipe is allowed to ask for your permission. Only you will use it.

1. Go to **https://portal.azure.com** and sign in with the Microsoft account whose inbox you want to clean.
   - **Personal accounts (@outlook.com, @hotmail.com, @live.com):** if you see *"Selected user account does not exist in tenant 'Microsoft Services'"*, your account has no Azure directory yet. Go to **https://azure.microsoft.com/free**, click **Try Azure for free** / **Start free**, and sign up with the **same** Microsoft account (phone and card check; nothing is charged for registering an app). When it finishes, go back to **portal.azure.com**.
2. In the search bar at the top, type **App registrations** and open it.
3. Click **+ New registration**.
   - **Name:** anything, e.g. `Inbox Swipe`.
   - **Supported account types:** choose **Accounts in any organizational directory and personal Microsoft accounts**.
   - **Redirect URI:** in the dropdown choose **Single-page application (SPA)**. Paste the redirect URI from the Inbox Swipe tab (click **Copy** there).
4. Click **Register**.
5. On the next page, copy the **Application (client) ID**. It looks like `1a2b3c4d-1234-…`.
6. Back in the Inbox Swipe tab, paste it into the box and click **Sign in with Microsoft**.
7. Sign in and click **Accept** on the permissions screen (read and organise mail, send the unsubscribe emails, create inbox rules).

**Work or school account?** Your IT admin may need to approve the app. If you see "Need admin approval", ask them or use a personal account.

## Part 2B: Connect Gmail (5–10 minutes)

1. Go to **https://console.cloud.google.com** and sign in with your Gmail.
2. Top left, click the project picker → **New project** → name it `Inbox Swipe` → **Create**. Make sure it's selected.
3. Search **Gmail API** in the top bar → open it → **Enable**.
4. Search **OAuth consent screen** (also called **Google Auth Platform**) → **Get started**.
   - App name `Inbox Swipe`, your email as support email, audience **External**, your email as contact → **Create**.
   - Open **Audience** → under **Test users** click **+ Add users** → add your own Gmail address → **Save**.
5. Open **Clients** (or **Credentials** → **+ Create credentials** → **OAuth client ID**).
   - Application type **Web application**.
   - Under **Authorized redirect URIs** click **+ Add URI** and paste the redirect URI from the Inbox Swipe tab.
   - Click **Create** and copy the **Client ID** (ends in `.apps.googleusercontent.com`).
6. In the Inbox Swipe tab, paste it and click **Sign in with Google**.
7. Google will say **"Google hasn't verified this app"**. That's normal for your own private app: click **Continue**. Then **tick every box** on the permissions screen and click **Continue**.

---

## Part 3: Using it

Click the pink envelope whenever you want to open it. The tabs:

1. **Scan** (do this first): click **Start scan**. It reads only the sender, subject and unsubscribe details of each email and groups them by company.
   - **Outlook:** fast, a few minutes even for 60,000 emails.
   - **Gmail:** about 20–30 minutes for 60,000 emails, because Gmail limits how fast apps can read.
   - Keep the tab open. You can use the other tabs while it runs. If you close the tab, it picks up where it stopped next time.
2. **⭐ Today:** the emails that need you, such as people writing to you, bills, appointments and parcels. Tick one to mark it read and archive it.
3. **📬 Unread:** your unread emails in boxes by type and age. Click a box (or **Read all**) to mark that pile read. Nothing is deleted.
4. **💘 Swipe:** one card per company. Drag the card, or use the buttons or arrow keys:
   - **← left:** unsubscribe and bin all their emails.
   - **↑ up:** bin their emails but stay subscribed.
   - **→ right:** keep.
   - **Z or ↺:** undo. You have 4 seconds before a swipe actually runs.
5. **👋 Brands:** every company in a grid. Choose Keep, Auto-read, Auto-bin or Unsubscribe for each one, or tick several and do them all at once.
6. **🗑️ Clean up:** bin old promos and old notifications in one click. Emails about orders, receipts, bookings, deliveries and payments are always skipped. You can also type a sender to remove everything from them.
7. **📂 Folders:** click **+ Add** on Receipts, Travel, Appointments, Bills or Jobs (or make your own). Old and new matching emails get tagged automatically. In Gmail this is a label; in Outlook it's a coloured category.
8. **💸 Deals:** this week's real offers, with discount codes ready to copy.

**Links to finish** (top right): some companies only let you unsubscribe on their website. Click each link and confirm there. Meanwhile, a rule already keeps their emails out of your inbox.

**Getting things back:** binned emails go to **Bin** (Gmail, kept 30 days) or **Deleted Items** (Outlook). Emails from companies you unsubscribed from that arrive anyway go to an **Unsubscribed** folder or label instead of your inbox.

**To stop a rule later:** Gmail → Settings → **Filters and blocked addresses**. Outlook → Settings → Mail → **Rules** (they're named "Inbox Swipe: …").

**To switch mailbox:** Scan tab → **switch account** (next to the account name at the top).

---

## Part 4: iPhone (phone version)

The phone version is the same app, hosted as a web page you add to your Home Screen. It uses the same Azure app as your computer, plus one extra address.

**One-time setup:**
1. **Add the phone address in Azure** (on your computer is easiest):
   - portal.azure.com → **App registrations** → **All applications** → **Inbox Swipe** → **Authentication**.
   - Under **Single-page application**, click **Add URI** and paste your phone version's address followed by `app.html`. For example: `https://YOURNAME.github.io/inbox-swipe/app.html`. Claude gives you the exact address.
   - Click **Save**. The computer address stays as it is; both work.
2. **On your iPhone, open Safari** (it must be Safari for "Add to Home Screen") and go to the phone version's address.
3. You'll see **Connect your inbox**. Tap **Outlook**, paste the same **Application (client) ID** you used on your computer, and tap **Sign in with Microsoft**.
4. Sign in and tap **Accept**. You come back to Inbox Swipe, connected.
5. **Add it to your Home Screen:** tap the **Share** button (square with an arrow) → scroll down → **Add to Home Screen** → **Add**. A pink envelope icon appears on your Home Screen.

**Using it on your phone:**
- Open it from the Home Screen icon. It opens full screen, like an app.
- Swipe the cards with your finger: **left** to unsubscribe and clear, **up** to clear only, **right** to keep.
- Scroll the row of tabs at the top sideways to reach Brands, Clean up, Folders and Deals.
- Scan once on the phone too (Scan, top right). Your phone and computer keep separate scans, but your inbox is the same.
- Keep the app open while a big scan or a big brand is working. If you switch apps, iPhone may pause it. Reopen it and press **Resume scan**, or swipe that brand again.
- Microsoft keeps you signed in for about a day. After that it sends you to the sign-in page once, then straight back.

**Also handy on your phone:** in the Outlook app, tap **Unsubscribe** at the top of a marketing email when it's offered.
