# What's new

Changes in this fork of [ckabalan/visualsubnetcalc](https://github.com/ckabalan/visualsubnetcalc), newest first. The original
project's releases up to v1.4.0 are on [its own page](https://github.com/ckabalan/visualsubnetcalc/releases).

## Next release

- Share links are gone. To pass a design on, use **Import / Export** in the Tools menu. Opening an old share link shows a
  message instead of the design.
- Splitting, joining and opening large networks is much faster, and the page is a smaller download.
- Nothing loads from another site any more.
- **Security:** a crafted import can no longer run code in the page.
- `198.18.0.0/15`, the benchmarking range, is labelled RFC2544.
- A block only partly inside a special range, such as `10.0.0.0/7`, is labelled Mixed.
- Mirror suggests only valid, aligned networks of the same address type.
- Import refuses a design with missing or invalid networks and keeps the current one.
- The browser's Back button undoes an auto-allocation in one step.
- Click a row and then a colour swatch to colour it. The picked swatch has a tick, and a line of help says what to do next.
- Subnet links on coloured rows are easier to read.
- Hover over a colour swatch or a coloured row to see the colour's name.
- The page address no longer shows under the table on screen, only in print.
- Joining keeps a colour or note that only some of the subnets have. If they have different ones, the joined subnet has none.
- Resetting colours keeps the cloud mode.
- The page uses UK spelling for "colour", and the colour Reset button lines up with the swatches.

## July 2026

- Keyboard shortcuts: `Enter` splits the row you last clicked, `Escape` joins it and `c` copies the table.
- Private addresses show in bold.

## September 2025

- Auto-Allocation Helper: list the subnets you need and have them placed for you.
- Network analysis: utilization, gaps, overlaps and alignment.
- Mirror: copy a layout to a second network, for blue-green or disaster recovery sites.
- Copy Table pastes into Excel, Confluence and Word.
- Extra columns for IP, CIDR, mask and address type.
- Light and dark themes.
- Arrow keys and `Tab` move between notes.
- A print layout.
- One button resets every colour.
- Each subnet links to [cidr.xyz](https://cidr.xyz/).
