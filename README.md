# Numra نمرة

A shop portal for special number plates. Buyers browse and chat; the admin lists plates, sets prices and pictures, and marks plates as sold.

## Run it

You need [Node.js](https://nodejs.org) 22.13 or newer. There is nothing else to install.

    npm start

The first sign-in is username `admin`, password `admin`. **Change both in Admin > Settings before the portal goes online**, because these are the first ones anyone would guess. Open http://localhost:5000 for the shop and http://localhost:5000/admin to sign in.

If port 5000 is busy, start on another one with `PORT=5050 npm start`. On a Mac, AirPlay Receiver often uses 5000.

Locked out? Stop the portal and run `npm run reset-password` to go back to `admin` / `admin`, or to `ADMIN_USERNAME` and `ADMIN_PASSWORD` if you set them.

## Settings

In **Admin > Settings** you can change the shop name, the currency and the OpenAI key for AI pictures. Server options are listed in `.env.example`.

- **Pictures**: *Car scene* puts the plate on one of six built-in car pictures. *AI* makes a new car photo and the portal draws your exact plate on top, because image models often get digits wrong. *My photo* uses your upload.
- **Prices**: whole numbers. A hidden price shows as "Ask for price" and is never sent to buyers.
- **Languages**: Arabic and English. Visitors start in their browser's language and can switch at the top. Arabic text lives in `public/lang.js`.
- **Chat**: buyers give their name, phone number and city before the first message, and only the admin can see them. A buyer's chat stays with the browser they started it in.
- **Share**: every plate has a button that makes a tall picture for TikTok and stories or a square one for WhatsApp. The shop's address and link are added only on the live HTTPS site.
- **Requests**: buyers ask for digits you don't have. *Admin > Requests* shows which of your plates fit.
- **Offers**: accept, refuse or suggest a price in the chat. An accepted offer reserves the plate until you mark it as sold or cancel the deal.
- **Auction**: create one from the Auction page, or with Put on auction next to a plate. Set the start and end dates; several can run or be planned at once. The plate shows as on auction and leaves direct sale. Only approved members with a security deposit can bid. The highest bid wins when the time is up, and the plate is on hold for 14 days. If it isn't paid by then, the deposit is marked as lost and you send the plate back to auction, back to sale, or mark it as sold.
- **Members**: people register with their details, an ID copy and a deposit proof, and you approve or refuse them. Files are kept in `data/private` and open only for a signed-in admin. ID copies are refused while the admin password is still `admin`. The portal takes no payments; it only records deposits.
- **Auction rules** and **Email** are in Settings: deposit amount (1,000 at first), bank and e-wallet details that members can print, days to pay, late-bid minutes, terms in both languages, and the SMTP account for sending email (Gmail works with an app password). Password reset links last 30 minutes. Without email, members see news in their account and you pass on password links yourself.

## Put it online

Use any host that runs a Node.js app or a Docker container and gives it a **permanent disk**.

    docker build -t numra .
    docker run -p 5000:5000 -v numra-data:/data -e ADMIN_PASSWORD=choose-a-long-one numra

- Serve it over HTTPS.
- Everything lives in the data folder (`/data` in Docker): listings, chats with buyers' phone numbers, pictures and the OpenAI key. Back it up and keep it private.
- Set `TRUST_PROXY=1` only behind a proxy (the Docker image does this). Run one copy at a time.

### Fly.io

`fly.toml` sets up port 5000, HTTPS and a 1 GB disk at `/data`. Before the first deploy, add a secret named `ADMIN_PASSWORD` so the portal never goes online with the starter password. Keep it at one machine (`fly deploy --ha=false`), because each machine would have its own separate data.

## Work on it

`npm test` checks the server. `server.js` and `lib/` are the server, `public/` is the site, and `demo/build.sh <folder>` builds the browser-only preview.

## Credits

The car pictures were rendered from [Car Concept](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept) by Darmstadt Graphics Group, CC BY 4.0, modified. Keep the credit in the page footer while you use them. Skies and streets come from Poly Haven (CC0). Fonts: Alexandria and Overpass (SIL Open Font License).

## Backups

Everything lives in the `data` folder (`/data` on Fly.io), never in the code. Before a new version opens the database, and once a day, Numra saves a checked copy in `data/backups` and keeps the last 14. In **Settings > Your data** you can download everything as one zip.

To restore: stop Numra, keep the current `data` folder aside, unzip the download into a new, empty `data` folder, and start Numra. To go back to an automatic copy instead, delete `noor.db`, `noor.db-wal` and `noor.db-shm` from `data`, then copy the chosen file from `data/backups` there as `noor.db`.

## Alerts, favorites and shared links

- **Alerts** use Web Push. They need the site to run on HTTPS (or localhost). On iPhone, people first add Numra to the Home Screen. The keys are made on first use and kept in the database.
- **Shared links** look like `/?plate=12`. The admin's browser draws the picture WhatsApp shows, the first time the admin opens the dashboard or Plates after a plate is added.
- **What people want** keeps only totals per day for 180 days, nothing about the visitor.
- An auction that starts later is announced to people who saved the plate when it is planned, and again when it opens. If the server sleeps while nobody visits, the second message waits until it wakes.
