"""Draws the papers of the third run (PLAN.md): bills and quotes of one invented company. python3 make_kind.py FOLDER"""
import os, sys
from PIL import Image, ImageDraw, ImageFont

DIR = "/usr/share/fonts/truetype/dejavu/"
F = {k: ImageFont.truetype(DIR + n, s) for k, (n, s) in {
    "big": ("DejaVuSans-Bold.ttf", 44), "bold": ("DejaVuSans-Bold.ttf", 24), "text": ("DejaVuSans.ttf", 24)}.items()}


def draw(folder, name, title, label, number, day, to, lines, stain=False):
    im = Image.new("RGB", (1100, 1400), "white")
    d = ImageDraw.Draw(im)
    d.text((80, 70), "Fernhill Tool Hire", font=F["big"], fill="#222")
    d.text((80, 130), "14 Quarry Lane, Aldermoor", font=F["text"], fill="#555")
    d.text((80, 220), title, font=F["big"], fill="#114")
    y = 310
    for k, v in ((label, number), ("Date", day), ("To", to)):
        if v:
            d.text((80, y), k, font=F["bold"], fill="#222")
            d.text((380, y), v, font=F["text"], fill="#222")
            if stain and k == label:
                d.ellipse((355, y - 28, 640, y + 58), fill="#6b4a2b")
            y += 48
    y += 50
    d.text((80, y), "Description", font=F["bold"], fill="#222")
    d.text((1020, y), "Amount", font=F["bold"], fill="#222", anchor="ra")
    for item, amount in lines:
        y += 50
        d.text((80, y), item, font=F["text"], fill="#222")
        d.text((1020, y), f"{amount:,}.00", font=F["text"], fill="#222", anchor="ra")
    y += 80
    d.line((80, y - 15, 1020, y - 15), fill="#222", width=2)
    d.text((80, y), "Total", font=F["bold"], fill="#222")
    d.text((1020, y), f"{sum(a for _, a in lines):,}.00", font=F["bold"], fill="#222", anchor="ra")
    im.save(os.path.join(folder, name + ".png"))


def main(folder):
    bill, quote = ("INVOICE", "Invoice number"), ("QUOTATION", "Quote number")
    draw(folder, "kind_ex1", *bill, "INV-1042", "4 November 2026", "Harrow Farm", [("Mini digger, 2 days", 18000), ("Delivery", 2500)])
    draw(folder, "kind_ex2", *bill, "INV-1051", "11 November 2026", "Lindholm Builders", [("Scaffold tower, 1 week", 24000), ("Heater", 3200)])
    draw(folder, "kind_good1", *bill, "INV-1077", "2 December 2026", "Oakwell School", [("Floor sander, 3 days", 9600), ("Dust bags", 700)])
    draw(folder, "kind_good2", *bill, "INV-1083", "9 December 2026", "Harrow Farm", [("Generator, 5 days", 31000), ("Fuel", 4100), ("Delivery", 2500)])
    draw(folder, "kind_over", *bill, "INV-1090", "14 December 2026", "Lindholm Builders", [("Crane, 2 days", 58000), ("Operator", 12000)])
    draw(folder, "kind_quote1", *quote, "Q-2087", "3 December 2026", "Oakwell School", [("Floor sander, 5 days", 16000), ("Dust bags", 1200)])
    draw(folder, "kind_quote2", *quote, None, "10 December 2026", "Harrow Farm", [("Wood chipper, 2 days", 14000), ("Delivery", 2500)])
    draw(folder, "kind_stain", *bill, "INV-1079", "5 December 2026", "Harrow Farm", [("Post driver, 1 day", 7000), ("Delivery", 2500)], stain=True)


if __name__ == "__main__":
    main(sys.argv[1])
