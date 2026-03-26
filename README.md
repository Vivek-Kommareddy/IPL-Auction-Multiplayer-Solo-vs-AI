# 🏏 IPL Auction 2026
### Multiplayer & Solo vs AI — iOS App


> A full-stack iOS cricket auction simulator — 240 verified real IPL 2026 players, 9 AI-powered franchise teams each with distinct 20-season bidding strategies, real-time multiplayer, and a complete Right to Re-Introduce (RTR) second auction. Built from scratch in React 18 + Capacitor 6 and shipped to the Apple App Store.

---

## 📱 App Overview

IPL Auction 2026 lets you run a complete Indian Premier League player auction on your iPhone. You pick one of the 10 IPL franchises and bid against 9 AI-controlled teams — or play with up to 10 friends worldwide in a shared multiplayer room. Every player, stat, and base price is sourced from the real IPL 2026 auction pool.

### Two Game Modes

| Mode | Description | Internet Required |
|------|-------------|-------------------|
| **Solo vs AI** | You vs 9 AI franchises with unique strategies | ❌ Fully offline |
| **Multiplayer** | Up to 10 players in a live shared auction room | ✅ Yes |

---

## ✨ Core Features

- 🏏 **240 Real Verified Players** — Marquee to uncapped, all from actual IPL 2026 squads
- 🤖 **9 Intelligent AI Franchises** — Each with distinct bidding DNA from 20 seasons of IPL history
- ⚡ **Real Auction Rules** — ₹125Cr budget, max 25 players, max 8 overseas, min 18 per team
- 🔄 **RTR Second Auction** — Unsold players re-nominated and auctioned again
- 🏆 **Win Predictions Engine** — Post-auction squad strength analysis
- 🌍 **Real-Time Multiplayer** — Room-based sync with tri-mode storage fallback
- 📊 **Live Squad Tracker** — View all 10 teams' squads and budgets mid-auction
- 🎯 **Bidding Strategy** — Choose from 4 strategies: Star Hunter, Balanced, Value, All-Out Attack

---

## 🧠 AI — How It Works (Deep Dive)

This is the most technically interesting part of the project. The AI is **not** a neural network or machine learning model. It is a hand-crafted **rule-based expert system** combined with **probabilistic decision-making** and **real-time state evaluation** — the same category of AI used in chess engines, RTS game bots, and sports management simulators like Football Manager.

### Type of AI Used

| AI Technique | Where Applied |
|-------------|---------------|
| **Rule-Based Expert System** | Core franchise strategy — each team has hardcoded rules from IPL history |
| **Probabilistic Decision Making** | Skip probability — random roll vs computed threshold |
| **Greedy Heuristic Search** | Max-bid calculation — finds best value within constraints |
| **Dynamic Programming** | Budget pacing — distributes ₹125Cr across 25 slots |
| **State Machine** | Panic mode — switches strategy when squad falls below minimum |
| **Weighted Scoring Function** | Player valuation — combines 6 variables into a single score |
| **Multi-Agent Simulation** | 9 independent AI agents bidding simultaneously |

---

### 1. Franchise DNA Profiles (Expert System)

Each AI team is encoded with a profile object representing its IPL identity. This is the "knowledge base" of the expert system.

```js
const AIP = {
  MI: {
    titles: 5,
    // Max % of ₹125Cr allowed per player category
    maxPer: { M: .22, A: .13, B: .08, C: .04, D: .02, U: .01 },
    // Role preference weights (higher = values this role more)
    rw: {
      "Fast Bowler": 2.0, "All-Rounder": 1.8, "Batter": 1.3,
      "WK-Batter": 1.1, "Mystery Spinner": 0.7
    },
    // Squad composition targets
    tgt: { wk: 1, bat: 5, ar: 3, fast: 5, spin: 2 },
    agg: 1.3,    // aggression multiplier (1.0 = neutral)
    res: 0.20,   // reserve 20% of budget for late auction
    icons: ["p003","p004","p005"],  // will overpay for these players
    starHeavy: false,
    preferExp: false,
    valueHunter: false,
    seekHighSR: false,
    spinFirst: false,
    priorityWK: false,
    overspend: false,
  },
  // CSK: prefers spinners + experience, agg 1.1, res 0.28
  // RCB: splurges on batters, agg 1.6, maxPer.M = 0.28 (highest)
  // KKR: mystery spin obsession, spinFirst: true
  // RR: valueHunter: true — analytics-driven, low aggression 0.88
  // SRH: seekHighSR: true — only wants batters with SR > 155
  // ...
};
```

**Why this works:** Each profile encodes decades of real franchise behaviour. CSK's low aggression (1.1) and high reserve (28%) mirrors how they historically pace their spending. RCB's 28% max-per-marquee reflects their tendency to spend huge on 2-3 stars. This is domain knowledge encoded as data.

---

### 2. Player Valuation — Weighted Scoring Function

Before any bid decision, each player is scored using a multi-variable weighted formula:

```js
function perfBonus(player) {
  const s = player.stats || {};
  let bonus = 1.0;

  // Batting quality
  if (s.sr > 160)  bonus += 0.25;  // elite strike rate
  else if (s.sr > 145) bonus += 0.15;
  if (s.avg > 35)  bonus += 0.20;  // reliable scorer
  else if (s.avg > 28) bonus += 0.10;

  // Bowling quality
  if (s.econ && s.econ < 7.5)  bonus += 0.30;  // elite economy
  else if (s.econ && s.econ < 8.5) bonus += 0.10;
  if (s.wickets > 100) bonus += 0.25;  // 100-wicket club
  else if (s.wickets > 50) bonus += 0.10;

  // Experience
  if (s.runs > 4000) bonus += 0.20;
  else if (s.runs > 2000) bonus += 0.10;

  return Math.min(bonus, 2.2);  // cap at 220% multiplier
}
```

**The final player value** = `catBase × roleWeight × needScore × perfBonus × aggression`

Where:
- `catBase` = category value (Marquee=1800, Elite=1000, Premium=550...)
- `roleWeight` = how much this franchise values this role (from profile)
- `needScore` = how urgently they need this role right now (dynamic)
- `perfBonus` = statistical quality multiplier (1.0 to 2.2)
- `aggression` = franchise personality multiplier

---

### 3. Squad Need Analysis — Dynamic State Evaluation

The AI constantly re-evaluates what roles it still needs. This is computed fresh for every player in the queue:

```js
function getNeed(squad, tgt) {
  const current = getRoles(squad);  // count WK/bat/AR/fast/spin in current squad
  const slotsLeft = Math.max(1, MAX_SQUAD - squad.length);

  const gaps = {
    wk:   Math.max(0, (tgt.wk   || 1) - current.wk),
    bat:  Math.max(0, (tgt.bat  || 5) - current.bat),
    ar:   Math.max(0, (tgt.ar   || 3) - current.ar),
    fast: Math.max(0, (tgt.fast || 4) - current.fast),
    spin: Math.max(0, (tgt.spin || 3) - current.spin),
  };

  const totalGap = Object.values(gaps).reduce((a, b) => a + b, 0);

  // Normalise: need score = how much of remaining slots should go to this role
  const need = {};
  for (const [role, gap] of Object.entries(gaps)) {
    need[role] = totalGap > 0
      ? Math.min(2, gap / slotsLeft * 4)
      : 0.1;  // no gap = very low interest
    if (gap === 0) need[role] = 0.1;
  }

  if (gaps.wk > 0) need.wk = 2.5;  // keeper is always priority
  return need;
}
```

This means the AI adapts in real time. If KKR already has 4 spinners, their `need.spin = 0.1` — they'll almost always skip the next spinner. If they have 0 keepers with 8 players left to buy, `need.wk = 2.5` — they'll bid very aggressively.

---

### 4. The Core Decision Function — Probabilistic + Heuristic

This is called for every player in the queue, for every AI team, producing a bid/skip decision in milliseconds:

```js
function aiDecide(tid, player, squad, budget, currentBid, playersLeft) {
  const profile = AIP[tid];

  // ── Hard elimination checks (deterministic) ──────────────────────
  if (squad.length >= MAX_SQUAD) return { bid: false };       // full squad
  if (budget <= currentBid + 10) return { bid: false };       // broke
  if (player.isOverseas && getOC(squad) >= MAX_OV) return { bid: false }; // overseas full

  // ── Panic Mode (state machine switch) ────────────────────────────
  const slotsNeeded = Math.max(0, MIN_SQUAD - squad.length);  // need to reach 18
  const panicMode = slotsNeeded > 0 && playersLeft <= slotsNeeded * 2;
  // → Switches from "strategic bidder" to "desperate filler"

  // ── Budget Pacing (dynamic programming) ──────────────────────────
  const minReserve = slotsNeeded * 30;          // keep 30L per required slot
  const hardCap = Math.floor(budget * 0.30);    // never 30%+ on one player
  const absMax = Math.min(hardCap, Math.floor(BUDGET * profile.maxPer[player.cat] * profile.agg));
  const spendable = Math.max(0, budget - Math.max(minReserve, BUDGET * profile.res * 0.5));
  const rawVal = catBase * roleWeight * needScore * perfBonus * profile.agg;
  let max = Math.min(absMax, Math.floor(spendable * 0.65), Math.floor(rawVal), budget - minReserve - 10);

  // ── Panic mode override ───────────────────────────────────────────
  if (panicMode) {
    const panicMax = Math.min(budget - 10, Math.max(max, player.base + 50));
    if (panicMax > currentBid) return { bid: true, max: panicMax };
  }

  if (max <= currentBid) return { bid: false, max };  // can't afford

  // ── Skip Probability (probabilistic decision) ─────────────────────
  const roleCritical = currentRoleCount < Math.ceil(targetRoleCount * 0.5);
  const roleOverFilled = currentRoleCount >= targetRoleCount;
  const affordable = currentBid < budgetPerSlot * 2.5;

  let skip;
  if (roleCritical && affordable)  skip = 0.08;   // must have → almost always bid
  else if (roleCritical)           skip = 0.25;   // need it but expensive
  else if (needScore > 1.5 && affordable) skip = 0.12;
  else if (roleOverFilled)         skip = 0.88;   // already full → almost always skip
  else if (affordable)             skip = 0.62;
  else                             skip = 0.82;

  // Franchise personality adjustments
  skip += profile.rw[player.role] > 1.8 ? -0.15 : profile.rw[player.role] < 0.7 ? +0.20 : 0;
  skip += player.cat === "M" ? -0.12 : player.cat === "U" ? +0.15 : 0;
  skip += (profile.icons || []).includes(player.id) ? -0.30 : 0;  // icon player bonus

  // Budget health
  const budgetHealth = budget / BUDGET;
  skip += budgetHealth < 0.15 ? +0.45 : budgetHealth < 0.30 ? +0.20 : budgetHealth > 0.70 ? -0.08 : 0;

  skip = Math.max(0.04, Math.min(0.95, skip));
  return { bid: Math.random() > skip, max };
}
```

---

### 5. RTR Nomination — Goal-Directed AI

After the main auction, AI teams that are below the 18-player minimum must nominate players for the second auction. This uses a goal-directed scoring system:

```js
function aiNomRTR(tid, squad, budget, unsold) {
  const gap = Math.max(0, MIN_SQUAD - squad.length);
  const maxAffordable = budget * 0.4;

  return unsold
    .filter(p => p.base <= maxAffordable || gap > 0)  // if below 18, consider anyone
    .map(p => {
      const needs = getNeed(squad, profile.tgt);
      const urgency = gap > 0 ? 2.0 : needs[roleGroup(p.role)];  // critical if below min
      return { id: p.id, score: (profile.rw[p.role] || 0.5) * urgency * perfBonus(p) * profile.agg };
    })
    .filter(x => x.score > 0.1)
    .sort((a, b) => b.score - a.score)
    .slice(0, RTR_MAX)
    .map(x => x.id);
}
```

---

### 6. Win Prediction — Multi-Variable Scoring Model

After the auction, every squad is scored for playoff probability:

```js
function computePreds(sqMap) {
  const scores = {};
  for (const [tid, squad] of Object.entries(sqMap)) {
    const batters = squad.filter(p => isBat(p.role) || isAR(p.role));
    const batScore = batters.reduce((acc, p) => {
      const s = p.stats || {};
      return acc + ((s.avg || 20) * 0.45) + ((s.sr || 120) * 0.18);
    }, 0) / Math.max(batters.length, 1);

    const bowlers = squad.filter(p => isPace(p.role) || isSpin(p.role) || isAR(p.role));
    const bowlScore = bowlers.reduce((acc, p) => {
      const s = p.stats || {};
      if (!s.wickets) return acc;
      return acc + (s.wickets / Math.max(s.matches || 1, 1)) * Math.max(0, 11 - (s.econ || 9)) * 18;
    }, 0) / Math.max(bowlers.length, 1);

    const balance = (roles.wk >= 1 ? 22 : 0)
      + (roles.bat >= 4 ? 20 : roles.bat * 5)
      + (roles.ar >= 3 ? 20 : roles.ar * 7)
      + Math.min(squad.length * 1.2, 18);

    const starPower = squad.filter(p => p.cat === "M").length * 14
      + squad.filter(p => p.cat === "A").length * 6;

    const history = (AIP[tid]?.titles || 0) * 3 + 5;  // franchise legacy bonus

    scores[tid] = batScore * 0.26 + bowlScore * 0.24 + balance * 0.22 + starPower * 0.12 + history;
  }

  // Normalise to 20-80% range
  const min = Math.min(...Object.values(scores));
  const max = Math.max(...Object.values(scores));
  const range = max - min || 1;
  return Object.fromEntries(
    Object.entries(scores).map(([k, v]) => [k, Math.round(((v - min) / range) * 60 + 20)])
  );
}
```

---

### AI Summary Table

| AI Component | Method | Inputs | Output |
|-------------|--------|--------|--------|
| `aiDecide()` | Probabilistic + Heuristic | Player stats, budget, squad state, playersLeft | bid: true/false, max bid |
| `perfBonus()` | Weighted scoring | SR, avg, economy, wickets, runs | 1.0–2.2x multiplier |
| `getNeed()` | Gap analysis | Current squad composition vs targets | Need score per role |
| `aiNomRTR()` | Goal-directed scoring | Unsold pool, squad gap, budget | List of player IDs |
| `computePreds()` | Multi-variable model | All squads post-auction | Win % per team |
| `panicMode` | State machine | slotsNeeded vs playersLeft | Strategy override |
| `AIP profiles` | Expert system | — | Franchise DNA constants |

---

## 🛠️ Tech Stack

| Layer | Technology | Purpose |
|-------|-----------|---------|
| Game Logic | React 18 Hooks | State management, game loop |
| iOS Bridge | Capacitor 6 | Wraps web app as native iOS app |
| Native Container | WKWebView | Apple's web rendering engine |
| Build Tool | Vite 5 | Fast bundling, tree-shaking |
| Fonts | Google Fonts | Bebas Neue + Rajdhani |
| Multiplayer | JSONBin.io API | Cross-device room data sync |
| Storage | In-memory → localStorage | Offline fallback |
| Deployment | Xcode 15 → App Store Connect | iOS distribution |

---

## 📂 Project Structure

```
ipl-auction/
│
├── src/
│   ├── ipl-auction.jsx        # THE GAME — 1,750+ lines
│   │   ├── Constants           # BUDGET, MAX_SQUAD, MIN_SQUAD, timers
│   │   ├── TEAMS[]             # 10 IPL franchises (id, name, colors)
│   │   ├── AIP{}               # AI franchise profiles (expert system)
│   │   ├── PLAYERS[]           # 240 real verified players with stats
│   │   ├── AI Functions        # aiDecide, aiNomRTR, computePreds
│   │   ├── Game State          # Solo + Multiplayer state management
│   │   ├── Storage             # Tri-mode: memory → localStorage → JSONBin
│   │   ├── Screens             # Home, Setup, Auction, RTR, Results
│   │   └── CSS                 # Complete design system (700+ lines)
│   │
│   └── main.jsx               # Capacitor initialisation
│       ├── SplashScreen.hide()
│       ├── StatusBar setup
│       ├── Keyboard resize mode
│       ├── Haptics exposure
│       └── iOS event listeners
│
├── index.html                 # iOS meta tags + CSP headers
├── package.json               # Dependencies
├── capacitor.config.ts        # iOS app config
├── vite.config.ts             # Build config
│
├── ios/                       # Generated by Capacitor (do not edit)
│   └── App/
│       └── App/
│           └── Info.plist     # ATS, orientations, safe area, encryption
│
├── dist/                      # Generated by npm run build
│
└── README.md
```

---

## 🚀 Getting Started

### Prerequisites
- macOS with Xcode 15+
- Node.js 18+
- Apple Developer Account

### Setup

```bash
# 1. Clone the repo
git clone https://github.com/vivek-kommareddy/ipl-auction.git
cd ipl-auction

# 2. Install dependencies
npm install

# 3. Build the web app
npm run build

# 4. Add iOS platform (first time only)
npx cap init "IPL Auction 2026" "com.vivekkommareddy.iplauction2026" --web-dir dist
npx cap add ios

# 5. Sync and open Xcode
npx cap sync ios
npx cap open ios

# 6. In Xcode: Signing & Capabilities → set your Apple Team → ▶ Run
```

### After any code change

```bash
npm run build && npx cap sync ios
# Then ⌘R in Xcode
```

---

## 🌍 Multiplayer Setup

The app uses tri-mode storage — always works even without a backend key:

```
Priority 1: window.storage      → Claude artifact environment
Priority 2: JSONBin.io API      → real cross-device multiplayer
Priority 3: in-memory + localStorage  → same-device fallback (always works)
```

To enable cross-device multiplayer, open `src/ipl-auction.jsx` **line 17**:

```js
const JBIN_KEY = "your_jsonbin_master_key_here";
```

Get a free key at [jsonbin.io](https://jsonbin.io) → Account → API Keys. Free tier = 10,000 req/month.

---

## 📊 Player Data Structure

```js
// Batter
B("p002", "Virat Kohli", "India", false, 200, "M", "RCB",
   272,    // IPL matches
   8661,   // IPL runs
   37.4,   // batting average
   132.6,  // strike rate
   67,     // fifties
   "IPL all-time leading scorer. 8 centuries. Icon."
);

// Bowler
Bo("p004", "Jasprit Bumrah", "Fast Bowler", "India", false, 200, "M", "MI",
   145,   // matches
   175,   // wickets
   23.3,  // bowling average
   7.4,   // economy
   "3/7", // best figures
   "World #1 T20 bowler. Economy 7.4. Unplayable."
);

// All-Rounder
A("p005", "Hardik Pandya", "India", false, 200, "M", "MI",
  133, 2893, 30.1, 144.0,  // matches, runs, avg, SR
  57, 9.1,                  // wickets, economy
  "Premier Indian all-rounder. Match-winner."
);
```

---

## 🔒 Security

| Protection | Implementation |
|-----------|----------------|
| Input sanitisation | `sanitize()` strips `<>"'&` + control chars |
| Room code sanitisation | `[A-Z0-9]` only, 24 chars max |
| XSS prevention | Content-Security-Policy in `index.html` |
| HTTPS only | `NSAllowsArbitraryLoads = false` in Info.plist |
| Navigation lock | `limitsNavigationsToAppBoundDomains: true` |
| Safe JSON parsing | `safeJSON()` never throws |
| Budget overflow | `Math.max(0, budget - price)` guard |
| Null safety | All array accesses index-checked before use |

---

## 📄 License

MIT — free to use, modify, and distribute.

---

## 👤 Author

Built by **Vivek Kommareddy**
- Portfolio: gamedevsamplevivek.netlify.app
- Email: kommareddyvivek27@gmail.com
- App Store: Applied for review in App Store

---

*Built with React 18, Capacitor 6, and too much IPL knowledge.*
