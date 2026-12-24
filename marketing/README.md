# Marketing tools

| Command | What it does |
|---|---|
| `npx tsx marketing/printables.mts` | Draws the free sheets into `../craftfolio-web/public/printables` |
| `npx tsx marketing/pins.mts` | Draws the pins in `pins.json` into `marketing/out/pins` |
| `npx tsx --env-file=marketing/.env marketing/buffer.mts` | Shows what would go to Pinterest. `--send` queues it |
| `npx tsx --env-file-if-exists=marketing/.env marketing/numbers.mts` | The weekly scoreboard, saved in `numbers.csv` |
| `npx tsx marketing/fake-buffer.test.mts` | Tests the scheduler against a pretend Buffer |

Rules
- Only pins with `"approved": true` are ever sent, and only Nick approves.
- No AI-made pictures of crafts and no AI-made patterns. Use real photos, with the maker's permission.
- Every pin leads to a page that gives what the pin promised.
