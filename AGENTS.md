# AGENTS.md

This file provides guidance to Codex (Codex.ai/code) when working with code in this repository.

## Overview

Visual Subnet Calculator is a web-based tool for designing network layouts with visual subnet splitting/joining capabilities. The application is built with vanilla JavaScript, Bootstrap 5, and runs as a static site. Available at [visualsubnetcalculator.pages.dev](https://visualsubnetcalculator.pages.dev/).

## Architecture

### Core Structure

- **Static Site**: The application is entirely client-side (no backend server)
- **Main Application**: strict TypeScript in `src/ts/`, compiled by `tsc` to ES modules in `dist/js/`. `main.ts` is the page; the maths is in `net/ipv4.ts` and `net/ipv6.ts`.
- **Styling**: `src/css/base.css` (the Bootstrap 5.3.8 rules this page uses, edited by hand) and `src/css/main.css` (the page's own styles and icons). No Sass.
- **Dialogs, menu, panels, tooltips**: `src/ts/ui.ts`, plain DOM code driven by `data-bs-*` attributes. No jQuery or Bootstrap JavaScript.
- **HTML Entry**: `src/index.html` (IPv4, served at `/`). The build writes `dist/ipv6.html` (IPv6, served at `/ipv6`) from it; `scripts/build.mjs` lists the differences.
- **Address families**: `src/ts/net/family.ts` is the interface the page uses. It works in text; each family keeps its own number type inside its module (IPv4 `number`, IPv6 `bigint`). Cloud modes, auto-allocation and analysis are IPv4 only.
- **State Management**: Browser history holds each step. Designs are saved and shared as JSON through Import / Export. There are no share URLs.

### Operating Modes

The calculator supports multiple cloud provider modes with different subnet restrictions:

- **Standard**: /32 minimum, 2 reserved addresses
- **AWS**: /28 minimum, 5 reserved addresses
- **Azure**: /29 minimum, 5 reserved addresses
- **GCP**: /29 minimum, 4 reserved addresses (first two, last two)
- **OCI**: /30 minimum, 3 reserved addresses

## Verification skill

To prove a change in the served page, run `make verify` (or `make verify-dry-run` for the plan). It uses `skills/verify-visualsubnetcalc/SKILL.md`: it builds, serves on 127.0.0.1:8280, drives headless Chrome by row CIDR and never touches the clipboard. `make verify-test` runs its BATS contract tests.

## Development Commands

### Setup and Build

```bash
# Run from the repository root, where package.json lives.
nvm use                    # Use Node.js version 20 (if using nvm)
npm install               # Install test tools; the page and the local server (scripts/serve.mjs) have no dependencies
npm run build             # Copy static files and compile src/ts to dist/
```

### Development Server

```bash
# Basic HTTP server
npm start                 # Serves root dist/ on http://localhost:8080

# HTTPS server (required for clipboard features)
npm run setup:certs       # One-time: Generate local certificates (requires mkcert)
npm run local-secure-start # Serves on https://localhost:8443
```

### Testing

```bash
npm test                  # Run all Playwright tests
npx playwright test [file] # Run specific test file
npx playwright test --headed # Run tests with browser UI
npx playwright test --debug # Debug tests interactively
npx playwright test [file]:[line] --reporter=list --project=chromium # Run specific test at line number
NO_SERVER=1 npx playwright test # Skip server startup (run tests in parallel)
```

## Project Structure

```
/
├── package.json             # Root dependencies and scripts
├── playwright.config.ts     # Root test configuration
├── src/                     # SOURCE FILES - EDIT THESE
│   ├── index.html           # Main application HTML source
│   ├── ts/
│   │   ├── main.ts         # The page: form, colours, mirror, copy, history
│   │   ├── table.ts        # Drawing the table
│   │   ├── design.ts       # The subnet tree, import and export
│   │   ├── allocate.ts     # Auto-allocation and analysis (IPv4)
│   │   ├── ui.ts           # Dialogs, menu, panels, tooltips
│   │   └── net/            # family.ts, ipv4.ts, ipv6.ts
│   ├── css/
│   │   ├── base.css        # Bootstrap rules in use
│   │   └── main.css        # Page styles and icons
│   └── tests/               # Playwright test specs
└── dist/                    # PRODUCTION BUILD - DO NOT EDIT DIRECTLY (a copy of the site files in src/)
```

**IMPORTANT**: Always edit files in the `src/` directory, NOT in `dist/`. `npm run build` rebuilds `dist/` from `src/`. Run it after every change.

## Key Implementation Details

### Subnet Calculation (`src/ts/net/`, `src/ts/design.ts`)

- `app.tree` in `src/ts/state.ts` holds the subnet hierarchy
- Implements split/join operations with visual feedback
- Handles subnet notes and color coding

### Testing Setup

- Playwright configured for Chromium and Firefox
- Tests run against local HTTPS server (port 8443)
- Clipboard permissions enabled for testing copy functionality
- Viewport set to 1920x1080 for consistent testing

### Build Process

`npm run build` runs `scripts/build.mjs`: it deletes `dist/`, copies the static files from `src/`, compiles `src/ts` with `tsc` and writes `ipv6.html`. `npm run typecheck` checks types without building. `npm run lint` runs oxlint and Biome (lint rules and formatting); the pre-push check runs it before the build. `npm run format` rewrites the files in Biome's format.

## Important Notes

- The application runs entirely client-side with no server persistence
- Clipboard features require HTTPS in development
- Tests require the local secure server to be running

## Key Features and Implementation Patterns

### Auto-Allocation Feature

Located in `src/ts/allocate.ts` (planning) and `src/ts/main.ts` (the button), the auto-allocation feature:

- **Always starts fresh**: Clears `app.tree = {}` before allocating to prevent duplicates
- **Multiple sort options**: Preserve input order (default), alphabetical by name, or optimize space usage
- **Smart padding**: Adds spacing between allocations with intelligent look-ahead for alignment
- **Flexible alignment**: Supports custom alignment boundaries (e.g., align all to /24)
- **Selective alignment**: Option to align only large subnets while keeping small ones naturally aligned
- **Visual splitting**: Uses recursive splitting to create the proper subnet hierarchy in the visual table
- **Spare consolidation**: Creates properly-sized spare blocks instead of fragmented pieces

Key functions:

- `parseSubnetRequests()` - Parses user input with optional sorting
- `isAligned()` (`net/ipv4.ts`) - Checks if an IP is properly aligned for its subnet size
- `nextAligned()` (`net/ipv4.ts`) - Finds next properly aligned address for a subnet
- `planAllocation()` (`allocate.ts`) - Places every request and the spare blocks between them; `main.ts` then splits the tree to match
- `parseSubnetSize()` - Validates and parses subnet size inputs (empty, 0, /0, or /9-/32)

### Network Analysis (formerly Validate Alignment)

The "Analyze Network" button provides actionable insights:

- Network utilization percentage
- Gap detection between subnets
- Proper alignment validation for each subnet
- Overlap detection (shouldn't happen but good safety check)

### Mirror Network Feature

The "Mirror" button enables creation of duplicate network layouts for blue-green deployments or DR sites:

- **Label System**: Uses customizable labels (default: Blue/Green) instead of generic Source/Mirror
- **Two Actions in Modal**:
  - "Copy Source and Mirror" - Exports both networks to clipboard for Excel/Confluence
  - "Replace Source with Mirror" - Replaces current view with mirror network
- **Validation**:
  - IPv4 format validation using regex pattern
  - Network alignment validation (must align to same CIDR boundary as source)
  - Real-time visual feedback with Bootstrap `is-valid`/`is-invalid` classes
  - Buttons disabled when input is invalid
- **Smart Suggestions**: Pre-fills mirror network suggestion (e.g., 10.100.0.0 for 10.0.0.0)
- **Excel-friendly Output**: Source/Mirror in first column for easy filtering

Key functions:

- `mirrorRows()` - Creates mirror data without modifying current view
- `rebaseTree()` (`design.ts`) - Moves the design to the mirror network
- `captureRows()` - Captures complete table state for source preservation
- Validation regex: `/^(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/`

### Additional Columns

The table supports toggling additional columns for detailed information:

- **IP** - First IP address of the subnet
- **CIDR** - CIDR notation (e.g., /24)
- **Mask** - Subnet mask in dotted decimal (e.g., 255.255.255.0)
- **Type** - Address type (RFC1918, RFC6598, RFC2544, Mixed, Public)
- **VLAN** - An editable VLAN ID (1-4094), stored as `_vlan` beside `_note` and `_color`

Column visibility is toggled via "Show/Hide Additional Columns" button.

### Testing Patterns

- **Test organization**: Tests grouped by feature area (auto-allocation, browser-history, print-styles, etc.)
- **Common test pattern**: Always wait after clicks (`waitForTimeout(500)`) for UI updates
- **Server requirement**: Tests need HTTPS server running on port 8443 unless using `NO_SERVER=1`
- **Available test files**: auto-allocation, browser-history, print-styles, import-export, deep-functional, bug-fixes

### Recent Features (2024)

#### Keyboard Navigation
- Arrow keys navigate between subnet note fields (up/down for rows)
- Tab key moves to next row's note field
- Implemented in note field keydown handlers

#### RFC Address Detection
- Detects RFC1918 private addresses (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16)
- Detects RFC6598 shared address space (100.64.0.0/10)
- Detects RFC2544 benchmarking address space (198.18.0.0/15)
- Shows Type column with values: RFC1918, RFC6598, RFC2544, Mixed (partly inside one of these ranges), or Public

#### Copy Table Enhancement
- Copies ALL columns including additional columns
- Includes parent network information at top
- Excel/Confluence-friendly formatting
- Shows both visible and hidden columns in export

#### Auto-Allocation Improvements
- **Sort options**: Preserve order, alphabetical, or optimize space
- **Alignment options**: Custom boundaries with selective application
- **Smart padding**: Look-ahead logic considers next subnet's alignment
- **Spare blocks**: Creates properly-sized blocks instead of fragments

### Common Pitfalls to Avoid

1. **Always edit source files in src/**: Never edit files directly in `dist/` - always edit in `src/` and copy/build to `dist/`
2. **Subnet alignment**: A subnet must start on its size boundary (e.g., /25 must start on a /25 boundary like .0, .128)
3. **Reset behavior**: The `reset()` function tries to preserve data - for clean slate, clear `app.tree` first
4. **Sorting subnets**: User input order matters unless explicitly sorted via dropdown
5. **Padding vs alignment**: Padding adds space, alignment ensures boundary compliance
6. **Working directory**: Always run commands from the `src/` directory (npm, tests, builds)
7. **Test server conflicts**: Kill any running servers before starting tests to avoid port conflicts
8. **Auto-allocation state**: Don't update textarea with spare subnets - keep original requests only

### Debugging Tips

- The design is `app.tree` in `src/ts/state.ts`. In the browser console: `(await import('/js/state.js')).app.tree`
- The subnet hierarchy is recursive - leaf nodes have no sub-keys
- Notes, colors and VLAN IDs are stored with `_note`, `_color` and `_vlan` keys
- Use "Analyze Network" to quickly identify gaps and alignment issues

## Verify

- Full local gate: `lefthook run pre-push --force` (after `lefthook install`). A plain manual run can select no files.
- Build: `npm run build` from the repository root (copies `src/` to `dist/`).
- Tests: `npm test` from the repository root runs the Playwright Chromium and Firefox projects over HTTPS. It needs `npm run setup:certs` (requires mkcert) and installed browser engines. `npm run local-secure-start` serves `dist` on port 8443.
- The hook sets `CI=true`, needs its own test server, and refuses an occupied port rather than killing that process.
- For changes to provider prefix/reservation rules, split/join, allocation or mirroring, run the matching test in `src/tests`.
- For changes to Import / Export or browser history, check that a round trip keeps network, subnet hierarchy, notes and colors. Old share URLs show a message instead of opening.
- Browser tests prove browser state only, not cloud network deployment.
