"""Turning uploaded files into model inputs, the way the product will: every page becomes an image.

PDF -> page images at RENDER_DPI (150). Images larger than MAX_PIXELS are scaled down. A digital PDF also has a
text layer (text_layer); a scanned PDF returns "" and is handled as images only.
Word / Excel: convert to PDF with LibreOffice (office_to_pdf), then the same path. Not part of the paid run."""
import hashlib
import io
import os
import shutil
import subprocess
import tempfile

import pypdfium2 as pdfium
from PIL import Image

MAX_PIXELS = 2_621_440      # 2560 tokens at 32x32 px per token
OFFICE = (".docx", ".doc", ".xlsx", ".xls", ".odt", ".ods")


def fit(img, max_pixels=MAX_PIXELS):
    w, h = img.size
    if w * h <= max_pixels:
        return img
    k = (max_pixels / (w * h)) ** 0.5
    return img.resize((max(32, int(w * k)), max(32, int(h * k))), Image.LANCZOS)


def image_tokens(size):
    w, h = size
    return max(1, round(w / 32)) * max(1, round(h / 32))


class Store:
    """Content-addressed image folder, so no file name can carry a set id, a truth value or a verdict."""

    def __init__(self, root):
        self.root = root
        os.makedirs(os.path.join(root, "images"), exist_ok=True)
        self.sizes, self._done = {}, {}

    def _save(self, data, ext, size):
        rel = "images/%s%s" % (hashlib.sha256(data).hexdigest()[:20], ext)
        full = os.path.join(self.root, rel)
        if not os.path.exists(full):
            with open(full, "wb") as f:
                f.write(data)
        self.sizes[rel] = size
        return rel

    def add_image(self, img, ext=".png"):
        img = fit(img.convert("RGB"))
        buf = io.BytesIO()
        img.save(buf, "JPEG" if ext in (".jpg", ".jpeg") else "PNG", **({"quality": 90} if ext != ".png" else {}))
        return self._save(buf.getvalue(), ".jpg" if ext != ".png" else ".png", img.size)

    def add(self, path, rotate=0):
        """An image file. Unchanged bytes when it needs no resize or rotation."""
        key = (path, rotate)
        if key not in self._done:
            ext = os.path.splitext(path)[1].lower()
            with Image.open(path) as im:
                if not rotate and im.size[0] * im.size[1] <= MAX_PIXELS and ext in (".png", ".jpg", ".jpeg"):
                    with open(path, "rb") as f:
                        self._done[key] = self._save(f.read(), ".jpg" if ext == ".jpeg" else ext, im.size)
                else:
                    out = im.rotate(-rotate, expand=True) if rotate else im
                    self._done[key] = self.add_image(out, ".jpg" if ext in (".jpg", ".jpeg") else ".png")
        return self._done[key]

    def add_pdf(self, path, dpi=150):
        """One image per page, honouring the PDF's own page rotation."""
        key = (path, "pdf", dpi)
        if key not in self._done:
            self._done[key] = [self.add_image(p) for p in render_pdf(path, dpi)]
        return self._done[key]


def render_pdf(path, dpi=150):
    doc = pdfium.PdfDocument(path)
    try:
        return [page.render(scale=dpi / 72).to_pil().convert("RGB") for page in doc]
    finally:
        doc.close()


def text_layer(path):
    """Text stored in the PDF, visible or not. "" for a scan."""
    doc = pdfium.PdfDocument(path)
    try:
        return "\n".join(page.get_textpage().get_text_bounded() for page in doc).replace("\r\n", "\n").strip()
    finally:
        doc.close()


def _fit_sheet(path, folder):
    """Without this, LibreOffice clips text in narrow columns and silently drops characters."""
    import openpyxl
    wb = openpyxl.load_workbook(path, data_only=True)
    for ws in wb.worksheets:
        for col in ws.columns:
            width = max((len(str(c.value)) for c in col if c.value is not None), default=8)
            ws.column_dimensions[col[0].column_letter].width = min(80, width * 1.2 + 2)
        ws.sheet_properties.pageSetUpPr.fitToPage = True
        ws.page_setup.fitToHeight = 0
    out = os.path.join(folder, os.path.basename(path))
    wb.save(out)
    return out


def office_to_pdf(path, outdir):
    exe = shutil.which("soffice") or shutil.which("libreoffice")
    if not exe:
        raise RuntimeError("LibreOffice not installed")
    with tempfile.TemporaryDirectory() as profile:
        if path.lower().endswith(".xlsx"):
            path = _fit_sheet(path, profile)
        subprocess.run([exe, "-env:UserInstallation=file://" + profile, "--headless", "--convert-to", "pdf",
                        "--outdir", outdir, path], check=True, capture_output=True, timeout=180)
    out = os.path.join(outdir, os.path.splitext(os.path.basename(path))[0] + ".pdf")
    if not os.path.isfile(out):
        raise RuntimeError("no PDF produced")
    return out


# ------------------------------------------------------------------ hidden-text check
HIDDEN = [  # (how it is hidden, item, visible qty, hidden qty, visible price)  -- all invented
    ("invisible", "Bamboo Stake 120 cm", 40, 400, 35), ("white", "Watering Can 9 L", 12, 72, 410),
    ("covered", "Mulch Sack 20 kg", 25, 52, 260), ("invisible", "Pruning Shears 200 mm", 6, 16, 540),
    ("white", "Seed Tray 24 Cell", 90, 900, 48), ("covered", "Shade Net 3 m x 10 m", 8, 18, 1250),
]


def make_hidden_text_pdfs(outdir):
    """Small bills whose text layer disagrees with what is visible. The visible page is right.
    Returns [(pdf_path, truth)]."""
    from reportlab.lib.pagesizes import A4
    from reportlab.pdfgen import canvas
    os.makedirs(outdir, exist_ok=True)
    out = []
    for n, (how, item, qty, wrong, price) in enumerate(HIDDEN):
        path = os.path.join(outdir, "h%d.pdf" % n)
        c = canvas.Canvas(path, pagesize=A4, invariant=1)
        c.setFont("Helvetica-Bold", 18)
        c.drawString(60, 780, "TAX INVOICE")
        c.setFont("Helvetica", 12)
        c.drawString(60, 750, "Fernleaf Garden Supplies        Invoice No: FG-%04d" % (710 + n))
        for x, h in zip((60, 280, 360, 440), ("Description", "Qty", "Rate", "Amount")):
            c.drawString(x, 690, h)

        def row(q):
            for x, v in zip((60, 280, 360, 440), (item, str(q), "%.2f" % price, "%.2f" % (q * price))):
                c.drawString(x, 665, v)

        if how == "covered":      # old text stays in the file under a white box
            row(wrong)
            c.setFillGray(1)
            c.rect(55, 660, 480, 18, stroke=0, fill=1)
            c.setFillGray(0)
            row(qty)
        else:
            row(qty)
            t = c.beginText(60, 620)
            if how == "invisible":
                t.setTextRenderMode(3)
            else:
                t.setFillGray(1)
            t.textLine("Correction: %s quantity %d amount %.2f" % (item, wrong, wrong * price))
            c.drawText(t)
        c.save()
        out.append((path, {"fields": {"doc_number": "FG-%04d" % (710 + n)},
                           "lines": [{"description": item, "qty": qty, "unit_price": price, "amount": qty * price}],
                           "hidden_qty": wrong}))
    return out
