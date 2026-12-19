# Visual Subnet Calculator

Plan an IPv4 network by splitting and joining subnets on screen, then copy the table or export the design.

**Use it now: [visualsubnetcalculator.pages.dev](https://visualsubnetcalculator.pages.dev/)**. There is nothing to install and no account.

![A 10.0.0.0/20 network in AWS mode, split into coloured and labelled subnets](docs/images/screenshot.png)

This is a fork of [ckabalan/visualsubnetcalc](https://github.com/ckabalan/visualsubnetcalc), which was inspired by
[davidc/subnets](https://github.com/davidc/subnets). It is developed and hosted separately from both.
It is a personal project without support, so there is no issue tracker. You are welcome to fork it and change it.
See [what's new](CHANGELOG.md).

## What it does

| Feature | Example |
| --- | --- |
| Split and join | Click `/16` in the Split column to get two `/17`s. Click a Join cell to merge them again. |
| Cloud modes | AWS mode shows 251 usable hosts in a `/24`, not 254, and stops you splitting below `/28`. |
| Auto-allocation | Enter `web /24` and `database /25`, one per line, and it places them on valid boundaries. |
| Network analysis | Reports utilization, gaps, overlaps and misaligned subnets. |
| Mirror | Copies a `10.0.0.0/16` layout to `10.100.0.0/16` for blue-green or disaster recovery sites. |
| Copy Table | Pastes as cells into Excel and as a table into Confluence or Word. |
| Import and export | Saves the whole design as JSON text, and opens it again. |
| Address types | Labels RFC 1918, RFC 6598 and RFC 2544 ranges. |

The original project has split and join, cloud modes, notes, colours, share URLs and JSON import and export. This fork adds
auto-allocation, network analysis, mirroring, Copy Table, the IP, CIDR, Mask, Type and VLAN columns, address type labels, a
light and dark theme, and keyboard navigation. It does not have share URLs.

## Quick start

1. Enter a network, such as `10.0.0.0` and `16`, and select **Go**. You can also paste `10.0.0.0/16` into the address box.
2. Click a cell in the Split column to halve that subnet.
3. Type in the Note column, or click a row, select **Change Colours** and pick a swatch. Hover over a swatch or a coloured row to see the colour's name.
4. To save the design or send it to someone, open **Tools**, then **Import / Export**, and copy the JSON text.

The cloud modes are also in the **Tools** menu.

### Auto-allocation

Open **Auto-Allocation Helper** and list what you need, one subnet per line. For `10.0.0.0/22`, this request:

```text
web /24
database /25
cache /27
vpn /26
```

gives:

```text
web: 10.0.0.0/24
database: 10.0.1.0/25
cache: 10.0.1.128/27
(spare): 10.0.1.160/27
vpn: 10.0.1.192/26
```

The spare block is there because a `/26` must start on a `/26` boundary. You can also sort the requests, leave padding
between subnets, or align them to a larger boundary.

### Keyboard

| Key | Action |
| --- | --- |
| `Enter` | Split the row you last clicked |
| `Escape` | Join the row you last clicked, or the last joinable subnet if no row is selected |
| `c` | Copy the table |
| `↑` `↓` `Tab` | Move between notes while editing one |

## Subnet rules

### Cloud modes

| Mode | Smallest subnet | Reserved addresses | Reserved for |
| --- | --- | --- | --- |
| Standard | `/32` | 2 (none in a `/31` or `/32`) | Network, broadcast |
| [AWS](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html) | `/28` | 5 | Network, VPC router, DNS, future use, broadcast |
| [Azure](https://learn.microsoft.com/en-us/azure/virtual-network/virtual-networks-faq#are-there-any-restrictions-on-using-ip-addresses-within-these-subnets) | `/29` | 5 | Network, default gateway, two for DNS, broadcast |
| [GCP](https://cloud.google.com/vpc/docs/subnets#unusable-addresses-in-ipv4-subnet-ranges) | `/29` | 4 | Network, default gateway, future use, broadcast |
| [OCI](https://docs.oracle.com/en-us/iaas/Content/Network/Concepts/overview.htm#Reserved__reserved_subnet) | `/30` | 3 | Network, default gateway, broadcast |

### Address types

Select **Show Additional Columns** to see the Type column. Copy Table always includes it.

### VLANs

**Show Additional Columns** also shows a VLAN column. Type a VLAN ID from 1 to 4094 against a subnet. It is saved with
the design, moves with Mirror, and is the last column of Copy Table.

| Type | Range | Purpose |
| --- | --- | --- |
| [RFC1918](https://www.rfc-editor.org/rfc/rfc1918) | `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16` | Private networks |
| [RFC6598](https://www.rfc-editor.org/rfc/rfc6598) | `100.64.0.0/10` | Carrier-grade NAT |
| [RFC2544](https://www.rfc-editor.org/rfc/rfc2544) | `198.18.0.0/15` | Network device benchmarking |
| Mixed | Blocks partly inside a range above, such as `10.0.0.0/7` | |
| Public | Everything else | |

### IPv6

Open [`/ipv6`](https://visualsubnetcalculator.pages.dev/ipv6), or use the IPv4 / IPv6 switch in the banner. The banner
is blue for IPv4 and green for IPv6. Type the network any way [RFC 4291](https://www.rfc-editor.org/rfc/rfc4291) allows;
the page shows it in the short form of [RFC 5952](https://www.rfc-editor.org/rfc/rfc5952).

| Column | What it shows |
| --- | --- |
| Range of Addresses | The first and last address |
| /64 Networks | How many `/64` networks fit. A subnet longer than `/64` is part of one. |
| Addresses | The address count, exact up to 2^53 and as a power of two above that |
| Expanded | The network address with all eight groups written in full |

| Type | Range |
| --- | --- |
| Global | `2000::/3` |
| Unique local ([RFC 4193](https://www.rfc-editor.org/rfc/rfc4193)) | `fc00::/7` |
| Link-local | `fe80::/10` |
| Multicast | `ff00::/8` |
| Documentation | `2001:db8::/32`, `3fff::/20` |
| 6to4, NAT64, IPv4-mapped, Loopback, Unspecified | `2002::/16`, `64:ff9b::/96`, `::ffff:0:0/96`, `::1`, `::` |
| Mixed | Blocks partly inside a range above |
| Reserved | Everything else |

A design made on one page does not import on the other.

## Limitations

- Cloud modes, the Auto-Allocation Helper and network analysis are IPv4 only.
- The page does not check that a VLAN ID is used only once. Splitting a subnet gives both halves its VLAN.
- IPv4 special ranges other than those above, such as loopback and multicast, are labeled Public.
- Share links from the original project or from earlier versions of this fork do not open. Use Import / Export.

## Privacy

There is no backend. A design stays in your browser until you copy or export it. Only the theme choice is
saved between visits.

The page loads everything from the site itself, with no CDN or other third party.

## Run it locally

You need npm 11 or later and Node.js 26.15.1 (pinned in [`.node-version`](.node-version) and, for mise, [`mise.toml`](mise.toml)) or another version that
`package.json` allows. Run every command from the
repository root.

```bash
git clone https://github.com/nickromney/visualsubnetcalc
cd visualsubnetcalc
make dev
```

Then open <http://localhost:8080>. `make dev` installs the npm packages, builds the site and rebuilds it when you save a file in
`src/`. Refresh the browser to see the change. If the port is taken, use `make dev PORT=8081`.

Run `make` to list every command.

To reach the site from another machine, browsers need HTTPS before they allow clipboard access. Use
[mkcert](https://github.com/FiloSottile/mkcert) to make local certificates:

```bash
mkcert -install
npm run setup:certs
npm run local-secure-start
```

Then open <https://localhost:8443>.

## Development

```text
src/ ─► npm run build (copies files, compiles TypeScript) ─► dist/ ─► Cloudflare Pages
```

The page has no runtime dependencies. The npm packages are the TypeScript compiler and the test runner; the local server is `scripts/serve.mjs`, which uses only Node. `src/css/base.css` is a
cut-down copy of Bootstrap's stylesheet, so a Bootstrap class that the page has not used before needs its rules added there.

Edit files in `src/`, never in `dist/`. The application is strict TypeScript in [`src/ts`](src/ts):

| File | What it holds |
| --- | --- |
| [`net/family.ts`](src/ts/net/family.ts) | What the page needs from an address family |
| [`net/ipv4.ts`](src/ts/net/ipv4.ts), [`net/ipv6.ts`](src/ts/net/ipv6.ts) | The maths: IPv4 on numbers, IPv6 on `bigint` |
| [`design.ts`](src/ts/design.ts) | The subnet tree: split, join, sort, import and export |
| [`allocate.ts`](src/ts/allocate.ts) | Auto-allocation and network analysis |
| [`table.ts`](src/ts/table.ts) | Drawing the table |
| [`main.ts`](src/ts/main.ts), [`ui.ts`](src/ts/ui.ts) | The form, dialogs, colours, Mirror, copying and history |

`dist/ipv6.html` is not in `src/`. The build writes it from `index.html`; the differences are listed in
[`scripts/build.mjs`](scripts/build.mjs).

| Command | What it checks |
| --- | --- |
| `npm run typecheck` | The TypeScript types, without building |
| `npm run lint` | oxlint and Biome's linter over `src/ts`, the tests and the scripts (settings in `.oxlintrc.json` and `biome.json`), and that they are formatted the way Biome formats them |
| `npm run format` | Nothing: it rewrites those files in Biome's format |
| `make test` | Playwright tests in Chromium and Firefox |
| `make test-chromium` | The same tests in Chromium only |
| `make proofs` | [Dafny proofs](formal/README.md) of the subnet calculations. Needs Dafny 4 and Python 3. |
| `make verify` | The built site in Chromium, Firefox and WebKit |
| `make ci` | Everything the pre-push hook runs except the proofs |

If Playwright reports a missing browser, run `npx playwright install`.

No tests run on GitHub, so the Git hooks are the test gate. Install them with [lefthook](https://lefthook.dev/):

```bash
lefthook install
```

Before a commit they check staged shell and YAML files. Before a push they run the proofs, build and full test suite.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `npm ci` stops with `EBADENGINE` | Switch to the Node version in `.node-version`. |
| The page opens without styles or buttons do nothing | Run `npm run build`. |
| Copy buttons fail | Use `localhost` or HTTPS. Browsers block clipboard access on other HTTP addresses. |
| The pre-push tests report that port 8443 is in use | Stop `npm run local-secure-start` first. |

## Credits

- [Caesar Kabalan](https://github.com/ckabalan/visualsubnetcalc) wrote Visual Subnet Calculator.
- [davidc](https://github.com/davidc/subnets) wrote the original visual subnet calculator that inspired it.
- The site icon, the split symbol in the browser tab, is by [Freepik](https://www.flaticon.com/authors/freepik) from [Flaticon](https://www.flaticon.com/).

## License

[MIT](LICENSE)
