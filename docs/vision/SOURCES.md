# What this review covers

[Gameplay](RULES.md) · [Desktop rooms](DESKTOP-ROOMS.md) · [Desktop coordination and windows](DESKTOP-TEAM.md) · [XYZ message register](MESSAGES.md)

**This inventory measures source coverage.** The design review reads gameplay and console behaviour in depth. The offline check separately opens every tracked file in the two scopes, decodes text, counts assets and checks the relationships below. It cannot establish line-by-line human review, current server behaviour or player preferences.

## Structs.ai

The local [structs-ai](../../../structs-ai/README.md) checkout at `d04b868e` has **1,288 tracked files** and 0 tracked changes against HEAD. The scan decoded 908 text files and counted 380 image or font binaries. Each file belongs to one row. The last two columns are subsets.

| Group | Files | Markdown | Full play sources |
| --- | ---: | ---: | ---: |
| Knowledge and tokenomics | 39 | 39 | 34 |
| Playbooks, awareness and strategy | 27 | 27 | 24 |
| Guild profiles, directory and data | 24 | 22 | 22 |
| API, schemas, reference, protocols and patterns | 79 | 79 | 13 |
| Developer docs, examples and troubleshooting | 48 | 44 | 26 |
| Canonical skills and support files | 21 | 17 | 17 |
| Published skill mirror and marker | 22 | 17 | 0 |
| Site Markdown exports | 264 | 0 | 0 |
| Lab code, tests, vendor and build tools | 143 | 2 | 0 |
| Other scripts, fixtures, CI checks and notes | 61 | 2 | 0 |
| Generated reference files | 6 | 3 | 0 |
| Social preview images | 266 | 0 | 0 |
| Published Lab assets | 73 | 0 | 0 |
| Other assets including SUI and fonts | 135 | 1 | 0 |
| Remaining guides, entry pages, data and site files | 80 | 45 | 21 |
| **Total** | 1,288 | 298 | 157 |

- The [bundle generator](../../../structs-ai/scripts/generate-llms-full.sh) declares 6 Start, 17 Core and **157 Full** sources. The source tags in each tracked bundle match its manifest in order. The sets overlap. This comparison does not rebuild their contents.
- [Facts](../../../structs-ai/_data/facts.json) and [rules](../../../structs-ai/_data/rules.json) cite **structsd v0.24.0**. The [full bundle](../../../structs-ai/llms-full.txt) mentions all 41 fact IDs, 47 rule IDs and 110 XYZ message names. A mention establishes discoverability. The [rules review](RULES.md) checks specific effects against game code.
- All 21 canonical skill files match their published copies. Each of the 264 exported text pages maps to a Markdown path. Generated copies, bundles and artwork add no independent evidence for a rule.
- The full bundle leaves out material relevant to the experience, including [run/found-a-guild.md](../../../structs-ai/run/found-a-guild.md), [awareness/briefing.md](../../../structs-ai/awareness/briefing.md), [schemas/records.md](../../../structs-ai/schemas/records.md), [examples/workflows/permission-checking.md](../../../structs-ai/examples/workflows/permission-checking.md). Use the full repository when checking stewardship, briefings, state and rights.

## Desktop console

[structs-universe](../../../structs-universe/frontend/console/index.html) at `df056c0e` plus local edits has **87 tracked files under `frontend/console`**. The two reviews link all 75 scripts, with 43 under `rooms/` and 32 at console level. The remainder includes 4 HTML entries, 6 stylesheets and 2 font-related files. Compared with HEAD, 33 files changed, including 29 scripts and 4 stylesheets, with 173 lines added and 107 removed.

| HTML entry | Direct scripts in console | Of those, room scripts | References above console |
| --- | ---: | ---: | ---: |
| [index.html](../../../structs-universe/frontend/console/index.html) | 58 | 43 | 8 |
| [map-window.html](../../../structs-universe/frontend/console/map-window.html) | 4 | 0 | 8 |
| [menu.html](../../../structs-universe/frontend/console/menu.html) | 4 | 0 | 0 |
| [messages.html](../../../structs-universe/frontend/console/messages.html) | 22 | 0 | 4 |

The entries share dependencies. Together their static script tags load **71 distinct console scripts**. The other 4 are covered under [older chat](DESKTOP-TEAM.md#what-this-review-covers). Static tags cannot show which conditional actions a user can perform. The selected native handlers and fixtures cited in the reviews sit outside this console count. The packaged client and deployed structs.app were not exercised by this inventory.

## Reproduce offline

Run `node docs/vision/review-sources.mjs --check` in XYZ with both sibling checkouts present. Omit the flag to print an updated report. The [script](review-sources.mjs) uses `git ls-files` and reads tracked working copies, including staged and unstaged edits. It excludes untracked files, runs no sibling scripts and makes no network requests.
