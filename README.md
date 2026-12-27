# Golf Pick'em

A season-long pick'em for the 2027 PGA Tour and majors. It's a static site for GitHub Pages, with no build step and no logins.

## The game
- Everyone picks 8 golfers before the season with a $200 budget. Two teams can share a golfer.
- A golfer costs $1 per 20 projected points, $5 minimum. The projection averages last season's points under these rules and what world rank suggests. Details are in `tools/build-golfers.js`.
- Golfers score by finish at all 36 events. Majors count ×3, The Players and TOUR Championship ×2, signature events and the first two playoff events ×1.5.
- The season splits into four rounds, each with its own winner. One swap per team at each break between rounds.
- The Rules page on the site is written from `data/config.json`, so changing a number there changes both the scoring and the rules.

`?preview` on the site address shows sample teams scored on real 2026 results.

## Running the league
| When | What to do |
|---|---|
| Jan 4 | Put the new world ranking in `tools/ranking.txt`, check `tools/full-schedule.txt`, run `node tools/build-golfers.js`, set `rankingDate`, and set `"pricesFinal": true` in `data/config.json` |
| Before the lock (Jan 20, 11:59 PM ET) | Friends use **Make picks** and send you the copied text. Run `node tools/add-entry.js`, paste it, press Ctrl-D |
| Each round break | `node tools/add-entry.js swap "Pat" 1 "Golfer out" "Golfer in"` (the number is the round that just ended) |
| Every week | Nothing. Results save themselves |

To list a player before their picks arrive, add `{"name": "Pat", "picks": [], "swaps": []}` to `data/entries.json`. Their copied picks replace it when the team name matches.

Then commit and push. The scripts refuse teams that break the rules, and the site shows a red banner if one gets through.

Before the lock the site hides picks, but anyone who opens `data/entries.json` in a public repo can read them. To keep them secret, wait until the lock to push.

## Results
- **Automatic:** the **Sync results** Action runs hourly. It saves each final from ESPN to `data/results.json` and re-checks it for a few days in case of corrections. A run that can't reach ESPN shows as failed.
- **On the site:** while an event is on, the page asks ESPN every two minutes and shows points as if current positions hold.
- **By hand:** ESPN's feed is unofficial. If it breaks, add `"<event id>": {"manual": true, "golfers": {"<golfer id>": "T5"}}` to `data/results.json`. The sync never overwrites a `manual` result. Codes are explained at the top of `js/scoring.js`.

## Data (`data/`)
| File | What it holds |
|---|---|
| `config.json` | Deadline, budget, pricing, points, event multipliers, rounds |
| `events.json` | The 36 events, with ESPN ids |
| `golfers.json` | Golfers and prices, written by `tools/build-golfers.js` |
| `entries.json` | Teams and swaps |
| `results.json` | Finishes per event |
| `preview/` | 2026 events and results, with sample teams |

J.P. Sale (world rank 141 on December 20) is left out because ESPN's feed has no clear match for the name.

## Testing
`node test/test.js`
