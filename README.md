# Rohan's Valorant Aim Challenge

A responsive, single-page Valorant-themed 30-second aim challenge web app built for **Rohan** (Mobile & PC).

## Features
- **12:00 AM Midnight Unlock Gate**: Displays a live `HH:MM:SS` countdown until `2026-12-03 00:00:00 IST` and unlocks automatically at midnight (`?preview=true` bypasses the lock for testing).
- **Email-Linked Local Accounts & Leaderboard**: Players sign in with their email and Riot/In-Game Name; personal bests, accuracy, and ranks are persisted in `localStorage` and displayed on a sorted leaderboard.
- **Mobile & PC Aim Arena**: Zero-delay `pointerdown` hit detection, custom enemy agent head SVG target, synthesized Web Audio API kill/miss sound effects, and live 30.0s HUD.
- **Valorant Rank Tiers**:
  - **Iron**: 0 – 14 kills
  - **Bronze**: 15 – 24 kills
  - **Gold**: 25 – 34 kills
  - **Diamond**: 35 – 44 kills
  - **Ascendant**: 45 – 54 kills
  - **Immortal**: 55 – 64 kills
  - **Radiant**: 65+ kills

## Run Locally
Open `index.html` in any modern browser, or serve with:
```bash
npx serve .
```
Append `?preview=true` to test before 12:00 AM.
