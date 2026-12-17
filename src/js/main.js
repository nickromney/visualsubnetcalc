let subnetMap = {};
let maxNetSize = 0;
let infoColumnCount = 5  // Default without additional columns
let additionalColumnsVisible = false;
const FEEDBACK_DURATION_MS = 1000;  // Duration for UI feedback messages

// Helper function to escape HTML to prevent XSS vulnerabilities
function escapeHtml(text) {
    const map = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
    };
    return text.replace(/[&<>"']/g, char => map[char]);
}

// Colors arrive from share links and imports, so only accept the hex form that rgba2hex() writes
function safeColor(color) {
    return /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color) ? color : '';
}

// Helper function to generate HTML table from table data array
function generateHtmlTable(tableData) {
    let htmlTable = '<table><thead><tr>';
    let headerRow = tableData[0].split('\t');
    headerRow.forEach(header => {
        htmlTable += '<th>' + escapeHtml(header) + '</th>';
    });
    htmlTable += '</tr></thead><tbody>';

    for (let i = 1; i < tableData.length; i++) {
        htmlTable += '<tr>';
        let cells = tableData[i].split('\t');
        cells.forEach(cell => {
            htmlTable += '<td>' + escapeHtml(cell) + '</td>';
        });
        htmlTable += '</tr>';
    }
    htmlTable += '</tbody></table>';

    return htmlTable;
}
// NORMAL mode:
//   - Smallest subnet: /32
//   - Two reserved addresses per subnet of size <= 30:
//     - Net+0 = Network Address
//     - Last = Broadcast Address
// AWS mode:
//   - Smallest subnet: /28
//   - Two reserved addresses per subnet:
//     - Net+0 = Network Address
//     - Net+1 = AWS Reserved - VPC Router
//     - Net+2 = AWS Reserved - VPC DNS
//     - Net+3 = AWS Reserved - Future Use
//     - Last = Broadcast Address
// Azure mode:
//   - Smallest subnet: /29
//   - Two reserved addresses per subnet:
//     - Net+0 = Network Address
//     - Net+1 = Reserved - Default Gateway
//     - Net+2 = Reserved - DNS Mapping
//     - Net+3 = Reserved - DNS Mapping
//     - Last = Broadcast Address
// OCI mode:
//   - Smallest subnet: /30
//   - Three reserved addresses per subnet:
//     - Net+0 = Network Address
//     - Net+1 = OCI Reserved - Default Gateway Address
//     - Last = Broadcast Address
let noteTimeout;
let operatingMode = 'Standard'
let previousOperatingMode = 'Standard'
let inflightColor = 'NONE'

// Names for the palette in main.css, shown on hover so that nobody has to tell the colours apart by eye
const COLOUR_NAMES = {
    // Light theme
    '#ffadad': 'Red', '#ffd6a5': 'Orange', '#fdffb6': 'Yellow', '#caffbf': 'Green', '#9bf6ff': 'Cyan',
    '#a0c4ff': 'Blue', '#bdb2ff': 'Purple', '#ffc6ff': 'Pink', '#e6e6e6': 'Light grey', '#ffffff': 'White',
    // Dark theme
    '#8b3a3a': 'Dark red', '#8b5a2b': 'Brown', '#8b7500': 'Gold', '#2e7d32': 'Dark green', '#006064': 'Teal',
    '#1565c0': 'Dark blue', '#6a1b9a': 'Dark purple', '#880e4f': 'Magenta', '#424242': 'Dark grey', '#616161': 'Grey',
}

function colourName(hex) {
    return COLOUR_NAMES[hex.toLowerCase()] || hex;
}

function nameSwatches() {
    for (const swatch of document.querySelectorAll('[id^="palette_picker_"]')) {
        const hex = rgba2hex(getComputedStyle(swatch).backgroundColor);
        swatch.title = colourName(hex);
        // The themes use different shades, so a picked swatch changes colour with the theme
        if (swatch.getAttribute('aria-pressed') === 'true') { inflightColor = hex; }
    }
    showColouring();
}
let configVersion = '2'
let focusedSubnetRow = null;

const IPV4_PATTERN = /^(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;

// Runs handler, with `this` set to the matching element, for events on elements inside root
function onMatching(root, type, selector, handler) {
    root.addEventListener(type, event => {
        const element = event.target.closest?.(selector);
        if (element && root.contains(element)) { handler.call(element, event); }
    });
}

const netsizePatterns = {
    Standard: '^([12]?[0-9]|3[0-2])$',
    AZURE: '^([12]?[0-9])$',
    AWS: '^(1?[0-9]|2[0-8])$',
    OCI: '^([12]?[0-9]|30)$',
};

const minSubnetSizes = {
    Standard: 32,
    AZURE: 29,
    AWS: 28,
    OCI: 30,
};

byId('network').addEventListener('paste', function (e) {
    const pastedData = (e.clipboardData?.getData('text') || '').trim();
    if (!pastedData.includes('/')) {
        return;
    }

    const [networkRaw, netSizeRaw] = pastedData.split('/', 2);
    const network = (networkRaw || '').trim();
    const netSize = (netSizeRaw || '').trim();
    if (!network || !netSize) {
        return;
    }

    byId('network').value = network;
    byId('netsize').value = netSize;
    byId('input_form').classList.add('was-validated');
    e.preventDefault();
});

// Keyboard shortcuts (inspired by https://visualsubnetcalc.pages.dev/)
onMatching(document, 'click', '#calcbody tr', function () {
    focusedSubnetRow = this;
});

document.addEventListener('keydown', function (e) {
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (document.querySelector('dialog[open]')) return;

    if (focusedSubnetRow && !document.body.contains(focusedSubnetRow)) {
        focusedSubnetRow = null;
    }

    switch ((e.key || '').toLowerCase()) {
        case 'enter': {
            const splitCell = focusedSubnetRow?.querySelector('td.split[data-mutate-verb="split"]');
            if (splitCell) {
                splitCell.click();
                e.preventDefault();
            }
            break;
        }
        case 'escape': {
            const joinCellsInRow = focusedSubnetRow ? focusedSubnetRow.querySelectorAll('td.join[data-mutate-verb="join"]') : null;
            let joinCell = joinCellsInRow && joinCellsInRow.length ? joinCellsInRow[joinCellsInRow.length - 1] : null;
            if (!joinCell) {
                const allJoinCells = document.querySelectorAll('td.join[data-mutate-verb="join"]');
                joinCell = allJoinCells.length ? allJoinCells[allJoinCells.length - 1] : null;
            }
            if (joinCell) {
                joinCell.click();
                e.preventDefault();
            }
            break;
        }
        case 'c': {
            if (!e.ctrlKey && !e.metaKey) {
                const copyBtn = document.getElementById('copyTable');
                if (copyBtn) {
                    copyBtn.click();
                    e.preventDefault();
                }
            }
            break;
        }
    }
});

byId('network').addEventListener('keydown', function (e) {
    if (e.key === '/') {
        e.preventDefault()
        byId('netsize').focus()
        byId('netsize').select()
    }
});

for (const id of ['network', 'netsize']) {
    byId(id).addEventListener('input', function() {
        byId('input_form').classList.add('was-validated');
        // Once a field shows an error, check it again on every change
        if (this.classList.contains('error')) { validateField(this); }
    });
    byId(id).addEventListener('focusout', function() { validateField(this); });
}

function fieldError({ id, value }) {
    if (id === 'network') {
        if (value === '') { return 'Please enter a network'; }
        return IPV4_PATTERN.test(value) ? '' : 'Must be a valid IPv4 Address';
    }
    if (value === '') { return 'Please enter a network size'; }
    if (new RegExp(netsizePatterns[operatingMode]).test(value)) { return ''; }
    const modeNames = { AWS: 'AWS Mode - ', AZURE: 'Azure Mode - ', OCI: 'OCI Mode - ' };
    return (modeNames[operatingMode] || '') + 'Smallest size is /' + minSubnetSizes[operatingMode];
}

function validateField(input) {
    const error = fieldError(input);
    input.classList.toggle('error', error !== '');
    input.setAttribute('aria-invalid', error !== '');
    if (error) { showTooltip(input, error, 'tooltip-error'); } else { hideTooltip(input); }
    return error === '';
}

function validateForm() {
    return ['network', 'netsize'].map(id => validateField(byId(id))).every(Boolean);
}

// Add validation feedback to mirror network input
byId('mirrorNetwork').addEventListener('input', function() {
    const value = this.value.trim();
    const netSize = parseInt(byId('netsize').value);
    let error = '';
    if (!IPV4_PATTERN.test(value)) {
        error = 'Invalid IP address format';
    } else if (ip2int(get_network(value, netSize)) !== ip2int(value)) {
        error = 'Network must be aligned to /' + netSize + ' boundary';
    }

    const isEmpty = value === '';
    this.classList.toggle('is-valid', !isEmpty && !error);
    this.classList.toggle('is-invalid', !isEmpty && error !== '');
    byId('copySourceAndMirror').disabled = isEmpty || error !== '';
    byId('confirmMirror').disabled = isEmpty || error !== '';
    const hint = byId('mirrorSizeHint');
    hint.classList.toggle('text-danger', !isEmpty && error !== '');
    hint.classList.toggle('text-muted', isEmpty || !error);
    hint.textContent = (!isEmpty && error) || mirrorHint();
})

function mirrorHint() {
    return 'Enter the base network for the mirror (must use same CIDR size as original - /' + byId('netsize').value + ')';
}

// Colouring works in either order. Click a row and then a swatch, and the swatch colours that row. Or pick
// a swatch first, and every row clicked after it takes that colour.
let colourTarget = null;

function paintRow(row) {
    mutate_subnet_map('color', row.querySelector('.row_address').dataset.subnet, '', inflightColor);
    // Only the background and its name change, so there is no need to render the table
    row.style.backgroundColor = inflightColor;
    row.title = 'Colour: ' + colourName(inflightColor);
    forgetRow(row);
    updateBrowserHistory();
}

function setColourTarget(row) {
    colourTarget?.classList.remove('colour-target');
    colourTarget = row;
    colourTarget?.classList.add('colour-target');
}

// Shows which swatch is picked, which row it applies to and what to do next
function showColouring() {
    const open = !document.getElementById('color_palette').classList.contains('d-none');
    const picked = inflightColor !== 'NONE';
    if (colourTarget && !colourTarget.isConnected) { setColourTarget(null); }
    const subnet = colourTarget?.querySelector('.row_address').dataset.subnet;

    for (const swatch of document.querySelectorAll('[id^="palette_picker_"]')) {
        swatch.setAttribute('aria-pressed', String(picked && rgba2hex(getComputedStyle(swatch).backgroundColor) === inflightColor));
    }
    document.body.classList.toggle('choosing-colour', open);

    const hint = document.getElementById('colour_hint');
    hint.classList.toggle('d-none', !open);
    if (picked && subnet) {
        hint.textContent = `${subnet} is now ${colourName(inflightColor)}. Pick another colour, or click other rows to colour them too.`;
    } else if (picked) {
        hint.textContent = `${colourName(inflightColor)} picked. Click a row to colour it.`;
    } else if (subnet) {
        hint.textContent = `Pick a colour for ${subnet}, or click a different row.`;
    } else {
        hint.textContent = 'Pick a colour, then click a row.';
    }
}

document.getElementById('color_palette').addEventListener('click', function(event) {
    const swatch = event.target.closest('[id^="palette_picker_"]');
    if (!swatch) { return; }
    // Hex is the form that exports store
    inflightColor = rgba2hex(getComputedStyle(swatch).backgroundColor);
    if (colourTarget?.isConnected) { paintRow(colourTarget); }
    showColouring();
});

document.getElementById('calcbody').addEventListener('click', function(event) {
    // Links, Split and Join do their own thing
    if (event.target.closest('a, .split, .join')) { return; }
    const row = event.target.closest('tr');
    if (!row) { return; }
    if (inflightColor === 'NONE') {
        setColourTarget(row);
    } else {
        // Now painting row by row, so the next swatch must not recolour this one
        setColourTarget(null);
        paintRow(row);
    }
    showColouring();
});

byId('btn_go').addEventListener('click', function() {
    byId('input_form').classList.remove('was-validated');
    if (validateForm()) {
        byId('input_form').classList.add('was-validated');
        reset();
        // Update browser history after creating new network
        updateBrowserHistory();
        // Additional actions upon validation can be added here
    } else {
        show_warning_modal('<div>Please correct the errors in the form!</div>');
    }

})

for (const mode of ['Standard', 'AZURE', 'AWS', 'OCI']) {
    byId('dropdown_' + mode.toLowerCase()).addEventListener('click', function() {
        previousOperatingMode = operatingMode;
        operatingMode = mode;

        if(!switchMode(operatingMode)) {
            operatingMode = previousOperatingMode;
            byId('dropdown_' + operatingMode.toLowerCase()).classList.add('active');
        }
    });
}

byId('importBtn').addEventListener('click', function() {
    try {
        importConfig(JSON.parse(byId('importExportArea').value))
    } catch (error) {
        console.error('Import failed:', error);
        show_warning_modal('<div>That is not a design exported from this calculator, so nothing was imported.</div>');
    }
})

function setPaletteOpen(open) {
    byId('color_palette').classList.toggle('d-none', !open);
    byId('colors_word_close').classList.toggle('d-none', !open);
    byId('colors_word_open').classList.toggle('d-none', open);
    if (!open) { inflightColor = 'NONE'; }
    showColouring();
}

byId('colors_word_open').addEventListener('click', () => setPaletteOpen(true));
byId('colors_word_close').addEventListener('click', () => setPaletteOpen(false));

byId('reset_colors').addEventListener('click', function() {
    // Remove all color properties from the subnet map
    function removeColors(tree) {
        for (let key in tree) {
            if (key === '_color') {
                delete tree[key];
            } else if (typeof tree[key] === 'object' && !key.startsWith('_')) {
                removeColors(tree[key]);
            }
        }
    }

    removeColors(subnetMap);

    // Re-render the table to show the changes
    renderTable(operatingMode);

    // Update browser history
    updateBrowserHistory();

    // Provide feedback
    this.querySelector('span').textContent = 'Reset!';
    setTimeout(() => {
        this.querySelector('span').textContent = 'Reset';
    }, FEEDBACK_DURATION_MS);
})

byId('btn_import_export').addEventListener('click', function() {
    byId('importExportArea').value = JSON.stringify(exportConfig(false), null, 2)
})

// Toggle additional columns visibility
byId('toggleColumns').addEventListener('click', function() {
    additionalColumnsVisible = !additionalColumnsVisible;

    if (additionalColumnsVisible) {
        // Show additional columns
        document.querySelectorAll('.additional-column').forEach(cell => { cell.style.display = ''; });
        this.innerHTML = '<i class="bi bi-table"></i> Hide Additional Columns';
        infoColumnCount = 9; // 5 original + 4 additional (IP, CIDR, Mask, Type)
        // Add class to body for print styles
        document.body.classList.add('show-additional-columns');
        // Add landscape print style
        if (!byId('landscape-print-style')) {
            document.head.insertAdjacentHTML('beforeend', '<style id="landscape-print-style">@page { size: landscape; }</style>');
        }
    } else {
        // Hide additional columns
        document.querySelectorAll('.additional-column').forEach(cell => { cell.style.display = 'none'; });
        this.innerHTML = '<i class="bi bi-table"></i> Show Additional Columns';
        infoColumnCount = 5; // 5 original columns
        // Remove class from body
        document.body.classList.remove('show-additional-columns');
        // Remove landscape print style
        byId('landscape-print-style')?.remove();
    }

    // Re-render the table to adjust colspan values properly
    renderTable(operatingMode);
})

// Toggle Split/Join columns visibility
let splitJoinVisible = true;
byId('toggleSplitJoin').addEventListener('click', function() {
    splitJoinVisible = !splitJoinVisible;
    // A class on the table also covers rows that are rendered later
    byId('calc').classList.toggle('split-join-hidden', !splitJoinVisible);

    if (splitJoinVisible) {
        // Show Split/Join columns
        byId('splitHeader').parentElement.style.display = '';
        this.innerHTML = '<i class="bi bi-arrows-expand"></i> Hide Split/Join';
    } else {
        // Hide Split/Join columns
        byId('splitHeader').parentElement.style.display = 'none';
        this.innerHTML = '<i class="bi bi-arrows-collapse"></i> Show Split/Join';
    }
})

const tableRows = () => byId('calcbody').querySelectorAll('tr');
const cellText = (row, selector) => row.querySelector(selector).textContent.trim();

// Copy table to clipboard functionality
byId('copyTable').addEventListener('click', function() {
    // Get the parent network information
    let networkInput = byId('network').value;
    let netsize = byId('netsize').value;

    // Check if there's actually a calculated network
    if (!networkInput || !netsize || tableRows().length === 0) {
        show_warning_modal('<div class="alert alert-danger">No network to copy. Please calculate a network first.</div>');
        return;
    }

    let parentNetwork = networkInput + '/' + netsize;
    let parentNetmask = cidr2mask(parseInt(netsize));

    // Calculate range and host count for parent network
    let addressFirst = ip2int(networkInput);
    let addressLast = subnet_last_address(addressFirst, parseInt(netsize));
    let usableFirst = subnet_usable_first(addressFirst, parseInt(netsize), operatingMode);
    let usableLast = subnet_usable_last(addressFirst, parseInt(netsize));
    let parentHosts = 1 + usableLast - usableFirst;
    let parentRange = int2ip(addressFirst) + ' - ' + int2ip(addressLast);
    if (parseInt(netsize) >= 32) {
        parentRange = int2ip(addressFirst);
    }

    // Start building the table data with headers
    let tableData = [];

    // Always include ALL columns in copy
    let headers = ['Network Address', 'IP', 'CIDR', 'Mask', 'Type', 'Range of Addresses', 'Usable IPs', 'Hosts', 'Note'];
    tableData.push(headers.join('\t'));

    // Check if there's only one row and it matches the parent network
    let rows = tableRows();
    let singleRowIsParent = false;

    if (rows.length === 1) {
        let singleSubnet = cellText(rows[0], '.row_address');
        if (singleSubnet === parentNetwork) {
            singleRowIsParent = true;
        }
    }

    // Only add parent network row if it's different from the single subnet
    if (!singleRowIsParent) {
        // Calculate usable IPs for parent
        let parentUsable = int2ip(usableFirst) + ' - ' + int2ip(usableLast);
        if (parseInt(netsize) >= 32) {
            parentUsable = int2ip(usableFirst);
        }

        // Get address type for parent network
        let parentType = addressTypeLabel(networkInput, parseInt(netsize));

        // Always include all columns
        let parentRow = [
            parentNetwork,           // Network Address
            networkInput,            // IP
            '/' + netsize,          // CIDR
            parentNetmask,          // Mask
            parentType,             // Type
            parentRange,            // Range
            parentUsable,           // Usable IPs
            parentHosts.toString(), // Hosts
            'Parent Network'        // Note
        ];
        tableData.push(parentRow.join('\t'));
    }

    // Add all subnet rows
    for (const row of tableRows()) {
        let rowData = [];

        // Get subnet address
        let subnetAddress = cellText(row, '.row_address');
        rowData.push(subnetAddress);

        // Extract IP and CIDR from subnet address if additional columns aren't visible
        let [ip, cidr] = subnetAddress.split('/');

        // Always add ALL columns
        rowData.push(cellText(row, '.row_ip') || ip); // IP
        rowData.push(cellText(row, '.row_cidr') || '/' + cidr); // CIDR
        rowData.push(cellText(row, '.row_mask') || cidr2mask(parseInt(cidr))); // Mask

        // Get type from the row or calculate it
        let typeText = cellText(row, '.row_type');
        if (!typeText) {
            // Calculate if not visible
            typeText = addressTypeLabel(ip, parseInt(cidr));
        }
        rowData.push(typeText); // Type

        rowData.push(cellText(row, '.row_range')); // Range
        rowData.push(cellText(row, '.row_usable')); // Usable IPs
        rowData.push(cellText(row, '.row_hosts')); // Hosts

        // Use existing note, or add "Parent Network" if this is the only row and matches parent
        let note = row.querySelector('.note input').value;
        if (singleRowIsParent && note === '') {
            note = 'Parent Network';
        }
        rowData.push(note);

        tableData.push(rowData.join('\t'));
    }

    copyRows(tableData, this);
})

// Copies tab-separated rows as text and as an HTML table, for Excel and Confluence
async function copyRows(tableData, button) {
    if (!navigator.clipboard) {
        show_warning_modal('<div class="alert alert-warning">Your browser does not support clipboard access. Please use Ctrl+C/Cmd+C to copy.</div>');
        return;
    }
    const text = tableData.join('\n');
    try {
        try {
            await navigator.clipboard.write([new ClipboardItem({
                'text/plain': new Blob([text], { type: 'text/plain' }),
                'text/html': new Blob([generateHtmlTable(tableData)], { type: 'text/html' })
            })]);
        } catch {
            await navigator.clipboard.writeText(text);
        }
    } catch (error) {
        console.error('Failed to copy: ', error);
        show_warning_modal('<div class="alert alert-danger">Failed to copy to clipboard. Please try again.</div>');
        return;
    }

    if (button.dataset.copied) { return; }
    const { innerHTML, className } = button;
    button.dataset.copied = 'true';
    button.innerHTML = '<i class="bi bi-check2"></i> Copied!';
    button.classList.replace('btn-outline-secondary', 'btn-success');
    setTimeout(function() {
        Object.assign(button, { innerHTML, className });
        delete button.dataset.copied;
    }, 2000);
}

// Copy Source and Mirror to clipboard functionality
byId('copySourceAndMirror').addEventListener('click', function() {
    // Get labels and mirror network details from modal inputs
    let sourceLabel = byId('sourceLabel').value.trim() || 'Blue';
    let mirrorLabel = byId('mirrorLabel').value.trim() || 'Green';
    let mirrorBase = byId('mirrorNetwork').value.trim();

    if (!mirrorBase) {
        alert('Please enter a mirror network base address');
        return;
    }

    // Validate IPv4 address format
    if (!IPV4_PATTERN.test(mirrorBase)) {
        alert('Please enter a valid IPv4 address (e.g., 10.200.0.0)');
        return;
    }

    // Get original network info for alignment check
    let originalSize = parseInt(byId('netsize').value);

    // Check that mirror network is properly aligned
    let mirrorInt = ip2int(mirrorBase);
    let maskBits = 32 - originalSize;
    let mirrorAligned = ((mirrorInt >>> maskBits) << maskBits) >>> 0;

    if (mirrorInt !== mirrorAligned) {
        alert('Mirror network must be aligned to /' + originalSize + ' boundary');
        return;
    }

    // Capture current state as source
    let sourceData = captureTableData();

    // Generate mirror data based on source (pass empty string for label to avoid duplication)
    let mirrorData = generateMirrorData(sourceData, mirrorBase, '');

    // Build combined table data with label column
    let tableData = [];

    // Headers with generic Source/Mirror as first column
    let headers = ['Source/Mirror', 'Network Address', 'IP', 'CIDR', 'Mask', 'Type', 'Range of Addresses', 'Usable IPs', 'Hosts', 'Note'];
    tableData.push(headers.join('\t'));

    // Add source parent network
    let sourceParentNetwork = sourceData.network + '/' + sourceData.netsize;
    let sourceParentNetmask = cidr2mask(parseInt(sourceData.netsize));
    let addressFirst = ip2int(sourceData.network);
    let addressLast = subnet_last_address(addressFirst, parseInt(sourceData.netsize));
    let usableFirst = subnet_usable_first(addressFirst, parseInt(sourceData.netsize), operatingMode);
    let usableLast = subnet_usable_last(addressFirst, parseInt(sourceData.netsize));
    let sourceParentHosts = 1 + usableLast - usableFirst;
    let sourceParentRange = int2ip(addressFirst) + ' - ' + int2ip(addressLast);
    if (parseInt(sourceData.netsize) >= 32) {
        sourceParentRange = int2ip(addressFirst);
    }

    let sourceParentUsable = int2ip(usableFirst) + ' - ' + int2ip(usableLast);
    if (parseInt(sourceData.netsize) >= 32) {
        sourceParentUsable = int2ip(usableFirst);
    }

    // Get address type for source parent network
    let sourceParentType = addressTypeLabel(sourceData.network, parseInt(sourceData.netsize));

    // Add source parent row with actual label
    let sourceParentRow = [
        sourceLabel,
        sourceParentNetwork,
        sourceData.network,
        '/' + sourceData.netsize,
        sourceParentNetmask,
        sourceParentType,
        sourceParentRange,
        sourceParentUsable,
        sourceParentHosts.toString(),
        'Parent Network'
    ];
    tableData.push(sourceParentRow.join('\t'));

    // Add all source subnet rows
    sourceData.rows.forEach(function(row) {
        let rowData = [
            sourceLabel,
            row.subnet,
            row.ip,
            row.cidr,
            row.mask,
            row.type,
            row.range,
            row.usable,
            row.hosts,
            row.note
        ];
        tableData.push(rowData.join('\t'));
    });

    // Add mirror data
    // Add mirror parent network
    let mirrorParentNetwork = mirrorData.network + '/' + mirrorData.netsize;
    let mirrorParentNetmask = cidr2mask(parseInt(mirrorData.netsize));
    let mirrorAddressFirst = ip2int(mirrorData.network);
    let mirrorAddressLast = subnet_last_address(mirrorAddressFirst, parseInt(mirrorData.netsize));
    let mirrorUsableFirst = subnet_usable_first(mirrorAddressFirst, parseInt(mirrorData.netsize), operatingMode);
    let mirrorUsableLast = subnet_usable_last(mirrorAddressFirst, parseInt(mirrorData.netsize));
    let mirrorParentHosts = 1 + mirrorUsableLast - mirrorUsableFirst;
    let mirrorParentRange = int2ip(mirrorAddressFirst) + ' - ' + int2ip(mirrorAddressLast);
    if (parseInt(mirrorData.netsize) >= 32) {
        mirrorParentRange = int2ip(mirrorAddressFirst);
    }

    let mirrorParentUsable = int2ip(mirrorUsableFirst) + ' - ' + int2ip(mirrorUsableLast);
    if (parseInt(mirrorData.netsize) >= 32) {
        mirrorParentUsable = int2ip(mirrorUsableFirst);
    }

    // Get address type for mirror parent network
    let mirrorParentType = addressTypeLabel(mirrorData.network, parseInt(mirrorData.netsize));

    // Add mirror parent row with actual label
    let mirrorParentRow = [
        mirrorLabel,
        mirrorParentNetwork,
        mirrorData.network,
        '/' + mirrorData.netsize,
        mirrorParentNetmask,
        mirrorParentType,
        mirrorParentRange,
        mirrorParentUsable,
        mirrorParentHosts.toString(),
        'Parent Network'
    ];
    tableData.push(mirrorParentRow.join('\t'));

    // Add all mirror subnet rows
    mirrorData.rows.forEach(function(row) {
        let rowData = [
            mirrorLabel,
            row.subnet,
            row.ip,
            row.cidr,
            row.mask,
            row.type,
            row.range,
            row.usable,
            row.hosts,
            row.note
        ];
        tableData.push(rowData.join('\t'));
    });

    copyRows(tableData, this);
});

// Reorder lines in auto-allocation textarea
byId('moveLineUp').addEventListener('click', function() {
    const textarea = byId('subnetRequests');
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = textarea.value;

    // Find current line
    const lines = text.split('\n');
    let currentLine = 0;
    let charCount = 0;

    for (let i = 0; i < lines.length; i++) {
        if (charCount + lines[i].length >= start) {
            currentLine = i;
            break;
        }
        charCount += lines[i].length + 1; // +1 for newline
    }

    // Move line up if not first line
    if (currentLine > 0) {
        const temp = lines[currentLine];
        lines[currentLine] = lines[currentLine - 1];
        lines[currentLine - 1] = temp;

        textarea.value = lines.join('\n');

        // Restore cursor position (moved up one line)
        const newPos = Math.max(0, start - lines[currentLine].length - 1);
        textarea.setSelectionRange(newPos, newPos);
        textarea.focus();
    }
});

byId('moveLineDown').addEventListener('click', function() {
    const textarea = byId('subnetRequests');
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = textarea.value;

    // Find current line
    const lines = text.split('\n');
    let currentLine = 0;
    let charCount = 0;

    for (let i = 0; i < lines.length; i++) {
        if (charCount + lines[i].length >= start) {
            currentLine = i;
            break;
        }
        charCount += lines[i].length + 1; // +1 for newline
    }

    // Move line down if not last line
    if (currentLine < lines.length - 1) {
        const temp = lines[currentLine];
        lines[currentLine] = lines[currentLine + 1];
        lines[currentLine + 1] = temp;

        textarea.value = lines.join('\n');

        // Restore cursor position (moved down one line)
        const newPos = Math.min(text.length, start + lines[currentLine].length + 1);
        textarea.setSelectionRange(newPos, newPos);
        textarea.focus();
    }
});

// Generate Mirror functionality
byId('generateMirror').addEventListener('click', function() {
    // Check if there's a network to mirror
    if (tableRows().length === 0) {
        show_warning_modal('<div class="alert alert-danger">No network to mirror. Please calculate a network first.</div>');
        return;
    }

    // The mirror copies the table, so put back any address or size that was typed without pressing Go
    const [networkInput, netsize] = Object.keys(subnetMap)[0].split('/');
    byId('network').value = networkInput;
    byId('netsize').value = netsize;
    validateForm();

    // Display source network info in modal
    byId('sourceNetworkDisplay').textContent = networkInput + '/' + netsize;

    // Pre-fill the modal with a suggested mirror network
    byId('mirrorNetwork').value = suggestMirrorNetwork(networkInput, parseInt(netsize));

    openDialog('mirrorModal');
    // Check the suggestion as if it had been typed
    byId('mirrorNetwork').dispatchEvent(new Event('input'));
});

// Confirm mirror generation
byId('confirmMirror').addEventListener('click', function() {
    let mirrorBase = byId('mirrorNetwork').value.trim();

    if (!mirrorBase) {
        alert('Please enter a mirror network base address');
        return;
    }

    // Validate IPv4 address format
    if (!IPV4_PATTERN.test(mirrorBase)) {
        alert('Please enter a valid IPv4 address (e.g., 10.200.0.0)');
        return;
    }

    // Get original network info
    let originalNetwork = byId('network').value;
    let originalSize = parseInt(byId('netsize').value);

    // Check that mirror network has same size available
    let mirrorInt = ip2int(mirrorBase);
    let originalInt = ip2int(originalNetwork);

    // Calculate if they're in the same size range
    let maskBits = 32 - originalSize;
    let mirrorAligned = ((mirrorInt >>> maskBits) << maskBits) >>> 0;

    if (mirrorInt !== mirrorAligned) {
        alert('Mirror network must be aligned to /' + originalSize + ' boundary');
        return;
    }

    // Close the modal
    closeDialog('mirrorModal');

    // Generate the mirror allocation
    generateMirrorAllocation(mirrorBase, originalSize);
});

// Function to generate mirror data from source data
function generateMirrorData(sourceData, mirrorBase, mirrorLabel) {
    let mirrorData = {
        network: mirrorBase,
        netsize: sourceData.netsize,
        rows: []
    };

    // Calculate mirror subnets based on source
    let sourceBaseInt = ip2int(sourceData.network);
    let mirrorBaseInt = ip2int(mirrorBase);

    sourceData.rows.forEach(function(sourceRow) {
        let [sourceIp, sourceCidr] = sourceRow.subnet.split('/');
        let sourceInt = ip2int(sourceIp);
        let offset = sourceInt - sourceBaseInt;
        let mirrorInt = mirrorBaseInt + offset;
        let mirrorIp = int2ip(mirrorInt);

        // Calculate all the subnet details for the mirror
        let cidr = parseInt(sourceCidr);
        let addressLast = subnet_last_address(mirrorInt, cidr);
        let usableFirst = subnet_usable_first(mirrorInt, cidr, operatingMode);
        let usableLast = subnet_usable_last(mirrorInt, cidr);
        let hosts = 1 + usableLast - usableFirst;

        let range = int2ip(mirrorInt) + ' - ' + int2ip(addressLast);
        if (cidr >= 32) {
            range = int2ip(mirrorInt);
        }

        let usable = int2ip(usableFirst) + ' - ' + int2ip(usableLast);
        if (cidr >= 32) {
            usable = int2ip(usableFirst);
        }

        // Determine type
        let type = addressTypeLabel(mirrorIp, cidr);

        mirrorData.rows.push({
            subnet: mirrorIp + '/' + cidr,
            ip: mirrorIp,
            cidr: '/' + cidr,
            mask: cidr2mask(cidr),
            type: type,
            range: range,
            usable: usable,
            hosts: hosts.toString(),
            note: sourceRow.note + (mirrorLabel ? ' (' + mirrorLabel + ')' : '')
        });
    });

    return mirrorData;
}

// Function to capture table data for later use
function captureTableData() {
    let data = {
        network: byId('network').value,
        netsize: byId('netsize').value,
        rows: []
    };

    for (const row of tableRows()) {
        let subnetAddress = cellText(row, '.row_address');
        if (subnetAddress) {
            data.rows.push({
                subnet: subnetAddress,
                ip: cellText(row, '.row_ip'),
                cidr: cellText(row, '.row_cidr'),
                mask: cellText(row, '.row_mask'),
                type: cellText(row, '.row_type'),
                range: cellText(row, '.row_range'),
                usable: cellText(row, '.row_usable'),
                hosts: cellText(row, '.row_hosts'),
                note: row.querySelector('.note input').value
            });
        }
    }

    return data;
}

// Moves the whole design to the mirror network. Notes and colors stay as they are.
function generateMirrorAllocation(mirrorBase, netSize) {
    byId('network').value = mirrorBase;
    byId('netsize').value = netSize;
    subnetMap = changeBaseNetwork(mirrorBase + '/' + netSize);
    renderTable(operatingMode);
    updateBrowserHistory();
}

// Suggests a network of the same size that is aligned, does not overlap the source and has the same
// address type. Returns '' when there is none, as for 10.0.0.0/8.
function suggestMirrorNetwork(network, netSize) {
    const source = ip2int(network);
    const size = subnet_addresses(netSize);
    const type = getAddressType(network, netSize);
    const hundredOctetsOn = ip2int(get_network(int2ip(source + 100 * 2 ** 16), netSize));
    for (const candidate of [hundredOctetsOn, source + size, source - size]) {
        const inRange = candidate >= 0 && candidate + size <= 2 ** 32;
        if (inRange && candidate !== source && getAddressType(int2ip(candidate), netSize) === type) {
            return int2ip(candidate);
        }
    }
    return '';
}

// Keyboard navigation for notes field
onMatching(byId('calcbody'), 'keydown', '.note input', function(e) {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown' && e.key !== 'Tab') { return; }
    e.preventDefault();
    const row = this.closest('tr');
    const next = e.key === 'ArrowUp' ? row.previousElementSibling : row.nextElementSibling;
    const nextInput = next?.querySelector('.note input');
    if (nextInput) {
        nextInput.focus();
        // Select all text in the input for easy replacement
        nextInput.select();
    }
})

function reset() {

    set_usable_ips_title(operatingMode);

    let cidrInput = byId('network').value + '/' + byId('netsize').value
    let rootNetwork = get_network(byId('network').value, byId('netsize').value)
    let rootCidr = rootNetwork + '/' + byId('netsize').value
    if (cidrInput !== rootCidr) {
        show_warning_modal('<div>Your network input is not on a network boundary for this network size. It has been automatically changed:</div><div class="font-monospace pt-2">' + byId('network').value + ' -> ' + rootNetwork + '</div>')
        byId('network').value = rootNetwork
        cidrInput = byId('network').value + '/' + byId('netsize').value
    }
    if (Object.keys(subnetMap).length > 0) {
        // This page already has data imported, so lets see if we can just change the range
        if (isMatchingSize(Object.keys(subnetMap)[0], cidrInput)) {
            subnetMap = changeBaseNetwork(cidrInput)
        } else {
            // This is a page with existing data of a different subnet size, so make it blank
            // Could be an opportunity here to do the following:
            //   - Prompt the user to confirm they want to clear the existing data
            //   - Resize the existing data anyway by making the existing network a subnetwork of their new input (if it
            //     is a larger network), or by just trimming the network to the new size (if it is a smaller network),
            //     or even resizing all of the containing networks by change in size of the base network. For example a
            //     base network going from /16 -> /18 would be all containing networks would be resized smaller (/+2),
            //     or bigger (/-2) if going from /18 -> /16.
            subnetMap = {}
            subnetMap[rootCidr] = {}
        }
    } else {
        // This is a fresh page load with no existing data
        subnetMap[rootCidr] = {}
    }
    maxNetSize = parseInt(byId('netsize').value)
    renderTable(operatingMode);
}

function changeBaseNetwork(newBaseNetwork) {
    // Minifiy it, to make all the keys in the subnetMap relative to their original base network
    // Then expand it, but with the new CIDR as the base network, effectively converting from old to new.
    let miniSubnetMap = {}
    minifySubnetMap(miniSubnetMap, subnetMap, Object.keys(subnetMap)[0])
    let newSubnetMap = {}
    expandSubnetMap(newSubnetMap, miniSubnetMap, newBaseNetwork)
    return newSubnetMap
}

function isMatchingSize(subnet1, subnet2) {
    return subnet1.split('/')[1] === subnet2.split('/')[1];
}

onMatching(byId('calcbody'), 'click', 'td.split,td.join', function(event) {
    // HTML DOM Data elements! Yay! See the `data-*` attributes of the HTML tags
    mutate_subnet_map(this.dataset.mutateVerb, this.dataset.subnet, '')
    renderTable(operatingMode);

    // Update browser history after split/join operation
    updateBrowserHistory();
})

onMatching(byId('calcbody'), 'input', 'td.note input', function() {
    forgetRow(this.closest('tr'))
})

onMatching(byId('calcbody'), 'keyup', 'td.note input', function(event) {
    // HTML DOM Data elements! Yay! See the `data-*` attributes of the HTML tags
    let delay = FEEDBACK_DURATION_MS;
    clearTimeout(noteTimeout);
    noteTimeout = setTimeout(function(element) {
        mutate_subnet_map('note', element.dataset.subnet, '', element.value)
        updateBrowserHistory();
    }, delay, this);
})

onMatching(byId('calcbody'), 'focusout', 'td.note input', function(event) {
    // HTML DOM Data elements! Yay! See the `data-*` attributes of the HTML tags
    clearTimeout(noteTimeout);
    mutate_subnet_map('note', this.dataset.subnet, '', this.value)
    updateBrowserHistory();
})


// Rendering walks the tree once, then changes only the rows that differ from the previous render.
// Code that edits a row in place (note typing, color clicks) must call forgetRow() on it, so that the
// next render rebuilds the row from subnetMap.
function renderTable(operatingMode) {
    // TODO: Validation Code
    const tbody = document.getElementById('calcbody');
    const { rows, maxDepth } = collectRows(subnetMap);
    const notesWidth = notesWidthFor(maxDepth);
    focusedSubnetRow = null;

    const previous = new Map();
    for (const tr of tbody.children) {
        if (tr.subnetRow) { previous.set(tr.subnetRow.cidr, tr); }
    }

    let reusable = 0;
    for (const row of rows) {
        row.colspan = infoColumnCount + maxDepth - row.depth;
        row.notesWidth = notesWidth;
        row.signature = JSON.stringify([row.note, row.color, operatingMode, additionalColumnsVisible, row.joins.map(join => join.cidr)]);
        const tr = previous.get(row.cidr);
        if (tr && tr.subnetRow.signature === row.signature) {
            row.tr = tr;
            reusable++;
        }
    }

    if (reusable * 2 < rows.length) {
        // Mostly new rows, so one parse of the whole body is cheapest
        tbody.innerHTML = rows.map(row => rowHtml(row, operatingMode)).join('');
        rows.forEach((row, i) => rememberRow(tbody.children[i], row));
    } else {
        const kept = new Set(rows.map(row => row.tr));
        for (const tr of [...tbody.children]) {
            if (!kept.has(tr)) { tr.remove(); }
        }
        let cursor = tbody.firstElementChild;
        for (const row of rows) {
            if (row.tr) {
                patchRow(row.tr, row);
            } else {
                const holder = document.createElement('tbody');
                holder.innerHTML = rowHtml(row, operatingMode);
                row.tr = holder.firstElementChild;
                rememberRow(row.tr, row);
            }
            if (row.tr === cursor) {
                cursor = cursor.nextElementSibling;
            } else {
                tbody.insertBefore(row.tr, cursor);
            }
        }
    }
    updatePrintAttributes();
}

function rememberRow(tr, row) {
    tr.subnetRow = {
        cidr: row.cidr,
        signature: row.signature,
        colspan: row.colspan,
        notesWidth: row.notesWidth,
        joinSpans: row.joins.map(join => join.leafCount),
    };
}

function forgetRow(tr) {
    tr.subnetRow = null;
}

// A kept row can still need new spans, because they depend on the rest of the tree
function patchRow(tr, row) {
    const known = tr.subnetRow;
    if (known.colspan !== row.colspan) {
        tr.querySelector('td.split').colSpan = row.colspan;
        known.colspan = row.colspan;
    }
    if (known.notesWidth !== row.notesWidth) {
        tr.querySelector('td.note').style.width = row.notesWidth;
        known.notesWidth = row.notesWidth;
    }
    if (row.joins.some((join, i) => join.leafCount !== known.joinSpans[i])) {
        const cells = tr.querySelectorAll('td.join');
        row.joins.forEach((join, i) => { cells[i].rowSpan = join.leafCount; });
        known.joinSpans = row.joins.map(join => join.leafCount);
    }
}

// Lists the unsplit subnets in table order. A row holds a Join cell for every ancestor that starts at
// the same address, nearest first, because that ancestor's cell begins at this row and spans down.
function collectRows(subnetTree) {
    const rows = [];
    const ancestors = [];
    let maxDepth = 0;
    const walk = (tree, depth) => {
        for (const cidr in tree) {
            if (cidr.startsWith('_')) { continue; }
            if (depth + 1 > maxDepth) { maxDepth = depth + 1; }
            const node = tree[cidr];
            const [network, size] = cidr.split('/');
            if (has_network_sub_keys(node)) {
                const ancestor = { cidr, network, size, leafCount: 0 };
                const firstRow = rows.length;
                ancestors.push(ancestor);
                walk(node, depth + 1);
                ancestors.pop();
                ancestor.leafCount = rows.length - firstRow;
            } else {
                const netSize = parseInt(size);
                const joins = [];
                if (netSize > maxNetSize) {
                    for (let i = ancestors.length - 1; i >= 0 && ancestors[i].network === network; i--) {
                        joins.push(ancestors[i]);
                    }
                }
                rows.push({ cidr, network, netSize, depth, joins, note: node['_note'] || '', color: safeColor(node['_color'] || '') });
            }
        }
    };
    walk(subnetTree, 0);
    return { rows, maxDepth };
}

function notesWidthFor(maxDepth) {
    if (maxDepth > 20) { return '10%'; }
    if (maxDepth > 15) { return '15%'; }
    if (maxDepth > 10) { return '20%'; }
    if (maxDepth > 5) { return '25%'; }
    return '30%';
}

function updatePrintAttributes() {
    // Set the network title for printing
    const network = document.getElementById('network').value;
    const netsize = document.getElementById('netsize').value;
    const setBodyAttribute = (name, value) => {
        if (document.body.getAttribute(name) !== value) { document.body.setAttribute(name, value); }
    };
    if (network && netsize) {
        setBodyAttribute('data-print-title', `${network}/${netsize}`);
    }

    // Set the current URL for printing
    setBodyAttribute('data-print-url', window.location.href);

    // Add print footer element after the table if it doesn't exist
    let footer = document.querySelector('.print-footer');
    if (!footer) {
        footer = document.createElement('div');
        footer.className = 'print-footer';
        document.getElementById('calc').after(footer);
    }
    const footerText = `URL: ${window.location.href}`;
    if (footer.textContent !== footerText) { footer.textContent = footerText; }
}

function rowHtml({ network, netSize, colspan, note, notesWidth, color, joins }, operatingMode) {
    let addressFirst = ip2int(network)
    let addressLast = subnet_last_address(addressFirst, netSize)
    let usableFirst = subnet_usable_first(addressFirst, netSize, operatingMode)
    let usableLast = subnet_usable_last(addressFirst, netSize)
    let hostCount = 1 + usableLast - usableFirst

    // Determine address type for Type column
    let addressType = getAddressType(network, netSize);
    let addressTypeDisplay = addressTypeLabel(network, netSize);
    let rowClass = addressType === 'public' ? '' : ' class="' + addressType + '-row"';

    let styleTag = ''
    if (color !== '') {
        styleTag = ' style="background-color: ' + color + '" title="Colour: ' + escapeHtml(colourName(color)) + '"'
    }

    let rangeCol, usableCol;
    if (netSize < 32) {
        rangeCol = int2ip(addressFirst) + ' - ' + int2ip(addressLast);
        usableCol = int2ip(usableFirst) + ' - ' + int2ip(usableLast);
    } else {
        rangeCol = int2ip(addressFirst);
        usableCol = int2ip(usableFirst);
    }
    // network and note can come from a share link or import, so they are escaped before reaching the HTML
    network = escapeHtml(network)
    let rowId = 'row_' + network.replace('.', '-') + '_' + netSize
    let rowCIDR = network + '/' + netSize
    let subnetMask = cidr2mask(netSize)
    let additionalDisplay = additionalColumnsVisible ? '' : ' style="display: none;"'
    let newRow =
        '<tr id="' + rowId + '"' + styleTag + rowClass + '  aria-label="' + rowCIDR + '">' +
        '<td data-subnet="' + rowCIDR + '" aria-labelledby="' + rowId + ' subnetHeader" class="row_address"><a href="https://cidr.xyz/#' + encodeURIComponent(rowCIDR) + '" target="_blank" class="text-decoration-underline" data-tooltip="Look up on cidr.xyz">' + rowCIDR + '</a></td>' +
        '<td data-subnet="' + rowCIDR + '" aria-labelledby="' + rowId + ' ipHeader" class="row_ip additional-column"' + additionalDisplay + '>' + network + '</td>' +
        '<td data-subnet="' + rowCIDR + '" aria-labelledby="' + rowId + ' cidrHeader" class="row_cidr additional-column"' + additionalDisplay + '>/' + netSize + '</td>' +
        '<td data-subnet="' + rowCIDR + '" aria-labelledby="' + rowId + ' maskHeader" class="row_mask additional-column"' + additionalDisplay + '>' + subnetMask + '</td>' +
        '<td data-subnet="' + rowCIDR + '" aria-labelledby="' + rowId + ' typeHeader" class="row_type additional-column"' + additionalDisplay + '>' + addressTypeDisplay + '</td>' +
        '<td data-subnet="' + rowCIDR + '" aria-labelledby="' + rowId + ' rangeHeader" class="row_range">' + rangeCol + '</td>' +
        '<td data-subnet="' + rowCIDR + '" aria-labelledby="' + rowId + ' useableHeader" class="row_usable">' + usableCol + '</td>' +
        '<td data-subnet="' + rowCIDR + '" aria-labelledby="' + rowId + ' hostsHeader" class="row_hosts">' + hostCount + '</td>' +
        '<td class="note" style="width:' + notesWidth + '"><label><input aria-labelledby="' + rowId + ' noteHeader" type="text" class="form-control shadow-none p-0" data-subnet="' + rowCIDR + '" value="' + escapeHtml(String(note)) + '"></label></td>' +
        '<td data-subnet="' + rowCIDR + '" aria-labelledby="' + rowId + ' splitHeader" rowspan="1" colspan="' + colspan + '" class="split rotate" data-mutate-verb="split"><span>/' + netSize + '</span></td>'
    for (const join of joins) {
        const joinCIDR = escapeHtml(join.cidr)
        newRow += '<td aria-label="' + joinCIDR + ' Join" rowspan="' + join.leafCount + '" colspan="1" class="join rotate" data-subnet="' + joinCIDR + '" data-mutate-verb="join"><span>/' + escapeHtml(join.size) + '</span></td>'
    }
    return newRow + '</tr>';
}


// Helper Functions
function ip2int(ip) {
    return ip.split('.').reduce(function(ipInt, octet) { return (ipInt<<8) + parseInt(octet, 10)}, 0) >>> 0;
}

function int2ip (ipInt) {
    return ((ipInt>>>24) + '.' + (ipInt>>16 & 255) + '.' + (ipInt>>8 & 255) + '.' + (ipInt & 255));
}

function cidr2mask(cidr) {
    let mask = 0xFFFFFFFF << (32 - cidr);
    return int2ip(mask >>> 0);
}

const SPECIAL_RANGES = [
    ['rfc1918', '10.0.0.0/8'],
    ['rfc1918', '172.16.0.0/12'],
    ['rfc1918', '192.168.0.0/16'],
    ['rfc6598', '100.64.0.0/10'],
    ['rfc2544', '198.18.0.0/15'],
].map(([type, cidr]) => {
    const [ip, size] = cidr.split('/');
    return { type, first: ip2int(ip), last: subnet_last_address(ip2int(ip), +size) };
});

// Get the address type of a whole subnet, used for the row's CSS class. A subnet that is only partly
// inside a special range, such as 10.0.0.0/7, is 'mixed'.
function getAddressType(ip, netSize = 32) {
    const first = ip2int(ip);
    const last = subnet_last_address(first, netSize);
    for (const range of SPECIAL_RANGES) {
        if (first >= range.first && last <= range.last) return range.type;
        if (first <= range.last && last >= range.first) return 'mixed';
    }
    return 'public';
}

const ADDRESS_TYPE_LABELS = { rfc1918: 'RFC1918', rfc6598: 'RFC6598', rfc2544: 'RFC2544', mixed: 'Mixed', public: 'Public' };

// Get the address type as shown in the Type column and in copied tables
function addressTypeLabel(ip, netSize) {
    return ADDRESS_TYPE_LABELS[getAddressType(ip, netSize)];
}

function toBase36(num) {
    return num.toString(36);
}

function fromBase36(str) {
    return parseInt(str, 36);
}

/**
 * Coordinate System for Subnet Representation
 *
 * This system aims to represent subnets efficiently within a larger network space.
 * The goal is to produce the shortest possible string representation for subnets,
 * which is particularly effective when dealing with hierarchical network designs.
 *
 * Key concept:
 * - We represent a subnet by its ordinal position within a larger network,
 *   along with its mask size.
 * - This approach is most efficient when subnets are relatively close together
 *   in the address space and of similar sizes.
 *
 * Benefits:
 * 1. Compact representation: Often results in very short strings (e.g., "7k").
 * 2. Hierarchical: Naturally represents subnet hierarchy.
 * 3. Efficient for common cases: Works best for typical network designs where
 *    subnets are grouped and of similar sizes.
 *
 * Trade-offs:
 * - Less efficient for representing widely dispersed or highly varied subnet sizes.
 * - Requires knowledge of the base network to interpret.
 *
 * Extreme Example... Representing the value 192.168.200.210/31 within the base
 * network of 192.168.200.192/27. These are arbitrary but long subnets to represent
 * as a string.
 * - Normal Way - '192.168.200.210/31'
 * - Nth Position Way - '9v'
 *   - '9' represents the 9th /31 subnet within the /27
 *   - 'v' represents the /31 mask size converted to Base 36 (31 -> 'v')
 */

/**
 * Converts a specific subnet to its Nth position representation within a base network.
 *
 * @param {string} baseNetwork - The larger network containing the subnet (e.g., "10.0.0.0/16")
 * @param {string} specificSubnet - The subnet to be represented (e.g., "10.0.112.0/20")
 * @returns {string} A compact string representing the subnet's position and size (e.g., "7k")
 */
function getNthSubnet(baseNetwork, specificSubnet) {
    const [baseIp, baseMask] = baseNetwork.split('/');
    const [specificIp, specificMask] = specificSubnet.split('/');

    const baseInt = ip2int(baseIp);
    const specificInt = ip2int(specificIp);

    const baseSize = 32 - parseInt(baseMask, 10);
    const specificSize = 32 - parseInt(specificMask, 10);

    const offset = specificInt - baseInt;
    const nthSubnet = offset >>> specificSize;

    return `${nthSubnet}${toBase36(parseInt(specificMask, 10))}`;
}


/**
 * Reconstructs a subnet from its Nth position representation within a base network.
 *
 * @param {string} baseNetwork - The larger network containing the subnet (e.g., "10.0.0.0/16")
 * @param {string} nthString - The compact representation of the subnet (e.g., "7k")
 * @returns {string} The full subnet representation (e.g., "10.0.112.0/20")
 */
// Takes 10.0.0.0/16 and '7k' and returns 10.0.96.0/20
// '10.0.96.0/20' being the 7th /20 (base36 'k' is 20 int) within the /16.
function getSubnetFromNth(baseNetwork, nthString) {
    const [baseIp, baseMask] = baseNetwork.split('/');
    const baseInt = ip2int(baseIp);

    const size = fromBase36(nthString.slice(-1));
    const nth = parseInt(nthString.slice(0, -1), 10);

    const innerSizeInt = 32 - size;
    const subnetInt = baseInt + (nth << innerSizeInt);

    return `${int2ip(subnetInt)}/${size}`;
}

function subnet_last_address(subnet, netSize) {
    return subnet + subnet_addresses(netSize) - 1;
}

function subnet_addresses(netSize) {
    return 2**(32-netSize);
}

function subnet_usable_first(network, netSize, operatingMode) {
    if (netSize < 31) {
        // https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html
        // AWS reserves 3 additional IPs
        // https://learn.microsoft.com/en-us/azure/virtual-network/virtual-networks-faq#are-there-any-restrictions-on-using-ip-addresses-within-these-subnets
        // Azure reserves 3 additional IPs
        // https://docs.oracle.com/en-us/iaas/Content/Network/Concepts/overview.htm#Reserved__reserved_subnet
        // OCI reserves 2 additional IPs
        switch (operatingMode) {
            case 'AWS':
            case 'AZURE':
                return network + 4;
            case 'OCI':
                return network + 2;
            default:
                return network + 1;
        }
    } else {
        return network;
    }
}

function subnet_usable_last(network, netSize) {
    let last_address = subnet_last_address(network, netSize);
    if (netSize < 31) {
        return last_address - 1;
    } else {
        return last_address;
    }
}

function has_network_sub_keys(dict) {
    let allKeys = Object.keys(dict)
    // Maybe an efficient way to do this with a Lambda?
    for (let i in allKeys) {
        if (!allKeys[i].startsWith('_') && allKeys[i] !== 'n' && allKeys[i] !== 'c') {
            return true
        }
    }
    return false
}

function get_network_children(network, subnetTree) {
    // TODO: This might be able to be optimized. Ultimately it needs to count the number of keys underneath
    // the current key are unsplit networks (IE rows in the table, IE keys with a value of {}).
    let subnetList = []
    for (let mapKey in subnetTree) {
        if (mapKey.startsWith('_')) { continue; }
        if (has_network_sub_keys(subnetTree[mapKey])) {
            subnetList.push.apply(subnetList, get_network_children(network, subnetTree[mapKey]))
        } else {
            subnetList.push(mapKey)
        }
    }
    return subnetList
}

// The note or color for a joined subnet. Blank rows have no say, so one colored half keeps its color.
// Different values cancel out, because choosing between them would be a guess.
function get_consolidated_property(subnetTree, property) {
    const values = new Set(get_property_values(subnetTree, property).filter(value => value !== ''))
    return values.size === 1 ? [...values][0] : ''
}

function get_property_values(subnetTree, property) {
    let propValues = []
    for (let mapKey in subnetTree) {
        if (has_network_sub_keys(subnetTree[mapKey])) {
            propValues.push.apply(propValues, get_property_values(subnetTree[mapKey], property))
        } else {
            // The "else" above is a bit different because it will start tracking values for subnets which are
            // in the hierarchy, but not displayed. Those are always blank so it messes up the value list
            propValues.push(subnetTree[mapKey][property] || '')
        }
    }
    return propValues
}

function get_network(networkInput, netSize) {
    let ipInt = ip2int(networkInput)
    netSize = parseInt(netSize)
    for (let i=31-netSize; i>=0; i--) {
        ipInt &= ~ 1<<i;
    }
    return int2ip(ipInt);
}

function split_network(networkInput, netSize) {
    let subnets = [networkInput + '/' + (netSize + 1)]
    let newSubnet = ip2int(networkInput) + 2**(32-netSize-1);
    subnets.push(int2ip(newSubnet) + '/' + (netSize + 1))
    return subnets;
}

// The object that directly holds `network` as a key, found by following the subnets that contain it
function find_parent_tree(network, subnetTree) {
    const [ip, size] = network.split('/')
    const target = ip2int(ip)
    while (!Object.hasOwn(subnetTree, network)) {
        let next = null
        for (const key in subnetTree) {
            if (key.startsWith('_')) { continue; }
            const [keyIp, keySize] = key.split('/')
            const start = ip2int(keyIp)
            if (+keySize < +size && target >= start && target <= subnet_last_address(start, +keySize)) {
                next = subnetTree[key]
                break
            }
        }
        if (next === null) { return null }
        subnetTree = next
    }
    return subnetTree
}

function mutate_subnet_map(verb, network, subnetTree, propValue = '') {
    if (subnetTree === '') { subnetTree = find_parent_tree(network, subnetMap) }
    if (subnetTree === null || !Object.hasOwn(subnetTree, network)) { return }
    const mapKey = network
    let netSplit = mapKey.split('/')
    let netSize = parseInt(netSplit[1])
    if (verb === 'split') {
        if (netSize < minSubnetSizes[operatingMode]) {
            let new_networks = split_network(netSplit[0], netSize)
            // Could maybe optimize this for readability with some null coalescing
            subnetTree[mapKey][new_networks[0]] = {}
            subnetTree[mapKey][new_networks[1]] = {}
            // Options:
            //   [ Selected ] Copy note to both children and delete parent note
            //   [ Possible ] Blank out the new and old subnet notes
            for (const prop of ['_note', '_color']) {
                if (subnetTree[mapKey].hasOwnProperty(prop)) {
                    subnetTree[mapKey][new_networks[0]][prop] = subnetTree[mapKey][prop]
                    subnetTree[mapKey][new_networks[1]][prop] = subnetTree[mapKey][prop]
                }
                delete subnetTree[mapKey][prop]
            }
        } else {
            switch (operatingMode) {
                case 'AWS':
                    var modal_error_message = 'The minimum IPv4 subnet size for AWS is /' + minSubnetSizes[operatingMode] + '.<br/><br/>More Information:<br/><a href="https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html#subnet-sizing-ipv4" target="_blank" rel="noopener noreferrer">Amazon Virtual Private Cloud > User Guide > Subnet CIDR Blocks > Subnet Sizing for IPv4</a>'
                    break;
                case 'AZURE':
                    var modal_error_message = 'The minimum IPv4 subnet size for Azure is /' + minSubnetSizes[operatingMode] + '.<br/><br/>More Information:<br/><a href="https://learn.microsoft.com/en-us/azure/virtual-network/virtual-networks-faq#how-small-and-how-large-can-virtual-networks-and-subnets-be" target="_blank" rel="noopener noreferrer">Azure Virtual Network FAQ > How small and how large can virtual networks and subnets be?</a>'
                    break;
                case 'OCI':
                    var modal_error_message = 'The minimum IPv4 subnet size for OCI is /' + minSubnetSizes[operatingMode] + '.<br/><br/>More Information:<br/><a href="https://docs.oracle.com/en-us/iaas/Content/Network/Concepts/overview.htm#Reserved__reserved_subnet" target="_blank" rel="noopener noreferrer">Infrastructure Services>Networking>Networking Overview>Three IP Addresses in Each Subnet</a>'
                    break;
                default:
                    var modal_error_message = 'The minimum size for an IPv4 subnet is /' + minSubnetSizes[operatingMode] + '.<br/><br/>More Information:<br/><a href="https://en.wikipedia.org/wiki/Classless_Inter-Domain_Routing" target="_blank" rel="noopener noreferrer">Wikipedia - Classless Inter-Domain Routing</a>'
                    break;
            }
            show_warning_modal('<div>' + modal_error_message + '</div>')
        }
    } else if (verb === 'join') {
        // Options:
        //   [ Selected ] Keep the note if every note is the same or blank, blank it out if they differ. Most intuitive
        //   [ Possible ] Lose note data for all deleted subnets.
        //   [ Possible ] Keep note from first subnet in the join scope. Reasonable but I think rarely will the note be kept by the user
        //   [ Possible ] Concatenate all notes. Ugly and won't really be useful for more than two subnets being joined
        subnetTree[mapKey] = {
            '_note': get_consolidated_property(subnetTree[mapKey], '_note'),
            '_color': get_consolidated_property(subnetTree[mapKey], '_color')
        }
    } else if (verb === 'note' || verb === 'color') {
        if (propValue === '') {
            delete subnetTree[mapKey]['_' + verb]
        } else {
            subnetTree[mapKey]['_' + verb] = propValue
        }
    } else {
        // How did you get here?
    }
}

function switchMode(operatingMode) {

    let isSwitched = true;

    if (subnetMap !== null) {
        if (validateSubnetSizes(subnetMap, minSubnetSizes[operatingMode])) {

            renderTable(operatingMode);
            set_usable_ips_title(operatingMode);

            byId('netsize').setAttribute('pattern', netsizePatterns[operatingMode]);
            byId('input_form').classList.remove('was-validated');

            // Remove active class from all buttons if needed
            for (const mode of Object.keys(minSubnetSizes)) {
                byId('dropdown_' + mode.toLowerCase()).classList.toggle('active', mode === operatingMode);
            }
            isSwitched = true;
        } else {
            switch (operatingMode) {
                case 'AWS':
                    var modal_error_message = 'One or more subnets are smaller than the minimum allowed for AWS.<br/>The smallest size allowed is /' + minSubnetSizes[operatingMode] + '.<br/>See: <a href="https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html#subnet-sizing-ipv4" target="_blank" rel="noopener noreferrer">Amazon Virtual Private Cloud > User Guide > Subnet CIDR Blocks > Subnet Sizing for IPv4</a>'
                    break;
                case 'AZURE':
                    var modal_error_message = 'One or more subnets are smaller than the minimum allowed for Azure.<br/>The smallest size allowed is /' + minSubnetSizes[operatingMode] + '.<br/>See: <a href="https://learn.microsoft.com/en-us/azure/virtual-network/virtual-networks-faq#how-small-and-how-large-can-virtual-networks-and-subnets-be" target="_blank" rel="noopener noreferrer">Azure Virtual Network FAQ > How small and how large can virtual networks and subnets be?</a>'
                    break;
                case 'OCI':
                    var modal_error_message = 'One or more subnets are smaller than the minimum allowed for OCI.<br/>The smallest size allowed is /' + minSubnetSizes[operatingMode] + '.<br/>See: <a href="https://docs.oracle.com/en-us/iaas/Content/Network/Concepts/overview.htm#Reserved__reserved_subnet" target="_blank" rel="noopener noreferrer">Infrastructure Services>Networking>Networking Overview>Three IP Addresses in Each Subnet</a>'
                    break;
                default:
                    var validate_error_message = 'Unknown Error'
                    break;
            }
            show_warning_modal('<div>' + modal_error_message + '</div>');
            isSwitched = false;
        }
    } else {
        //unlikely to get here.
        reset();
    }

    return isSwitched;


}

function validateSubnetSizes(subnetMap, minSubnetSize) {
    let isValid = true;
    const validate = (subnetTree) => {
        for (let key in subnetTree) {
            if (key.startsWith('_')) continue; // Skip special keys
            let [_, size] = key.split('/');
            if (parseInt(size) > minSubnetSize) {
                isValid = false;
                return; // Early exit if any subnet is invalid
            }
            if (typeof subnetTree[key] === 'object') {
                validate(subnetTree[key]); // Recursively validate subnets
            }
        }
    };
    validate(subnetMap);
    return isValid;
}


function set_usable_ips_title(operatingMode) {
    switch (operatingMode) {
        case 'AWS':
            byId('useableHeader').innerHTML = 'Usable IPs (<a href="https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html#subnet-sizing-ipv4" target="_blank" rel="noopener noreferrer" class="cloud-mode-link" data-tooltip="AWS reserves 5 addresses in each subnet for platform use. Click to navigate to the AWS documentation.">AWS</a>)'
            break;
        case 'AZURE':
            byId('useableHeader').innerHTML = 'Usable IPs (<a href="https://learn.microsoft.com/en-us/azure/virtual-network/virtual-networks-faq#are-there-any-restrictions-on-using-ip-addresses-within-these-subnets" target="_blank" rel="noopener noreferrer" class="cloud-mode-link" data-tooltip="Azure reserves 5 addresses in each subnet for platform use. Click to navigate to the Azure documentation.">Azure</a>)'
            break;
        case 'OCI':
            byId('useableHeader').innerHTML = 'Usable IPs (<a href="https://docs.oracle.com/en-us/iaas/Content/Network/Concepts/overview.htm#Reserved__reserved_subnet" target="_blank" rel="noopener noreferrer" class="cloud-mode-link" data-tooltip="OCI reserves 3 addresses in each subnet for platform use. Click to navigate to the OCI documentation.">OCI</a>)'
            break;
        default:
            byId('useableHeader').innerHTML = 'Usable IPs'
            break;
    }
}

function show_warning_modal(message) {
    byId('notifyModalDescription').innerHTML = message;
    openDialog('notifyModal');
}

document.addEventListener('DOMContentLoaded', function() {
    const isShareLink = new URLSearchParams(window.location.search).has('c');
    reset();
    window.history.replaceState(exportConfig(false), '', window.location.pathname);
    if (isShareLink) {
        show_warning_modal('<div>This version of the calculator does not open share links. Ask the sender for the text from Tools, Import / Export instead.</div>');
    }
});

function exportConfig(isMinified = true) {
    const baseNetwork = Object.keys(subnetMap)[0]
    let miniSubnetMap = {};
    if (!isSortedTree(subnetMap)) { subnetMap = sortIPCIDRs(subnetMap) }
    if (isMinified) {
        minifySubnetMap(miniSubnetMap, subnetMap, baseNetwork)
    }
    if (operatingMode !== 'Standard') {
        return {
            'config_version': configVersion,
            'operating_mode': operatingMode,
            'base_network': baseNetwork,
            'subnets': isMinified ? miniSubnetMap : subnetMap,
        }
    } else {
        return {
            'config_version': configVersion,
            'base_network': baseNetwork,
            'subnets': isMinified ? miniSubnetMap : subnetMap,
        }
    }
}

function updateBrowserHistory() {
    // Store state in browser history without changing the URL
    const currentState = exportConfig(false);

    // Only push state if it's actually different from the current state
    if (JSON.stringify(window.history.state) !== JSON.stringify(currentState)) {
        // Use replaceState for the initial state, pushState for subsequent changes
        if (!window.history.state) {
            window.history.replaceState(currentState, '');
        } else {
            window.history.pushState(currentState, '', window.location.pathname);
        }
    }
}

// Handle browser back/forward navigation
window.addEventListener('popstate', function(event) {
    if (event.state) {
        // Restore the state from history
        importConfig(event.state);
        renderTable(operatingMode);
    }
});

function minifySubnetMap(minifiedMap, referenceMap, baseNetwork) {
    for (let subnet in referenceMap) {
        if (subnet.startsWith('_')) continue;

        const nthRepresentation = getNthSubnet(baseNetwork, subnet);
        minifiedMap[nthRepresentation] = {}
        if (referenceMap[subnet].hasOwnProperty('_note')) {
            minifiedMap[nthRepresentation]['n'] = referenceMap[subnet]['_note']
        }
        if (referenceMap[subnet].hasOwnProperty('_color')) {
            minifiedMap[nthRepresentation]['c'] = referenceMap[subnet]['_color']
        }
        if (Object.keys(referenceMap[subnet]).some(key => !key.startsWith('_'))) {
            minifySubnetMap(minifiedMap[nthRepresentation], referenceMap[subnet], baseNetwork);
        }
    }
}

function expandSubnetMap(expandedMap, miniMap, baseNetwork) {
    for (let mapKey in miniMap) {
        if (mapKey === 'n' || mapKey === 'c') {
            continue;
        }
        let subnetKey = getSubnetFromNth(baseNetwork, mapKey)
        expandedMap[subnetKey] = {}
        if (has_network_sub_keys(miniMap[mapKey])) {
            expandSubnetMap(expandedMap[subnetKey], miniMap[mapKey], baseNetwork)
        } else {
            if (miniMap[mapKey].hasOwnProperty('n')) {
                expandedMap[subnetKey]['_note'] = miniMap[mapKey]['n']
            }
            if (miniMap[mapKey].hasOwnProperty('c')) {
                expandedMap[subnetKey]['_color'] = miniMap[mapKey]['c']
            }
        }
    }
}

// True when every subnet key is a CIDR block
function hasValidSubnetKeys(tree) {
    return Object.keys(tree).filter(key => !key.startsWith('_')).every(key => {
        const [ip, size, ...rest] = key.split('/');
        return IPV4_PATTERN.test(ip) && /^([12]?[0-9]|3[0-2])$/.test(size) && rest.length === 0 && hasValidSubnetKeys(tree[key]);
    });
}

function importConfig(config) {
    // Version 1 exports have no base_network, but their only top-level subnet is the same thing
    const baseNetwork = config['config_version'] === '1' ? Object.keys(config['subnets'])[0] : config['base_network'];
    // Check everything before changing the page, so that a bad import leaves the current design alone
    if (Object.keys(config['subnets']).join() !== baseNetwork || !hasValidSubnetKeys(config['subnets'])) {
        throw new Error('The design must have one base network, and every subnet must be a CIDR block');
    }
    const [subnetNet, subnetSize] = baseNetwork.split('/')
    const subnets = sortIPCIDRs(config['subnets']);
    byId('network').value = subnetNet
    byId('netsize').value = subnetSize
    maxNetSize = subnetSize
    subnetMap = subnets;
    operatingMode = config['operating_mode'] || 'Standard'
    switchMode(operatingMode);
}

// True when sortIPCIDRs() would return an identical tree, which is the usual case after a split or join
function isSortedTree(tree) {
    let last = -1
    let seenMetadata = false
    for (const key in tree) {
        if (key.startsWith('_')) { seenMetadata = true; continue }
        const start = ip2int(key.split('/')[0])
        if (seenMetadata || start <= last || !isSortedTree(tree[key])) { return false }
        last = start
    }
    return true
}

function sortIPCIDRs(obj) {
  // Base case: if the value is an empty object, return it
  if (typeof obj === 'object' && Object.keys(obj).length === 0) {
    return {};
  }

  // Separate CIDR entries from metadata
  const entries = Object.entries(obj);
  const cidrEntries = entries.filter(([key]) => !key.startsWith('_'));
  const metadataEntries = entries.filter(([key]) => key.startsWith('_'));

  // Sort CIDR entries by IP address
  const sortedCIDREntries = cidrEntries.sort((a, b) => {
    const ipA = a[0].split('/')[0].split('.').map(Number);
    const ipB = b[0].split('/')[0].split('.').map(Number);

    for (let i = 0; i < 4; i++) {
      if (ipA[i] !== ipB[i]) {
        return ipA[i] - ipB[i];
      }
    }
    return 0;
  });

  // Create sorted object, starting with metadata
  const sortedObj = {};

  // Add sorted CIDR entries with recursion
  for (const [key, value] of sortedCIDREntries) {
    sortedObj[key] = typeof value === 'object' ? sortIPCIDRs(value) : value;
  }

  // Add metadata entries (unsorted, as they appeared in original)
  for (const [key, value] of metadataEntries) {
    sortedObj[key] = value;
  }

  return sortedObj;
}

const rgba2hex = (rgba) => `#${rgba.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*(\d+\.{0,1}\d*))?\)$/).slice(1).map((n, i) => (i === 3 ? Math.round(parseFloat(n) * 255) : parseFloat(n)).toString(16).padStart(2, '0').replace('NaN', '')).join('')}`

// The two themes use different palettes
nameSwatches();
new MutationObserver(nameSwatches).observe(document.documentElement, { attributeFilter: ['data-bs-theme'] });


// Auto-Allocation Functions
function parseSubnetSize(input) {
    // Parse and validate subnet size input
    // Accepts: empty, "0", "/0", "9"-"32", "/9"-"/32"
    // Returns: number (9-32) or null for empty/0

    if (!input || input.trim() === '') {
        return null;
    }

    const trimmed = input.trim();

    // Handle 0 and /0 specially
    if (trimmed === '0' || trimmed === '/0') {
        return null;
    }

    let size = null;

    // Check for /XX format
    if (trimmed.startsWith('/')) {
        const numPart = trimmed.substring(1);
        // Check if rest is a valid number
        if (!/^\d+$/.test(numPart)) {
            return 'invalid';
        }
        size = parseInt(numPart);
    } else {
        // Just a number - check it's all digits
        if (!/^\d+$/.test(trimmed)) {
            return 'invalid';
        }
        size = parseInt(trimmed);
    }

    // Validate it's in valid range
    if (size < 9 || size > 32) {
        return 'invalid';
    }

    return size;
}

function isValidSubnetAlignment(networkAddr, netSize) {
    // Check if a network address is properly aligned for its size
    const ipInt = ip2int(networkAddr);
    const blockSize = Math.pow(2, 32 - netSize);
    return (ipInt % blockSize) === 0;
}

function getNextAlignedSubnet(currentAddr, netSize, alignToSize) {
    // Find the next properly aligned subnet address
    const ipInt = ip2int(currentAddr);
    const blockSize = Math.pow(2, 32 - netSize);
    const alignBlockSize = Math.pow(2, 32 - alignToSize);

    // Align to the larger of the two block sizes
    const alignmentSize = Math.max(blockSize, alignBlockSize);

    // Calculate next aligned address
    const aligned = Math.ceil(ipInt / alignmentSize) * alignmentSize;

    return int2ip(aligned);
}

function spareBlocks(gapStart, gapEnd) {
    // Fill [gapStart, gapEnd) with spare subnets, each the largest aligned block that fits
    // (modelled and proved in formal/subnet.dfy: SpareBlocks / SpareBlocksSpec)
    const spares = [];
    while (gapStart < gapEnd) {
        let bestSize = 32;
        for (let testSize = 1; testSize <= 32; testSize++) {
            const blockSize = Math.pow(2, 32 - testSize);
            if (gapStart % blockSize === 0 && gapStart + blockSize <= gapEnd) {
                bestSize = testSize;
                break;
            }
        }
        spares.push({
            name: '(spare)',
            network: int2ip(gapStart),
            size: bestSize,
            cidr: `${int2ip(gapStart)}/${bestSize}`
        });
        gapStart += Math.pow(2, 32 - bestSize);
    }
    return spares;
}


function parseSubnetRequests(requestText, sortOrder = 'preserve') {
    // Parse the subnet requests from the textarea
    const lines = requestText.trim().split('\n');
    const requests = [];
    const errors = [];

    for (let i = 0; i < lines.length; i++) {
        const trimmed = lines[i].trim();
        if (trimmed === '') continue;

        // Parse format: "name /size" or "name size"
        const match = trimmed.match(/^(.+?)\s+\/?(\d+)$/);
        if (match) {
            const name = match[1].trim();
            const size = parseInt(match[2]);
            if (size < 9 || size > 32) {
                errors.push(`${name}: Invalid subnet size /${size} (must be /9 to /32)`);
            } else {
                requests.push({
                    name: name,
                    size: size
                });
            }
        } else {
            errors.push(`Line ${i + 1}: Invalid format "${trimmed}" (use "name /size" or "name size")`);
        }
    }

    // Return errors if any
    if (errors.length > 0) {
        return { errors: errors };
    }

    // Apply sorting based on sortOrder parameter
    switch (sortOrder) {
        case 'alphabetical':
            // Sort alphabetically by name
            requests.sort((a, b) => a.name.localeCompare(b.name));
            break;
        case 'optimal':
            // Sort by size (largest first) for optimal packing
            // This helps reduce fragmentation by allocating large subnets first
            requests.sort((a, b) => a.size - b.size);
            break;
        case 'preserve':
        default:
            // Keep original order - do not sort
            break;
    }

    // Don't consolidate here - this is for user requests, not allocations with spare subnets
    return requests;
}

byId('btn_auto_allocate').addEventListener('click', function() {
    const baseNetwork = byId('network').value;
    const baseNetSize = parseInt(byId('netsize').value);
    const reserveSpaceText = byId('reserveSpace').value;
    const futureSubnetText = byId('futureSubnetSize').value;
    const subnetRequestsText = byId('subnetRequests').value;
    const sortOrder = byId('sortOrder').value;
    const alignLargeOnly = byId('alignLargeOnly').checked;

    // Parse and validate inputs
    const paddingSize = parseSubnetSize(reserveSpaceText);
    const alignToSize = parseSubnetSize(futureSubnetText);

    // Check for validation errors
    if (paddingSize === 'invalid') {
        byId('allocation_results').innerHTML = '<div class="alert alert-danger">Invalid padding size. Use empty, 0, /0, or /9 through /32</div>';
        return;
    }

    if (alignToSize === 'invalid') {
        byId('allocation_results').innerHTML = '<div class="alert alert-danger">Invalid alignment size. Use empty, 0, /0, or /9 through /32</div>';
        return;
    }

    const subnetRequests = parseSubnetRequests(subnetRequestsText, sortOrder);

    // Check if parsing returned errors
    if (subnetRequests.errors) {
        let errorHtml = '<div class="alert alert-danger"><strong>Subnet Requirements Errors:</strong><ul class="mb-0">';
        for (const error of subnetRequests.errors) {
            errorHtml += `<li>${escapeHtml(error)}</li>`;
        }
        errorHtml += '</ul></div>';
        byId('allocation_results').innerHTML = errorHtml;
        return;
    }

    if (subnetRequests.length === 0) {
        byId('allocation_results').innerHTML = '<div class="alert alert-warning">Please enter subnet requirements</div>';
        return;
    }

    if (!validateForm()) {
        show_warning_modal('<div>Please correct the errors in the form!</div>');
        return;
    }
    byId('input_form').classList.add('was-validated');

    // Start from an empty base network
    subnetMap = {};
    reset();

    try {
            let rootNetwork = get_network(baseNetwork, baseNetSize);
            let rootCidr = `${rootNetwork}/${baseNetSize}`;

        // Calculate available space
        let currentAddrInt = ip2int(rootNetwork);
        let endAddr = currentAddrInt + Math.pow(2, 32 - baseNetSize);

        // Allocate subnets
        let allocations = [];
        let allocationErrors = [];

        // alignToSize is already parsed and validated above
        const alignmentSize = alignToSize;

        // Alignment for a request: natural unless an alignment size applies (to all
        // subnets, or with alignLargeOnly only to those at least as large as it)
        const effectiveAlignFor = (size) =>
            alignmentSize && (!alignLargeOnly || size <= alignmentSize) ? alignmentSize : size;

        for (let requestIndex = 0; requestIndex < subnetRequests.length; requestIndex++) {
            const request = subnetRequests[requestIndex];
            const effectiveAlignSize = effectiveAlignFor(request.size);

            // For the first subnet or after handling padding/alignment, ensure we're properly aligned
            // This handles the case where the current position isn't aligned for this subnet
            if (!isValidSubnetAlignment(int2ip(currentAddrInt), effectiveAlignSize)) {
                const alignedAddr = getNextAlignedSubnet(int2ip(currentAddrInt), effectiveAlignSize, effectiveAlignSize);
                const alignedAddrInt = ip2int(alignedAddr);

                // If there's a gap due to alignment, fill it with spare subnets
                allocations.push(...spareBlocks(currentAddrInt, alignedAddrInt));

                currentAddrInt = alignedAddrInt;
            }

            // Check if we have enough space
            const subnetSize = Math.pow(2, 32 - request.size);
            if (currentAddrInt + subnetSize > endAddr) {
                allocationErrors.push(`Not enough space for ${request.name} /${request.size}`);
                continue;
            }

            // Record the allocation
            allocations.push({
                name: request.name,
                network: int2ip(currentAddrInt),
                size: request.size,
                cidr: `${int2ip(currentAddrInt)}/${request.size}`
            });

            // Move to next available address
            currentAddrInt += subnetSize;

            // Handle padding and alignment for the next subnet (except after the last subnet)
            if (requestIndex < subnetRequests.length - 1) {
                const nextEffectiveAlignSize = effectiveAlignFor(subnetRequests[requestIndex + 1].size);

                // Calculate where we need to be for the next subnet
                let targetAddr = currentAddrInt;

                // Add padding if requested
                if (paddingSize) {
                    const paddingBlockSize = Math.pow(2, 32 - paddingSize);
                    targetAddr += paddingBlockSize;
                }

                // Align to the next subnet's boundary
                if (!isValidSubnetAlignment(int2ip(targetAddr), nextEffectiveAlignSize)) {
                    const alignedAddr = getNextAlignedSubnet(int2ip(targetAddr), nextEffectiveAlignSize, nextEffectiveAlignSize);
                    targetAddr = ip2int(alignedAddr);
                }

                // Create spare block(s) to fill the gap from current position to target
                if (targetAddr > currentAddrInt) {
                    allocations.push(...spareBlocks(currentAddrInt, targetAddr));
                    currentAddrInt = targetAddr;
                }
            }
        }

        // Don't consolidate spare allocations - keep them as intended for padding

        // Display results
        let resultsHtml = '';

        if (allocations.length > 0) {
            resultsHtml += '<div class="alert alert-success"><h6>Allocated Subnets:</h6><ul class="mb-0">';
            for (const alloc of allocations) {
                resultsHtml += `<li><strong>${escapeHtml(alloc.name)}:</strong> ${alloc.cidr}</li>`;
            }
            resultsHtml += '</ul></div>';

            // Now perform the actual splitting in the visual calculator
            // For each allocation, split its way down from the base network

            function performAllocationSplits() {
                for (const alloc of allocations) {
                    for (let size = baseNetSize; size < alloc.size; size++) {
                        const cidr = `${get_network(alloc.network, size)}/${size}`;
                        const tree = find_parent_tree(cidr, subnetMap);
                        if (tree === null) { break; }
                        if (!has_network_sub_keys(tree[cidr])) {
                            mutate_subnet_map('split', cidr, '');
                            // Still unsplit: the cloud mode's minimum size was reached and its warning shown
                            if (!has_network_sub_keys(tree[cidr])) { return; }
                        }
                    }
                }
            }

            // Perform all the splits
            performAllocationSplits();

            // Don't update the textarea - keep the original user requests
            // This prevents spare subnets from being treated as requests on subsequent clicks
            for (const alloc of allocations) {
                mutate_subnet_map('note', alloc.cidr, '', alloc.name);
            }

            renderTable(operatingMode);
        }

        if (allocationErrors.length > 0) {
            resultsHtml += '<div class="alert alert-danger"><h6>Errors:</h6><ul class="mb-0">';
            for (const error of allocationErrors) {
                resultsHtml += `<li>${escapeHtml(error)}</li>`;
            }
            resultsHtml += '</ul></div>';
        }

        byId('allocation_results').innerHTML = resultsHtml;
        updateBrowserHistory();
    } catch (error) {
        console.error('Auto-allocation error:', error);
        byId('allocation_results').innerHTML = '<div class="alert alert-danger">An error occurred during allocation: ' + error.message + '</div>';
    }
});

byId('btn_validate_alignment').addEventListener('click', function() {
    // Validate existing subnets for alignment issues
    const issues = [];
    const warnings = [];
    let totalSubnets = 0;
    let totalHosts = 0;
    let totalUnused = 0;

    // Get base network info
    const baseNetwork = byId('network').value;
    const baseNetSize = parseInt(byId('netsize').value);
    const baseNetworkAddr = get_network(baseNetwork, baseNetSize);
    const baseNetworkInt = ip2int(baseNetworkAddr);
    const baseTotalSize = Math.pow(2, 32 - baseNetSize);

    // Track allocated space
    const allocatedRanges = [];

    // Check all subnets in the map
    function checkSubnets(subnetTree, depth = 0) {
        for (let mapKey in subnetTree) {
            if (mapKey.startsWith('_')) continue;

            const [network, size] = mapKey.split('/');
            const netSize = parseInt(size);

            // Only check leaf nodes (actual allocated subnets)
            if (!has_network_sub_keys(subnetTree[mapKey])) {
                totalSubnets++;
                const subnetHosts = Math.pow(2, 32 - netSize);
                totalHosts += subnetHosts;

                // Check if this subnet is properly aligned
                if (!isValidSubnetAlignment(network, netSize)) {
                    issues.push(`${mapKey} is not properly aligned - invalid subnet boundary`);
                }

                // Track this allocation
                allocatedRanges.push({
                    start: ip2int(network),
                    end: ip2int(network) + subnetHosts - 1,
                    cidr: mapKey,
                    size: netSize
                });
            }

            // Recurse if there are sub-networks
            if (has_network_sub_keys(subnetTree[mapKey])) {
                checkSubnets(subnetTree[mapKey], depth + 1);
            }
        }
    }

    checkSubnets(subnetMap);

    // Sort allocated ranges
    allocatedRanges.sort((a, b) => a.start - b.start);

    // Check for gaps and overlaps
    for (let i = 0; i < allocatedRanges.length; i++) {
        if (i > 0) {
            const prevEnd = allocatedRanges[i - 1].end;
            const currStart = allocatedRanges[i].start;

            if (currStart <= prevEnd) {
                issues.push(`Overlap detected: ${allocatedRanges[i - 1].cidr} overlaps with ${allocatedRanges[i].cidr}`);
            } else if (currStart > prevEnd + 1) {
                const gapSize = currStart - prevEnd - 1;
                const gapStart = int2ip(prevEnd + 1);
                const gapEnd = int2ip(currStart - 1);
                warnings.push(`Gap of ${gapSize} addresses between ${allocatedRanges[i - 1].cidr} and ${allocatedRanges[i].cidr} (${gapStart} - ${gapEnd})`);
                totalUnused += gapSize;
            }
        }
    }

    // Calculate total unused space
    const totalAllocated = totalHosts;
    totalUnused = baseTotalSize - totalAllocated;
    const utilizationPercent = ((totalAllocated / baseTotalSize) * 100).toFixed(1);

    // Display validation results
    let resultsHtml = '<div class="alert alert-info"><h6>Network Analysis:</h6>';
    resultsHtml += `<ul class="mb-0">`;
    resultsHtml += `<li><strong>Total Subnets:</strong> ${totalSubnets}</li>`;
    resultsHtml += `<li><strong>Total Allocated:</strong> ${totalAllocated} addresses (${utilizationPercent}%)</li>`;
    resultsHtml += `<li><strong>Total Available:</strong> ${totalUnused} addresses</li>`;
    resultsHtml += `</ul></div>`;

    if (issues.length === 0 && warnings.length === 0) {
        resultsHtml += '<div class="alert alert-success">All subnets are properly aligned with no gaps!</div>';
    } else {
        if (issues.length > 0) {
            resultsHtml += '<div class="alert alert-danger"><h6>Issues Found:</h6><ul class="mb-0">';
            for (const issue of issues) {
                resultsHtml += `<li>${escapeHtml(issue)}</li>`;
            }
            resultsHtml += '</ul></div>';
        }
        if (warnings.length > 0) {
            resultsHtml += '<div class="alert alert-warning"><h6>Gaps Detected:</h6><ul class="mb-0">';
            for (const warning of warnings) {
                resultsHtml += `<li>${escapeHtml(warning)}</li>`;
            }
            resultsHtml += '</ul></div>';
        }
    }

    byId('allocation_results').innerHTML = resultsHtml;
});
