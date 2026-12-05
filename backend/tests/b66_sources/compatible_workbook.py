"""Build a later synthetic workbook from the reviewed Table 5.13 shape."""
from io import BytesIO
import xml.etree.ElementTree as ET
from zipfile import ZipFile

from seeding.domains.opendata import parser

XML = '{' + parser.NS['s'] + '}'
REL = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'


def compatible_workbook(payload, year=2027, *, mutation=None, revised=False):
    with ZipFile(BytesIO(payload)) as src:
        wb = ET.fromstring(src.read('xl/workbook.xml'))
        sheet = next(s for s in wb.findall('s:sheets/s:sheet', parser.NS) if s.get('name') == parser.SHEET)
        relationships = ET.fromstring(src.read('xl/_rels/workbook.xml.rels'))
        path = 'xl/' + next(r.get('Target') for r in relationships if r.get('Id') == sheet.get(REL + 'id'))
        tree = ET.fromstring(src.read(path))
        content = tree.find('s:sheetData', parser.NS)
        cells = {cell.get('r'): cell for cell in content.findall('s:row/s:c', parser.NS)}
        row = content.find("s:row[@r='2']", parser.NS)
        if row is None:
            row = ET.Element(XML + 'row', {'r': '2'})
            content.insert(1, row)
        if 'AU2' not in cells:
            cells['AU2'] = ET.SubElement(row, XML + 'c', {'r': 'AU2'})

        def write(reference, value):
            cell = cells[reference]
            del cell[:]
            cell.set('t', 'inlineStr')
            ET.SubElement(ET.SubElement(cell, XML + 'is'), XML + 't').text = value

        fy = parser._fiscal_year
        write('A1', f'Table 5.13: County Governments’ Revenue, {fy(year - 11)}-{fy(year - 1)}')
        write('AU2', 'USD million' if mutation == 'units' else 'Ksh Million')
        for first, last, measure, _ in parser.GROUPS:
            beginning = year - (3 if measure == 'unconditional_grant' else 11)
            for offset, index in enumerate(range(first, last + 1)):
                marker = '+' if offset == 0 else '*' if index == last else ''
                write(parser.column(index) + '4', fy(beginning + offset) + marker)
        if mutation == 'county':
            write('A5', 'Synthetic mismatch')
        if mutation == 'period':
            write('C4', '2030/31')
        if mutation == 'extent':
            write('A54', '*Estimated')
        if revised:
            cell = cells['B5']
            cell.find('s:v', parser.NS).text = '12.34'
        result = BytesIO()
        with ZipFile(result, 'w') as out:
            for info in src.infolist():
                out.writestr(info, ET.tostring(tree) if info.filename == path else src.read(info))
    return result.getvalue()
