import zipfile
from io import BytesIO

from docx import Document
from docx.opc.exceptions import PackageNotFoundError
from docx.table import Table
from docx.text.paragraph import Paragraph
from pypdf import PdfReader
from pypdf.errors import PdfReadError

from ..models import ExerciseCreate, ImportParseResult
from .numbering import DocxNumbering, NUMBERED_TASK
from .ollama_parser import OllamaParseError, parse_tasks_with_ollama


MAX_UPLOAD_BYTES = 20 * 1024 * 1024
MAX_DOCX_EXPANDED_BYTES = 100 * 1024 * 1024
MAX_DOCX_ENTRIES = 10_000
MAX_PDF_PAGES = 100
MAX_IMPORTED_DRAFTS = 100

def extract_docx_text(content: bytes) -> list[str]:
    try:
        with zipfile.ZipFile(BytesIO(content)) as archive:
            if len(archive.infolist()) > MAX_DOCX_ENTRIES:
                raise ValueError("Dokument DOCX obsahuje priveľa vnútorných položiek.")
            if sum(item.file_size for item in archive.infolist()) > MAX_DOCX_EXPANDED_BYTES:
                raise ValueError("Rozbalený dokument DOCX prekračuje povolenú veľkosť.")
    except zipfile.BadZipFile as error:
        raise ValueError("Súbor nie je platný dokument DOCX.") from error

    try:
        document = Document(BytesIO(content))
    except (PackageNotFoundError, zipfile.BadZipFile) as error:
        raise ValueError("Súbor nie je platný dokument DOCX.") from error

    numbering = DocxNumbering(document)

    def paragraph_text(paragraph: Paragraph) -> str:
        text = paragraph.text.strip()
        if not text:
            return ""
        marker = numbering.marker_for(paragraph)
        if marker and not NUMBERED_TASK.match(text):
            return f"{marker}{text}"
        return text

    paragraphs: list[str] = []
    for block in document.iter_inner_content():
        if isinstance(block, Paragraph):
            text = paragraph_text(block)
            if text:
                paragraphs.append(text)
        elif isinstance(block, Table):
            for row in block.rows:
                for cell in row.cells:
                    for paragraph in cell.paragraphs:
                        text = paragraph_text(paragraph)
                        if text:
                            paragraphs.append(text)
    return [paragraph for paragraph in paragraphs if paragraph]


def extract_pdf_text(content: bytes) -> tuple[list[str], list[str]]:
    try:
        reader = PdfReader(BytesIO(content), strict=False)
    except PdfReadError as error:
        raise ValueError("Dokument PDF sa nedá načítať.") from error

    if reader.is_encrypted:
        raise ValueError("Dokumenty PDF chránené heslom nie sú podporované.")
    if len(reader.pages) > MAX_PDF_PAGES:
        raise ValueError(f"Dokument PDF môže mať najviac {MAX_PDF_PAGES} strán.")

    paragraphs: list[str] = []
    pages_without_text = 0
    for page in reader.pages:
        page_text = page.extract_text() or ""
        lines = [line.strip() for line in page_text.splitlines() if line.strip()]
        if not lines:
            pages_without_text += 1
        paragraphs.extend(lines)

    warnings = []
    if pages_without_text:
        warnings.append(
            f"Z {pages_without_text} strán sa nepodarilo extrahovať text; naskenované strany vyžadujú OCR."
        )
    return paragraphs, warnings


def split_tasks(paragraphs: list[str]) -> list[str]:
    tasks: list[list[str]] = []
    for paragraph in paragraphs:
        match = NUMBERED_TASK.match(paragraph)
        if match:
            question = paragraph[match.end():].strip()
            tasks.append([question] if question else [])
        elif tasks:
            tasks[-1].append(paragraph)
    return ["\n".join(lines).strip() for lines in tasks if "\n".join(lines).strip()]


def parse_upload(
    filename: str,
    content: bytes,
    extension: str,
    use_ollama: bool = True,
) -> ImportParseResult:
    warnings = [
        "Importované úlohy sú návrhy. Pred uložením skontrolujte text, číslovanie, diagramy a matematický zápis."
    ]

    if extension == ".docx":
        paragraphs = extract_docx_text(content)
        warnings.append(
            "Vložené obrázky a objekty rovníc sa nemusia zobraziť v extrahovanom texte."
        )
    else:
        paragraphs, pdf_warnings = extract_pdf_text(content)
        warnings.extend(pdf_warnings)
        warnings.append(
            "Pri extrakcii textu z PDF sa môže zmeniť poradie stĺpcov alebo vynechať formátovanie rovníc a diagramy."
        )

    if use_ollama and any(NUMBERED_TASK.match(paragraph) for paragraph in paragraphs):
        try:
            task_texts, model = parse_tasks_with_ollama(paragraphs)
            warnings.append(
                f"Očíslované odseky úloh usporiadal lokálny model Ollama „{model}“. "
                "Pôvodný text zostal zachovaný; pred uložením skontrolujte každý návrh."
            )
        except OllamaParseError as error:
            task_texts = split_tasks(paragraphs)
            warnings.append(
                f"Spracovanie pomocou lokálneho Ollama sa nepodarilo dokončiť ({error}); "
                "použilo sa rozpoznávanie podľa číslovania."
            )
    else:
        task_texts = split_tasks(paragraphs)
    if not task_texts:
        warnings.append(
            'Nenašli sa žiadne očíslované úlohy. Importujú sa iba položky začínajúce číslom, '
            'napríklad „1.“ alebo „2)“; nečíslovaný text sa ignoruje.'
        )
    if len(task_texts) > MAX_IMPORTED_DRAFTS:
        task_texts = task_texts[:MAX_IMPORTED_DRAFTS]
        warnings.append(
            f"Zobrazuje sa iba prvých {MAX_IMPORTED_DRAFTS} nájdených úloh."
        )

    drafts = [
        ExerciseCreate(
            title=f"Úloha z importu {number}",
            prompt=task_text,
            topic="Bez témy",
            age_min=10,
            age_max=15,
            difficulty="medium",
            points=1,
            solution=None,
            tags=["imported"],
        )
        for number, task_text in enumerate(task_texts, start=1)
    ]
    return ImportParseResult(filename=filename, drafts=drafts, warnings=warnings)
