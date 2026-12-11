# Getting started: play Highrise Holdout tonight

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

Right now the game only runs from your computer. Two pieces are needed to make it a "just open a link" game:

1. **The two web pages** (TV screen and phone controller): free static hosting.
2. **A tiny relay server** that passes button presses from phones to the TV: always-on hosting (Fly.io or Railway, a few dollars a month or free tier), *or* a real-time service such as Lovable Cloud (Supabase) in its place.

The README's **Deploy** section has the exact steps. Once it's done, the TV just opens the site and phones scan the QR code, with no terminal and no warnings.
