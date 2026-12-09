"""Read the owner's stock workbook without modifying it; produce a private import plan.

python3 scripts/prepare-inventory.py stock.xlsx --output data/inventory-plan.json
Optional --decisions /tmp/inventory-decisions.json supplies confirmed units/overrides.
No live writes. Unconfirmed units prevent application of the plan.
"""
import argparse
import hashlib
import json
import re
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree as ET

NS = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
M = '{' + NS['m'] + '}'


def paisa(value):
    return int((Decimal(str(value)) * 100).quantize(Decimal('1'), rounding=ROUND_HALF_UP))


def extract(path, decisions):
    digest = hashlib.sha256(Path(path).read_bytes()).hexdigest()
    rows = []
    with ZipFile(path) as archive:
        shared = [''.join(t.text or '' for t in si.iter(M + 't')) for si in ET.fromstring(archive.read('xl/sharedStrings.xml'))]
        for row in ET.fromstring(archive.read('xl/worksheets/sheet1.xml')).findall('m:sheetData/m:row', NS):
            values, formulas = {}, {}
            for cell in row:
                col = re.sub(r'\d+', '', cell.get('r'))
                value = cell.find('m:v', NS)
                if value is not None:
                    values[col] = shared[int(value.text)] if cell.get('t') == 's' else value.text
                formula = cell.find('m:f', NS)
                if formula is not None:
                    formulas[col] = formula.text
            rows.append((int(row.get('r')), values, formulas))
    if next((v for _, v, _ in rows if 'F' in v), {}).get('F') != 'On Hand':
        raise ValueError('Unexpected workbook layout; inspect headers first.')
    brand_groups = {'Havoline Stock': 'Havoline', 'Local Products': 'Oman Oil', 'Mobil Products Stock': 'Mobil', 'S-Oil Products': 'S-Oil', 'Suzuki Products': 'Suzuki', 'Syenthic Zic': 'ZIC', 'Zic Products': 'ZIC', 'Taxx Oil': 'Taxx Oil', 'Toyota Motor Oil': 'Toyota Motor Oil', 'VALVOLINE': 'Valvoline'}
    products, brands, blockers = [], {}, []
    group = ''
    batch = 'stock-2026-11-28-' + digest[:12]
    for row, values, formulas in rows:
        if values.get('D'):
            group = values['D']
        if not values.get('E'):
            continue
        name = values['E'].strip()
        override = decisions.get('rows', {}).get(str(row), {})
        brand = override.get('brand') or ({3: 'Honda', 4: 'Toyota'}.get(row) if group == 'AM FILTERS' else brand_groups.get(group))
        if not brand:
            raise ValueError(f'Row {row}: unknown brand group {group}')
        brand_id = re.sub(r'[^a-z0-9]+', '-', brand.lower()).strip('-')
        brands[brand_id] = {'id': brand_id, 'name': brand, 'categoryId': ''}
        raw_qty = Decimal(values['F'])
        if raw_qty != raw_qty.to_integral_value():
            raise ValueError(f'Row {row}: fractional source quantity needs review')
        quantity = int(raw_qty)
        cost = paisa(values['G'])
        asset = paisa(values['H'])
        kind = 'filter' if group == 'AM FILTERS' else 'fluid'
        # Only parse bottle size and carton count from explicit packaging syntax.
        unit_match = re.search(r'(\d+(?:\.\d+)?)\s*-?\s*(ltr|ml|l)(?=[^a-z]|x|$)', name, re.I)
        volume = int(Decimal(unit_match[1]) * (1 if unit_match[2].lower() == 'ml' else 1000)) if unit_match else None
        forward = re.search(r'(?:ltr|ml|l)\s*(?:\([^)]*\))?\s*[x×]\s*(\d+)', name, re.I)
        reverse = re.search(r'(\d+)\s*(?:-?\s*pcs)?\s*[x×]\s*\d+(?:\.\d+)?\s*-?\s*(?:ltr|ml|l)\b', name, re.I)
        implicit = re.search(r'\((\d+(?:\.\d+)?)\s*x\s*(\d+)\)', name, re.I)
        carton = int(forward[1]) if forward else int(reverse[1]) if reverse else int(implicit[2]) if implicit else None
        issues = []
        if not volume and implicit and kind == 'fluid':
            volume = int(Decimal(implicit[1]) * 1000)
            issues.append('Bottle volume inferred from unitless packaging text; confirm litres.')
        if quantity < 0:
            issues.append('Source stock quantity is negative.')
        # G contains rounded costs; H sometimes retains the original precision.
        if abs(asset - quantity * cost) > max(1, abs(quantity) // 2 + 1):
            issues.append(f'Source asset value does not equal source quantity × displayed cost ({quantity * cost / 100:,.2f} Rs).')
        qty_unit = override.get('quantityUnit', decisions.get('defaultQuantityUnit'))
        cost_basis = override.get('costBasis', decisions.get('defaultCostBasis', 'unconfirmed'))
        carton = override.get('piecesPerCarton', carton)
        volume = override.get('volumeMl', volume)
        if qty_unit not in ('piece', 'carton'):
            blockers.append(f'Row {row}: quantity unit unconfirmed')
        if cost_basis not in ('piece', 'carton'):
            blockers.append(f'Row {row}: cost basis unconfirmed')
        if qty_unit == 'carton' and not carton:
            blockers.append(f'Row {row}: carton quantity needs pieces per carton')
        qty_pieces = quantity * carton if qty_unit == 'carton' and carton else quantity
        qty_pieces = override.get('quantityPieces', qty_pieces)
        cost = override.get('costPaisa', cost)
        if row in (9, 25, 71, 75) and not override.get('confirmed'):
            blockers.append(f'Row {row}: discrepancy needs owner confirmation')
        if override.get('confirmed') and not override.get('reviewNote', '').strip():
            blockers.append(f'Row {row}: record the owner confirmation in reviewNote')
        products.append({'id': f'opening-20261128-r{row:03}', 'name': name, 'brandId': brand_id, 'categoryId': '', 'kind': kind, 'volumeMl': volume, 'piecesPerCarton': carton, 'quantityPieces': qty_pieces, 'costPaisa': cost, 'costBasis': cost_basis, 'inventoryVerified': False, 'reviewNote': override.get('reviewNote', ''), 'source': {'batchId': batch, 'row': row, 'group': group, 'description': name, 'quantity': quantity, 'averageCostPaisa': paisa(values['G']), 'assetValuePaisa': asset, 'quantityFormula': formulas.get('F', ''), 'issues': issues}})
    if len(products) != 79:
        raise ValueError(f'Expected 79 source products; got {len(products)}. Inspect workbook before import.')
    return {'schemaVersion': 1, 'batchId': batch, 'sourceSha256': digest, 'businessDate': '2026-11-28', 'brands': list(brands.values()), 'products': products, 'blockers': blockers, 'ownerConfirmedUnits': decisions.get('ownerConfirmedUnits') is True}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('workbook')
    parser.add_argument('--output', required=True)
    parser.add_argument('--decisions')
    args = parser.parse_args()
    decisions = json.loads(Path(args.decisions).read_text()) if args.decisions else {}
    plan = extract(args.workbook, decisions)
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(plan, indent=2) + '\n')
    output.chmod(0o600)
    print(json.dumps({'products': len(plan['products']), 'brands': [b['name'] for b in plan['brands']], 'flaggedRows': [p['source']['row'] for p in plan['products'] if p['source']['issues']], 'missingCartonSizes': [p['source']['row'] for p in plan['products'] if p['piecesPerCarton'] is None], 'blockers': len(plan['blockers']), 'ready': not plan['blockers'] and plan['ownerConfirmedUnits']}))
