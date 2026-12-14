from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pathlib import Path
from uuid import uuid4
from openpyxl import Workbook, load_workbook
import pdfplumber

app = FastAPI(
    title="SmartDocs API",
    description="Smart PDF and Image to Excel Converter",
    version="1.1.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "https://smart-docs-ruby.vercel.app"
],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

BASE_DIR = Path(__file__).resolve().parent.parent
STORAGE_DIR = BASE_DIR / "storage"
CONVERTED_DIR = STORAGE_DIR / "converted"

STORAGE_DIR.mkdir(parents=True, exist_ok=True)
CONVERTED_DIR.mkdir(parents=True, exist_ok=True)

MAX_FILE_SIZE = 20 * 1024 * 1024
ALLOWED_EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg"}
EXCEL_MEDIA_TYPE = (
    "application/vnd.openxmlformats-officedocument."
    "spreadsheetml.sheet"
)


def safe_uploaded_pdf(saved_filename: str) -> Path:
    safe_name = Path(saved_filename).name
    if safe_name != saved_filename or Path(safe_name).suffix.lower() != ".pdf":
        raise HTTPException(status_code=400, detail="Invalid PDF filename.")
    pdf_path = STORAGE_DIR / safe_name
    if not pdf_path.is_file():
        raise HTTPException(status_code=404, detail="Uploaded PDF was not found.")
    return pdf_path


def converted_path_for(saved_filename: str) -> Path:
    pdf_path = safe_uploaded_pdf(saved_filename)
    return CONVERTED_DIR / f"{pdf_path.stem}.xlsx"


@app.get("/")
def home():
    return {"message": "Welcome to SmartDocs API", "status": "Running"}


@app.get("/health")
def health_check():
    return {"status": "Healthy", "project": "SmartDocs"}


@app.post("/upload")
async def upload_file(file: UploadFile = File(...)):
    original_name = file.filename or "uploaded-file"
    extension = Path(original_name).suffix.lower()

    if extension not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail="Only PDF, PNG, JPG and JPEG files are allowed."
        )

    try:
        content = await file.read(MAX_FILE_SIZE + 1)

        if not content:
            raise HTTPException(status_code=400, detail="Uploaded file is empty.")

        if len(content) > MAX_FILE_SIZE:
            raise HTTPException(
                status_code=413,
                detail="File size must not exceed 20 MB."
            )

        if extension == ".pdf" and not content.startswith(b"%PDF-"):
            raise HTTPException(status_code=400, detail="Invalid PDF file.")

        saved_filename = f"{uuid4().hex}{extension}"
        file_path = STORAGE_DIR / saved_filename
        file_path.write_bytes(content)

        return {
            "message": "File uploaded successfully",
            "original_filename": original_name,
            "saved_filename": saved_filename,
            "file_size": len(content),
            "status": "Success"
        }
    except OSError:
        raise HTTPException(
            status_code=500,
            detail="Could not save uploaded file."
        )
    finally:
        await file.close()


@app.post("/convert/{saved_filename}")
def convert_pdf_to_excel(saved_filename: str):
    pdf_path = safe_uploaded_pdf(saved_filename)
    output_path = CONVERTED_DIR / f"{pdf_path.stem}.xlsx"

    workbook = Workbook()
    workbook.remove(workbook.active)
    extracted_content = False

    try:
        with pdfplumber.open(pdf_path) as pdf:
            for page_number, page in enumerate(pdf.pages, start=1):
                sheet = workbook.create_sheet(title=f"Page {page_number}")
                tables = page.extract_tables()

                if tables:
                    for table in tables:
                        for row in table:
                            sheet.append([
                                str(cell).strip() if cell is not None else ""
                                for cell in row
                            ])
                            extracted_content = True
                        sheet.append([])
                else:
                    page_text = page.extract_text()
                    if page_text:
                        for line in page_text.splitlines():
                            sheet.append([line])
                            extracted_content = True
                    else:
                        sheet.append(["No readable text found on this page."])

        if not extracted_content:
            raise HTTPException(
                status_code=422,
                detail=(
                    "No selectable text found. This PDF may be scanned. "
                    "OCR is not enabled yet."
                )
            )

        workbook.save(output_path)

    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(
            status_code=422,
            detail=f"PDF conversion failed: {str(error)}"
        )
    finally:
        workbook.close()

    return {
        "message": "PDF converted to Excel successfully.",
        "saved_filename": saved_filename,
        "excel_filename": output_path.name,
        "status": "Completed"
    }


@app.get("/preview/{saved_filename}")
def preview_excel(saved_filename: str):
    output_path = converted_path_for(saved_filename)

    if not output_path.is_file():
        raise HTTPException(
            status_code=404,
            detail="Excel file not found. Convert this PDF first."
        )

    try:
        workbook = load_workbook(output_path, read_only=True, data_only=True)
        sheets = []

        for worksheet in workbook.worksheets:
            rows = []
            for row in worksheet.iter_rows(max_row=100, max_col=20, values_only=True):
                rows.append([
                    "" if value is None else str(value)
                    for value in row
                ])
            sheets.append({"name": worksheet.title, "rows": rows})

        workbook.close()
        return {
            "excel_filename": output_path.name,
            "sheets": sheets,
            "preview_limit": "First 100 rows and 20 columns per sheet"
        }
    except Exception as error:
        raise HTTPException(
            status_code=500,
            detail=f"Could not preview Excel file: {str(error)}"
        )


@app.get("/download/{saved_filename}")
def download_excel(saved_filename: str):
    output_path = converted_path_for(saved_filename)

    if not output_path.is_file():
        raise HTTPException(
            status_code=404,
            detail="Excel file not found. Convert this PDF first."
        )

    return FileResponse(
        path=output_path,
        media_type=EXCEL_MEDIA_TYPE,
        filename=output_path.name
    )
