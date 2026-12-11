# Getting started: play Highrise Holdout tonight

## The easy way: just open the website

Once the Lovable site is published:

1. On the TV or laptop, open **https://shooterr.lovable.app/tv/** (full screen with F11).
2. Each player scans the QR code with their phone camera (or opens **shooterr.lovable.app/play** and types the 4-letter code).
3. P1 picks **1v1** or **Bot** on their phone. That's it: nothing to install, no computer to leave running.

**iPhone players** can use the native app instead of the web page: better gyro aim, real vibration, and a built-in QR scanner. Install it with Sideloadly (see "iPhone app" at the end).

The rest of this guide is for running the game from your own computer on home Wi-Fi (works without internet, and is how you test changes).

## What you need

- **A screen for the game:** a smart TV with a web browser, or a laptop plugged into the TV (HDMI, AirPlay or a Chrome tab cast). A laptop on its own works too.
- **One phone per player** (two for 1v1, one for vs bot). Any modern iPhone or Android browser. **No app to install.**
- **A computer to run the game from** (Mac, Windows or Linux) on the **same Wi-Fi** as the phones and the TV. The game isn't on a public website yet (see "Putting it online" below), so for now this computer is the server.

## One-time setup (about 5 minutes)

1. Install **Node.js 22 LTS** from <https://nodejs.org> (the big green button) and **Git** from <https://git-scm.com>.
2. Open a terminal (Mac: *Terminal*; Windows: *PowerShell*) and run:

   ```sh
   git clone https://github.com/capemountco-cell/shooterr.git
   cd shooterr
   npm run game:install
   ```

   Until the game's pull request is merged, also run `git checkout claude/charming-mendel-lr9s5f` after `cd shooterr`.

## Every time you play

1. In the `shooterr` folder, run:

   ```sh
   npm run game:https
   ```

   This serves the game over HTTPS, which iPhones need before they'll let the game use the motion sensor. If nobody uses an iPhone, `npm run game` (plain HTTP) is enough.

2. The terminal prints a box like this:

   ```
   TV (open on the big screen):  https://192.168.1.23:5173
   Controller (phones scan QR):  https://192.168.1.23:5174
   ```

3. **On the TV / laptop:** open the **TV** address in the browser. With `game:https` you'll see a "not private" warning once: choose *Advanced → Proceed*. That's expected, because the certificate is self-made for your home network. Press **F11** (or the TV browser's full-screen option) to go full screen.
4. **On each phone:** scan the **QR code** on the TV with the camera app. You'll get the same one-time warning, so tap *Show details → visit this website* (iPhone) or *Advanced → Proceed* (Android). You can also open the **Controller** address and type the 4-letter room code shown on the TV.
5. On the phone, tap **Enable motion aim** and allow it. Optional: you can always aim by dragging your thumb instead.
6. **Player 1's phone picks the mode:** *1 v 1* (needs the second phone joined) or *Bot · Easy / Normal / Hard*.

## How to play

- **Your turn to shoot** (phone button is red): **hold** the button to pop up and look through the scope. **Aim** by turning the phone or dragging your thumb. **Let go to fire.** You get 3 shots in 5 seconds.
- **Enemy's turn** (button is blue): you're safe behind cover. **Hold** to peek up, which baits them into shooting. If they **miss while you're peeking, you earn a bonus bullet** for your next turn.
- Body hit −20, **headshot −50**. Each concrete block takes 2 hits, and a broken one leaves a hole that shots go through.
- First to 0 HP loses the round. **First to 3 rounds wins.** P1's phone gets *Rematch* at the end.

No phones handy? On the TV computer: **Space** (hold) + mouse plays P1, **K** peeks as P2, **B** starts a bot match.

## If something goes wrong

| Problem | Fix |
| --- | --- |
| Phone can't open the page or join | Make sure the phone is on the **same Wi-Fi** (not mobile data or a "guest" network, which blocks devices from seeing each other). When your computer asks whether Node.js may accept network connections, choose **Allow**. |
| QR code shows a strange address | VPNs and Docker add extra network adapters. Find your Wi-Fi IP (Mac: *System Settings → Wi-Fi → Details*; Windows: `ipconfig`) and run `LAN_IP=192.168.x.x npm run game:https` (Windows PowerShell: `$env:LAN_IP="192.168.x.x"; npm run game:https`). |
| Motion aim does nothing on iPhone | Use `npm run game:https`, not `npm run game`, and tap *Enable motion aim*. Thumb-drag always works. |
| Game stutters on the TV | Add `?q=low` to the end of the TV address. |
| A phone dropped out mid-game | The game pauses. Reopen the controller page on that phone and it rejoins its own seat. |
| Want to see lag numbers | Press **`** (backquote) on the TV for the latency overlay. |

## Putting it online (so you just visit a website)

The online version needs no server: phones and TV talk through Supabase Realtime (your *fillsign* project). To update the website after changing the game:

```sh
npm run game:publish
```

then commit and publish the Lovable project. The README's **Deploy** section has details and a self-hosted alternative.

## iPhone app (Sideloadly)

1. Download `HighriseRemote.ipa` (from the GitHub Actions run of the **iOS controller** workflow, artifact *HighriseRemote-ipa*; unzip the download to get the `.ipa`).
2. Install **Sideloadly** on a Mac or Windows PC (<https://sideloadly.io>). On Windows also install iTunes and iCloud from Apple's website (not the Microsoft Store).
3. Plug the iPhone in with a cable, unlock it and tap **Trust**.
4. Drag the `.ipa` into Sideloadly, enter your Apple ID, press **Start**. Enter the 2-factor code if asked.
5. On the iPhone: **Settings → General → VPN & Device Management →** your Apple ID → **Trust**. On iOS 16+ also turn on **Settings → Privacy & Security → Developer Mode** and restart.
6. Open **Highrise**, tap **Scan TV code**, point at the TV.

With a free Apple ID the app stops opening after 7 days; reinstall it with Sideloadly (your settings are kept).
