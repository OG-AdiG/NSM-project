"""Generuje wzory PDF ze wsparciem polskich znaków (Arial)."""
from pathlib import Path

from fpdf import FPDF

OUT = Path(__file__).resolve().parent
FONT = Path(r"C:\Windows\Fonts\arial.ttf")
FONT_B = Path(r"C:\Windows\Fonts\arialbd.ttf")


class Doc(FPDF):
    def footer(self):
        self.set_y(-15)
        self.set_font("ArialPl", "", 8)
        self.set_text_color(120, 120, 120)
        self.cell(0, 8, f"Strona {self.page_no()}/{{nb}} · NSM Studio", align="C")


def write_block(pdf: FPDF, text: str, h: float = 6):
    pdf.set_x(pdf.l_margin)
    pdf.multi_cell(pdf.epw, h, text)


def make_pdf(path: Path, title: str, blocks: list[tuple[str, str]]):
    pdf = Doc(format="A4")
    pdf.alias_nb_pages()
    pdf.set_auto_page_break(auto=True, margin=22)
    pdf.add_font("ArialPl", "", str(FONT))
    pdf.add_font("ArialPl", "B", str(FONT_B))
    pdf.add_page()
    pdf.set_margins(18, 18, 18)
    pdf.set_font("ArialPl", "B", 16)
    pdf.set_text_color(20, 20, 20)
    write_block(pdf, title, 9)
    pdf.ln(3)
    pdf.set_draw_color(30, 30, 30)
    pdf.set_line_width(0.4)
    y = pdf.get_y()
    pdf.line(pdf.l_margin, y, pdf.w - pdf.r_margin, y)
    pdf.ln(6)

    for kind, text in blocks:
        if kind == "h":
            pdf.ln(2)
            pdf.set_font("ArialPl", "B", 12)
            write_block(pdf, text, 7)
            pdf.set_font("ArialPl", "", 11)
            pdf.ln(1)
        elif kind == "b":
            pdf.set_font("ArialPl", "", 11)
            write_block(pdf, f"• {text}", 6)
        elif kind == "line":
            pdf.ln(2)
            pdf.set_draw_color(180, 180, 180)
            pdf.line(pdf.l_margin, pdf.get_y(), pdf.l_margin + 90, pdf.get_y())
            pdf.ln(5)
            pdf.set_font("ArialPl", "", 10)
            write_block(pdf, text, 5)
            pdf.ln(2)
        else:
            pdf.set_font("ArialPl", "", 11)
            write_block(pdf, text, 6)
            pdf.ln(1)

    pdf.output(str(path))
    print("wrote", path.name, path.stat().st_size)


make_pdf(
    OUT / "consent-v2026-01.pdf",
    "Zgoda na zabieg tatuażu",
    [
        ("p", "Wersja wzoru: consent-v2026-01"),
        (
            "p",
            "Dokument do podpisania przed zabiegiem tatuażu. Po wypełnieniu prześlij skan lub PDF "
            "w systemie rezerwacji albo podpisz na miejscu w studiu.",
        ),
        ("h", "Dane klienta"),
        ("p", "Imię i nazwisko: ...................................................."),
        ("p", "Data urodzenia: ........................  Nr dokumentu: ........................"),
        ("p", "Telefon / e-mail: ...................................................."),
        ("h", "Oświadczenie"),
        ("p", "Ja, niżej podpisany/a, oświadczam, że:"),
        ("b", "mam ukończone 18 lat i posiadam pełną zdolność do czynności prawnych;"),
        (
            "b",
            "zostałem/am poinformowany/a o charakterze zabiegu, możliwym bólu, gojeniu oraz ryzyku "
            "(m.in. infekcja, blizny, reakcja alergiczna, nierównomierne gojenie pigmentu);",
        ),
        ("b", "otrzymałem/am wskazówki pielęgnacji pozabiegowej i zobowiązuję się ich przestrzegać;"),
        ("b", "nie jestem pod wpływem alkoholu ani środków odurzających;"),
        ("b", "wyrażam świadomą zgodę na wykonanie tatuażu zgodnie z ustaleniami ze studiem."),
        ("h", "Motyw / lokalizacja"),
        ("p", "Opis / styl: ................................................................"),
        ("p", "Część ciała: ................................................................"),
        ("h", "Podpisy"),
        ("p", "Data: ........................"),
        ("line", "Podpis klienta"),
        ("line", "Podpis artysty / studia"),
    ],
)

make_pdf(
    OUT / "health-questionnaire-v2026-01.pdf",
    "Ankieta zdrowotna",
    [
        ("p", "Wersja wzoru: health-questionnaire-v2026-01"),
        (
            "p",
            "Ankieta zdrowotna jest poufna — dostęp mają klient, artysta sesji oraz administrator "
            "studia. Wypełnij przed zabiegiem; po podpisaniu prześlij plik online albo zostaw w studiu.",
        ),
        ("h", "Dane klienta"),
        ("p", "Imię i nazwisko: ...................................................."),
        ("p", "Data wypełnienia: ........................"),
        ("h", "Stan zdrowia — zaznacz TAK / NIE"),
        ("b", "Cukrzyca, zaburzenia krzepnięcia, hemofilia: TAK / NIE"),
        ("b", "Epilepsja, omdlenia, poważne choroby serca: TAK / NIE"),
        ("b", "Choroby zakaźne (np. WZW, HIV) — poinformuj artystę: TAK / NIE"),
        ("b", "Alergie (metale, lateks, środki dezynfekcyjne, barwniki): TAK / NIE"),
        ("p", "Jakie: ................................................................"),
        ("b", "Przyjmowane leki (antykoagulanty, immunosupresja, retinoidy itp.): TAK / NIE"),
        ("p", "Jakie: ................................................................"),
        ("b", "Ciąża lub karmienie piersią: TAK / NIE"),
        ("b", "Problemy skórne w miejscu zabiegu (egzema, łuszczyca, świeże blizny): TAK / NIE"),
        ("b", "Skłonność do keloidów / przerostu blizn: TAK / NIE"),
        ("h", "Dodatkowe informacje"),
        ("p", "Inne istotne uwagi dla artysty:"),
        ("p", "........................................................................"),
        ("p", "........................................................................"),
        ("h", "Oświadczenie"),
        (
            "p",
            "Potwierdzam, że podane informacje są prawdziwe i aktualne. Rozumiem, że zatajenie "
            "stanu zdrowia może zwiększyć ryzyko powikłań.",
        ),
        ("p", "Data: ........................"),
        ("line", "Podpis klienta"),
    ],
)
