# Koban Royale · 春の牌卓

A dependency-free Pai Gow Poker game with a velvet table, three original anime dealers, physical chip interactions, and three positions controlled by you.

```sh
python3 -m http.server 8771 --bind 127.0.0.1 --directory pai-gow
```

Play at <http://127.0.0.1:8771/>. No build, account, payment service, or API key is needed to play. The game uses virtual chips only.

## Live site and deployment

Play at **https://ashe-pai-gow.web.app/**. The personal-site project card links here.

Firebase project/site: `ashe-pai-gow`, standalone Spark with billing unlinked. Hosting serves a whitelist of 11 runtime files; tests, prompts, source renders, verification screenshots and local tooling stay out of the deployed bundle. Browser saves are local to the site origin; a localhost session does not transfer automatically to the public URL.

```sh
node --test pai-gow/*.test.mjs
FIREBASE_ACCOUNT="<your personal Google email>" node pai-gow/scripts/deploy.mjs
```

The deploy script uses the explicit personal CLI account, verifies the project and unlinked billing before and after a Hosting-only release, packages runtime files, and checks live SHA-256 hashes and module MIME types. It also confirms that non-runtime paths return 404. Build and live manifests stay in ignored `pai-gow/.firebase/`.

## At the table

- Choose a starting bankroll. Drag $1, $2, $5, $10, $25, or $100 chips directly onto a main, **BONUS**, or **保** circle with a mouse or touch screen. Each circle is independent; side bets can be placed first. Clicking a rack chip uses the currently selected circle.
- Click any main, **BONUS**, or **保** circle to enter that wager’s exact total in a small amount dialog. Other wagers remain untouched. The bottom amount field also follows the selected circle. Nonzero wagers start at $1 and support cents; zero takes back only that wager.
- **＋放上桌** makes rack chips add to a target; **−拿回来** makes them subtract their denomination (up to the target’s current total). You can also drag a funded table circle back onto the chip rack to take back its last placed chip, in either mode. Existing physical chip stacks remain in place when adding. Undo and clear act only on the selected wager, including side bets. Dropping elsewhere or canceling a gesture changes nothing.
- Play one, two, or all three positions. Positions with only side wagers are automatically set and do not require main-hand confirmation. Each funded position and the dealer receive seven cards from the same 53-card deck. Cards visibly fly from the shoe, then the dealer divides their hand.
- Set your actual cards directly on the felt. Click two to move them into the low hand, or drag them between low and high. Click a low card to return it. Cards stay within their own position. On a phone, tapping a position expands that hand in the center of the same table.
- There are no per-hand confirmation buttons. A single **开牌** button beside the dealer enables only when every funded position has a legal 2/5 split. The last selection never reveals automatically: you can still revise any hand, and an incomplete or fouled edit disables reveal immediately. Side-only hands are automatically set but also wait for your reveal click. Valid legacy saves do not depend on old confirmation flags.
- Choose **快／慢** beside the dealer. Reveal then settles positions in order, and within each position pays the main wager, Bonus, and insurance separately. Only one wager moves chips at a time. Its row, position total, and displayed bankroll advance together. Soft green means net gain, soft red means net loss, and neutral means a push. Amounts are profits/losses after main-game commission; returned stakes are not counted as profit.
- Finished position totals stay visible on the table. Click a seat name to review its persistent main/Bonus/insurance receipt, including the qualifying hand and payout ratio. On a phone, the currently settling position expands on the felt automatically. Speed is remembered and can change during settlement; reduced motion skips movement while retaining reading pauses.
- Click the dealer’s nameplate to switch between Haru (温柔腹黑), Reina (冷艳毒舌), and Momo (元气戏精). Each has distinct artwork, greetings, betting reactions, and randomized win/loss/push/mixed-result lines. Switching preserves every card and all money; the cosmetic preference survives reloads. Dialogue runs locally, needs no model call, and avoids immediately repeating the same line.
- Choose a hidden dealer, or a dealer who reveals their set before you arrange yours. Replay the whole table’s previous bets with one button. After settlement, adding, reducing, dragging back, or typing a wager retains every other displayed wager and reserves the resulting whole-table total for the next round. It never refunds an already-paid stake a second time. Unaffordable edits change nothing. Use **清桌重摆** only when you explicitly want an empty table.
- The browser saves your bankroll, all positions, partial sets and selected reveal speed. A reload during a reveal completes settlement exactly once. Existing single-seat saves migrate into position 1. Starting a new bankroll replaces the local session.

## Optional side bets

Click any **BONUS** or **保** circle to enter an amount, or drag a chip directly onto it, even before placing a main wager. You can also open **边注** from the desktop control rail. The former **福** circle is now explicitly labeled **BONUS**. Each position separately supports Fortune Bonus and Pai Gow Insurance, at $1–$100 per type, with cents supported. Enter zero to cancel. All 11 Fortune Bonus qualifying hands and net payout ratios are printed directly on the felt beside the dealer’s cards, visible before betting and throughout the round. Common hands and premium hands use two columns on desktop and three compact columns on phones. The printed rules also state that only the highest award pays and the stake is returned separately. Narrow phone tables are taller to keep these odds clear of the cards. The **边注** sheet and the amount editor’s expandable paytable remain available for a larger view; the same constants render every odds display and calculate credits.

- **Fortune Bonus** checks the original seven cards and pays the single highest qualifying bonus, irrespective of the split or main result. Natural seven-card straight flush pays 8,000:1, with awards down through a straight at 2:1. For example, a $1 Bonus on a full house wins $5 profit and returns $6 including stake. Trips pay 3:1 and take priority over a straight at 2:1; three pairs do not qualify. Royal Flush + Royal Match requires a royal flush and a separate natural suited KQ. Joker use follows the main game’s bug-joker limits.
- **牌差保险 / Pai Gow Insurance** pays only when all seven ranks are distinct and no five-card subset makes a straight or flush. A qualifying 9/10/J/Q/K/A-high hand pays 100/40/10/7/6/3:1 respectively. It can win while the main bet loses.

Side-bet odds are net profit multiples, with the winning stake returned on top and no commission. Losing side bets are collected even when the main bet pushes. The main result remains separate from side results in each receipt and in the statistics; the table total includes both. Side money is reserved before dealing, cannot change after cards are dealt, and is included in repeat bets and exactly-once save recovery. Clearing a main wager preserves that position’s side wagers. This virtual table permits side-only positions: their seven cards are automatically set, their side bets settle independently, and they do not add a win/push/loss to main-game statistics. A failed multi-field edit commits neither change.

Schedules: [Pennsylvania Code §645a.13](https://www.pacodeandbulletin.gov/secure/pacode/data/058/chapter645a/s645a.13.html), Fortune table A own-hand awards and Insurance table C. This table does not offer Envy payouts or a progressive jackpot. These are fixed virtual-chip schedules, rather than a claim that every casino uses them.

## House rules

Win both comparisons for a 1:1 profit less a 5% commission; win one for a push; lose both to lose the bet. Ties belong to the dealer. The high hand must be at least as strong as the low hand.

The deck contains one bug joker: ace unless completing a straight, flush, or straight flush; always ace in the low hand. Five aces is highest. A2345 is the second-highest straight, below TJQKA. Low hands count only pairs or high cards.

The dealer uses a deterministic, simplified House Way that considers only its own seven cards. It is not a named casino's exact House Way or a claim of optimal play. Both visibility modes use the same payout rules; the open option is a practice mode, not the commercial Face Up variant.

Rule reference: [Wizard of Odds: Pai Gow Poker](https://wizardofodds.com/games/pai-gow-poker/).

## Verification

```sh
node --test pai-gow/*.test.mjs
node --check pai-gow/game.js
```

The 31 engine, session, side-bet, chip-interaction, settlement and personality tests cover rankings, joker rules, legal splits, ties/commission, exact cent accounting, typed wager replacement and refunds, shared decks, independent payouts, save recovery and migration, rare seven-card bonuses, insurance exclusions, mixed main/side payouts, side-bet refunds and repeat bets, nonrepeating contextual dialogue, atomic retained-table edits after settlement, physical chip history, independent withdrawals, and side-only auto-setting without fictitious main payouts, validity-only reveal gating, sequential receipt ordering and net accounting, and the $1 full-house Bonus example ($5 profit, $6 returned). Shuffling uses cryptographic random numbers with rejection sampling. All seat results are calculated before credits and stats commit together; repeated settlement is a no-op.

Current browser proof checks the global manual reveal gate, edits that revoke readiness, the exact nine-step main/Bonus/insurance order across three seats, one chip flight at a time, staged visual wallet changes with an atomic saved ledger, persistent per-seat receipts and net colors, both reveal speeds against the same cards and payouts, mid-settlement reload without duplicate credit, and manual reveal for side-only positions. One pinned run measured about 4.4 seconds fast versus 12.0 seconds slow for nine wagers. Native touch also checks switching slow to fast during settlement and an actual $1 Bonus full house displaying 5:1 and net +$5.

The prior chip-interaction browser regression exercised side-first deposits, generous drop zones, direct amount dialogs for all three wager types, physical chip node preservation, table-to-rack withdrawals, add/remove modes, pointer cancellation, post-settlement main and side additions without clearing other stakes, unaffordable edits without changes, save restoration, and side-only setting. The current flow waits for the global reveal click. Native touch ran the same deposit/withdraw/input/cancel path.

Earlier browser verification also exercised actual mouse chip/card drags, native touch chip/card drags, rejected cross-position and outside drops, sequential card flights, hand edits, partial reloads, open mode, rebetting, full three-position main/side settlement, dealer switching without state changes, failed side edits without partial charges, on-table hand interaction without card overlap, a deterministic main-loss/insurance-win case, and reload during reveal without duplicate credit. Layouts checked at 1440, 1280, 1024, 768, 390 and 320 pixels wide. Reduced motion, optional synthesized sound and keyboard card selection are supported.

## Character artwork

All three characters are original adult women in elaborate Gothic Lolita / aristocrat fashion, with local transparent portraits:

- Haru, silver hair and black/gold lace: [`assets/haru-royale.png`](assets/haru-royale.png), [exact prompt](assets/haru-royale-prompt.txt).
- Reina, black/burgundy hair, miniature top hat and a cool smirk: [`assets/reina-royale.png`](assets/reina-royale.png), [exact prompt](assets/reina-royale-prompt.txt).
- Momo, rose-pink bob and a lively expression: [`assets/momo-royale.png`](assets/momo-royale.png), [exact prompt](assets/momo-royale-prompt.txt).

Gentle CSS idle and reaction effects animate the portraits; the game separately animates card setting, dealing, reveal and payouts.

The portraits were generated independently with the explicitly approved OpenAI image API **fallback CLI mode**, using the bundled `image_gen.py`, `gpt-image-2`, high quality, 1024×1536. The exact prompts are linked above. The green-background sources are retained at `output/imagegen/{haru,reina,momo}-royale-source.png`; the bundled `remove_chroma_key.py` created the alpha cutout with green keying, soft matte and despill. No credential is stored in or required by this project.

Fonts load from Google Fonts with system fallbacks. Game logic, illustrations, animations and storage run locally.

Local browser verification screenshots are in `output/verification/`: desktop, mobile, dealer roster and result views.

Printed-felt browser verification compares all 11 displayed rows with the actual payout constants and checks 1440/1024/768/390/320px layouts before and after reveal, including card and receipt overlap, horizontal overflow and browser errors. Screenshots: `output/verification/fortune-felt-desktop.png` and `fortune-felt-mobile.png`.
