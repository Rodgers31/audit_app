"""Small PDFs in the shape of the Controller of Budget's two reports, and a store with no internet behind it."""
import re

from services.handed_in_store import StoreFailed

ROOT = "https://cob.go.ke/download/"
COUNTY = ROOT + "county-governments-budget-implementation-review-report-for-the-first-nine-months-of-fy-2025-26/?wpdmdl=16378"
NATIONAL = ROOT + "national-government-budget-implementation-review-report-for-first-nine-months-fy-2025-26/?wpdmdl=16376"
SECTORS = ("ARUD", "EIICT", "GECA", "Health", "Education", "GJLO", "PAIR", "National Security", "SPCR", "EPWNR")


def pdf(pages):
    """``pages`` holds what each one shows: a line of text, or a table as a list of rows."""
    bodies = []
    for shown in pages:
        y, marks = 800, []
        for item in shown:
            rows = [[item]] if isinstance(item, str) else item
            wide = 520 / len(rows[0])
            for row in rows:
                for i, cell in enumerate(row):
                    words = str(cell).replace("\\", "").replace("(", r"\(").replace(")", r"\)")
                    marks.append(f"BT /F1 7 Tf {36 + i * wide:.1f} {y} Td ({words}) Tj ET")
                    if len(row) > 1:
                        marks.append(f"{34 + i * wide:.1f} {y - 5} {wide:.1f} 16 re S")
                y -= 16
            y -= 6
        bodies.append("\n".join(marks))
    objects = ["<< /Type /Catalog /Pages 2 0 R >>",
               f"<< /Type /Pages /Count {len(bodies)} /Kids [{' '.join(f'{4 + 2 * i} 0 R' for i in range(len(bodies)))}] >>",
               "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    for i, body in enumerate(bodies):
        objects += [f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents {5 + 2 * i} 0 R >>",
                    f"<< /Length {len(body)} >>\nstream\n{body}\nendstream"]
    out, starts = "%PDF-1.4\n", []
    for number, body in enumerate(objects, 1):
        starts.append(len(out))
        out += f"{number} 0 obj\n{body}\nendobj\n"
    table = "".join(f"{start:010d} 00000 n \n" for start in starts)
    return (out + f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n{table}trailer << /Size {len(objects) + 1} /Root 1 0 R >>\n"
            f"startxref\n{len(out)}\n%%EOF\n").encode("latin-1")


def cover(kind, year="2025/26", part="FIRST NINE MONTHS OF ", publisher="Controller of Budget"):
    name = "COUNTY GOVERNMENTS" if kind == "county" else "NATIONAL GOVERNMENT"
    return ["Office of the", publisher, name, "BUDGET IMPLEMENTATION REVIEW REPORT", f"{part}FY {year}"]


def national_report(*, first="41.46", total=None, **more):
    """Ten sectors twice, as Tables 2.4 and 2.6 print them. ``first`` is the first line's figure."""
    def table(name, head):
        lines = [[sector, head if i == 0 else f"{10 + i}.00", "5.00", "50", "9.00", "4.00", "44"] for i, sector in enumerate(SECTORS)]
        printed = total or f"{41.46 + sum(10 + i for i in range(1, 10)):.2f}"
        return [f"Table {name} Estimates and Exchequer Issues",
                [["Sector", "Net Estimates (Kshs. Bn)", "Exchequer Issues (Kshs. Bn)", "%", "Net Estimates", "Issues", "%"],
                 *lines, ["Total", printed, "50.00", "50", "90.00", "40.00", "44"]]]
    return pdf([cover("national", **more), ["NATIONAL GOVERNMENT", "Foreword"],
                table("2.4: Sectoral Development", first), table("2.6: Sectoral Recurrent", "41.46")])


def county_report(*, value="5,000,000", day="31 March 2026", chapters=("Kiambu", "Kisumu"), **more):
    """One stalled project in each county, with the sentence that gives the county's own total."""
    pages = [cover("county", **more), ["COUNTY GOVERNMENTS", "Foreword"]]
    for i, county in enumerate(chapters, 1):
        pages.append([
            f"3.{i}. County Government of {county}", f"3.{i}.1 Overview of the budget",
            f"The County reported 1 stalled development projects as of {day}, with an estimated value of Kshs.5.00 million,",
            "of which an expenditure of Kshs.2.00 million had already been paid.",
            f"Table 3.{i}: {county} County Stalled Projects as of {day}",
            [["No.", "Project Name", "Location", "Estimated Value (Kshs.)", "Amount Paid (Kshs.)", "Completion %", "Reason"],
             ["1", f"{county} market", "Town", value, "2,000,000", "40", "Funds"]]])
    return pdf([*pages, ["4. KEY OBSERVATIONS AND RECOMMENDATIONS"]])


class MadeUpStore:
    """Keeps files by name, and hands out links only it knows."""

    def __init__(self):
        self.files, self.silent, self.links = {}, False, []

    def _try(self):
        if self.silent:
            raise StoreFailed("made up")

    def link_to_put(self, key, size, seconds):
        self._try()
        self.links.append(("put", key, size, seconds))
        return {"url": f"https://store.invalid/{key}?put", "headers": {"Content-Type": "application/pdf", "If-None-Match": "*"}}

    def link_to_read(self, key, seconds):
        self._try()
        self.links.append(("read", key, seconds))
        return f"https://store.invalid/{key}?read"

    def put(self, url, body):
        """What the browser does. A second file under the same name is refused, as the real store does."""
        key = re.fullmatch(r"https://store\.invalid/(.+)\?put", url)[1]
        if key in self.files:
            return 412
        self.files[key] = body
        return 200

    def get(self, url):
        return self.files[re.fullmatch(r"https://store\.invalid/(.+)\?read", url)[1]]

    def size(self, key):
        self._try()
        return len(self.files[key]) if key in self.files else None

    def read(self, key, most, each):
        self._try()
        body = self.files[key]
        for i in range(0, len(body), 1000):
            each(body[i:i + 1000])
        return len(body)

    def delete(self, key):
        self._try()
        self.files.pop(key, None)
