import { useRef, useState } from "react";
import "./App.css";

const API_URL = "https://smartdocs-2i1w.onrender.com";
const menu = [
  { icon: "▦", name: "Dashboard" },
  { icon: "▤", name: "PDF to Excel" },
  { icon: "▧", name: "Image to Excel" },
  { icon: "▥", name: "Bank Statement" },
  { icon: "▣", name: "Bill & Invoice" },
  { icon: "⇄", name: "PDF Tools" },
];

type FileStatus = "Uploaded" | "Processing" | "Completed" | "Failed";

type UploadedFile = {
  id: string;
  name: string;
  savedName: string;
  size: number;
  date: string;
  status: FileStatus;
  error?: string;
};

type UploadResponse = {
  original_filename: string;
  saved_filename: string;
  file_size: number;
  status: string;
};

type PreviewData = {
  excel_filename: string;
  sheets: { name: string; rows: string[][] }[];
  preview_limit: string;
};

function App() {
  const [active, setActive] = useState("Dashboard");
  const [uploadedFiles, setUploadedFiles] = useState<UploadedFile[]>([]);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState<"success" | "error" | "info">("info");
  const [showHistory, setShowHistory] = useState(false);
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [convertingIds, setConvertingIds] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);

  const totalSize = uploadedFiles.reduce((total, file) => total + file.size, 0);
  const storageMB = (totalSize / (1024 * 1024)).toFixed(2);
  const completedCount = uploadedFiles.filter((file) => file.status === "Completed").length;

  const showMessage = (
    text: string,
    type: "success" | "error" | "info" = "info"
  ) => {
    setMessage(text);
    setMessageType(type);
  };

  const openTool = (tool: string) => {
    setActive(tool);
    setShowHistory(tool === "Conversion History");
    setMessage(
      tool !== "Dashboard" && tool !== "Conversion History" && tool !== "Settings"
        ? `${tool} निवडले आहे. PDF फाइल Upload करा.`
        : ""
    );
  };

  const uploadFiles = async (selected: FileList | File[] | null) => {
    if (!selected || selected.length === 0) return;

    const files = Array.from(selected);
    const allowedExtensions = [".pdf", ".jpg", ".jpeg", ".png"];
    const maxSize = 20 * 1024 * 1024;

    setUploading(true);
    setMessage("");
    let successCount = 0;
    let errorCount = 0;
    const errors: string[] = [];

    for (const file of files) {
      const extension = file.name.substring(file.name.lastIndexOf(".")).toLowerCase();

      if (!allowedExtensions.includes(extension)) {
        errorCount++;
        errors.push(`${file.name}: Unsupported file format.`);
        continue;
      }

      if (file.size === 0 || file.size > maxSize) {
        errorCount++;
        errors.push(`${file.name}: रिकामी फाइल किंवा 20 MB पेक्षा मोठी.`);
        continue;
      }

      const formData = new FormData();
      formData.append("file", file);

      try {
        const response = await fetch(`${API_URL}/upload`, {
          method: "POST",
          body: formData,
        });
        const result = await response.json();

        if (!response.ok) {
          throw new Error(result.detail || "Upload अयशस्वी झाले.");
        }

        const data = result as UploadResponse;
        const newFile: UploadedFile = {
          id: `${Date.now()}-${Math.random()}`,
          name: data.original_filename,
          savedName: data.saved_filename,
          size: data.file_size,
          date: new Date().toLocaleString("en-IN"),
          status: "Uploaded",
        };

        setUploadedFiles((old) => [newFile, ...old]);
        successCount++;
      } catch (error) {
        errorCount++;
        errors.push(
          `${file.name}: ${error instanceof Error ? error.message : "Upload error"}`
        );
      }
    }

    setUploading(false);
    if (successCount && !errorCount) {
      showMessage(`${successCount} फाइल यशस्वीपणे Upload झाली! आता Convert to Excel करा.`, "success");
    } else if (successCount && errorCount) {
      showMessage(`${successCount} फाइल Upload झाली. ${errorCount} फाइल अयशस्वी. ${errors.join(" | ")}`, "info");
    } else if (errorCount) {
      showMessage(errors.join(" | "), "error");
    }

    if (fileInput.current) fileInput.current.value = "";
  };

  const chooseFiles = () => {
    if (!uploading) fileInput.current?.click();
  };

  const convertToExcel = async (file: UploadedFile) => {
    if (!file.savedName.toLowerCase().endsWith(".pdf")) {
      showMessage("सध्या Excel conversion फक्त PDF साठी सुरू आहे. Image OCR पुढील टप्प्यात जोडू.", "info");
      return;
    }

    setConvertingIds((old) => [...old, file.id]);
    setUploadedFiles((old) =>
      old.map((item) => item.id === file.id ? { ...item, status: "Processing", error: undefined } : item)
    );
    showMessage(`${file.name} Excel मध्ये Convert होत आहे...`, "info");

    try {
      const response = await fetch(
        `${API_URL}/convert/${encodeURIComponent(file.savedName)}`,
        { method: "POST" }
      );
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.detail || "Conversion अयशस्वी झाले.");
      }

      setUploadedFiles((old) =>
        old.map((item) => item.id === file.id ? { ...item, status: "Completed" } : item)
      );
      showMessage(`${file.name} यशस्वीपणे Excel मध्ये Convert झाली! आता Preview किंवा Download करा.`, "success");
    } catch (error) {
      const errorText = error instanceof Error ? error.message : "Conversion failed";
      setUploadedFiles((old) =>
        old.map((item) => item.id === file.id
          ? { ...item, status: "Failed", error: errorText }
          : item)
      );
      showMessage(errorText, "error");
    } finally {
      setConvertingIds((old) => old.filter((id) => id !== file.id));
    }
  };

  const downloadExcel = async (file: UploadedFile) => {
    try {
      const response = await fetch(
        `${API_URL}/download/${encodeURIComponent(file.savedName)}`
      );
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.detail || "Download अयशस्वी झाले.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${file.name.replace(/\.pdf$/i, "")}.xlsx`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      showMessage("Excel फाइल Download सुरू झाले.", "success");
    } catch (error) {
      showMessage(error instanceof Error ? error.message : "Download failed", "error");
    }
  };

  const previewExcel = async (file: UploadedFile) => {
    setPreviewLoading(true);
    try {
      const response = await fetch(
        `${API_URL}/preview/${encodeURIComponent(file.savedName)}`
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.detail || "Preview उपलब्ध नाही.");
      setPreview(result as PreviewData);
    } catch (error) {
      showMessage(error instanceof Error ? error.message : "Preview failed", "error");
    } finally {
      setPreviewLoading(false);
    }
  };

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const statusColor = (status: FileStatus) => {
    if (status === "Completed") return "#16804a";
    if (status === "Failed") return "#c62828";
    if (status === "Processing") return "#2454a6";
    return "#777";
  };

  const renderFileActions = (file: UploadedFile) => (
    <div className="file-actions" style={{ display: "flex", gap: 7, flexWrap: "wrap", marginTop: 9 }}>
      {file.status === "Completed" ? (
        <>
          <button className="browse-btn" style={{ padding: "7px 11px", fontSize: 12 }}
            onClick={() => previewExcel(file)} disabled={previewLoading}>
            Preview Excel
          </button>
          <button className="browse-btn" style={{ padding: "7px 11px", fontSize: 12, background: "#16804a" }}
            onClick={() => downloadExcel(file)}>
            ↓ Download Excel
          </button>
        </>
      ) : (
        <button className="browse-btn" style={{ padding: "7px 11px", fontSize: 12 }}
          onClick={() => convertToExcel(file)}
          disabled={file.status === "Processing" || convertingIds.includes(file.id) || !file.savedName.toLowerCase().endsWith(".pdf")}>
          {file.status === "Processing" ? "Converting..." : file.status === "Failed" ? "Try Again" : "Convert to Excel"}
        </button>
      )}
      {file.error && <small style={{ color: "#c62828", width: "100%" }}>{file.error}</small>}
    </div>
  );

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">S</div>
          <div><h2>SmartDocs</h2><span>SMART DOCUMENT PLATFORM</span></div>
        </div>
        <div className="menu-label">WORKSPACE</div>
        <nav>
          {menu.map((item) => (
            <button key={item.name} className={`menu-item ${active === item.name ? "active" : ""}`}
              onClick={() => openTool(item.name)}>
              <span className="menu-icon">{item.icon}</span>{item.name}
              {item.name === "Dashboard" && <span className="active-dot" />}
            </button>
          ))}
        </nav>
        <div className="menu-label second-label">MANAGEMENT</div>
        <nav>
          {["Conversion History", "Settings"].map((name, i) => (
            <button key={name} className={`menu-item ${active === name ? "active" : ""}`}
              onClick={() => openTool(name)}>
              <span className="menu-icon">{i === 0 ? "◷" : "⚙"}</span>{name}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-icon">?</div><strong>Need help?</strong>
          <p>Our team is here to help you.</p>
          <button className="support-btn" onClick={() => showMessage("Support सुविधा पुढील टप्प्यात जोडणार आहोत.", "info")}>Get Support ↗</button>
          <div className="version">SMARTDOCS VERSION 1.1</div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div><div className="breadcrumb">Workspace / <b>{active}</b></div></div>
          <div className="top-actions">
            <span className="online"><i /> Backend connected when API is running</span>
            <div className="avatar">U</div>
            <div className="user-info"><strong>My Account</strong><span>Free Plan</span></div>
          </div>
        </header>

        <section className="content">
          <div className="welcome">
            <div>
              <div className="eyebrow">YOUR DOCUMENT WORKSPACE</div>
              <h1>{active === "Dashboard" ? "Welcome to SmartDocs" : active}</h1>
              <p>Convert documents into structured, editable data — effortlessly.</p>
            </div>
            <div className="date-chip">✦ &nbsp; Smart document processing</div>
          </div>

          {message && (
            <div style={{
              padding: "13px 16px", marginBottom: 18, borderRadius: 10,
              background: messageType === "success" ? "#e8f8ef" : messageType === "error" ? "#fff0f0" : "#eef4ff",
              color: messageType === "success" ? "#167b45" : messageType === "error" ? "#c62828" : "#2454a6",
              fontSize: 14
            }}>{message}</div>
          )}

          <div className="stats">
            <div className="stat-card"><div className="stat-top"><span>Total Conversions</span><b className="stat-icon purple">⇄</b></div><h2>{completedCount}</h2><p>Documents converted</p></div>
            <div className="stat-card"><div className="stat-top"><span>Files Uploaded</span><b className="stat-icon blue">▤</b></div><h2>{uploadedFiles.length}</h2><p>Documents uploaded</p></div>
            <div className="stat-card"><div className="stat-top"><span>Successful Jobs</span><b className="stat-icon green">✓</b></div><h2>{completedCount}</h2><p>Successfully processed</p></div>
            <div className="stat-card"><div className="stat-top"><span>Storage Used</span><b className="stat-icon orange">▣</b></div><h2>{storageMB} MB</h2><p>Temporary storage</p></div>
          </div>

          <div className="section-heading"><div><h2>Start a new conversion</h2><p>Choose a tool or upload your document below.</p></div></div>
          <div className="tools-grid">
            {[
              ["▤", "PDF to Excel", "Extract tables and data into Excel.", "purple"],
              ["▧", "Image to Excel", "Convert photos and scanned tables.", "blue"],
              ["▥", "Bank Statement", "Organize transactions into columns.", "green"],
              ["▣", "Bill & Invoice", "Extract GST, items and invoice details.", "orange"],
            ].map(([icon, title, description, color]) => (
              <button className="tool-card" key={title} onClick={() => { openTool(title); chooseFiles(); }}>
                <div className={`tool-icon ${color}`}>{icon}</div><h3>{title}</h3><p>{description}</p>
                <span className="tool-link">Open tool <b>→</b></span>
              </button>
            ))}
          </div>

          <div className="bottom-grid">
            <section className="upload-card">
              <div className="section-heading"><div><h2>Upload your documents</h2><p>PDF, JPG, PNG and JPEG supported. Maximum 20 MB per file.</p></div></div>
              <div className={`drop-zone ${dragging ? "dragging" : ""}`}
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => { e.preventDefault(); setDragging(false); uploadFiles(e.dataTransfer.files); }}>
                <div className="upload-icon">↑</div><h3>Drag & drop your files here</h3>
                <p>or click below to browse your computer</p>
                <button className="browse-btn" onClick={chooseFiles} disabled={uploading}>{uploading ? "Uploading..." : "Browse Files"}</button>
                <input ref={fileInput} type="file" multiple accept=".pdf,.jpg,.jpeg,.png" hidden
                  onChange={(e) => uploadFiles(e.target.files)} />
                <span className="file-note">SUPPORTED FORMATS: PDF, JPG, PNG, JPEG</span>
              </div>
              {uploading && <p style={{ color: "#3155a5", marginTop: 15 }}>Files are uploading to SmartDocs Backend...</p>}
              {uploadedFiles.length > 0 && (
                <div className="selected-files">
                  <strong>Uploaded files ({uploadedFiles.length})</strong>
                  {uploadedFiles.map((file) => (
                    <div className="file-row" key={file.id} style={{ alignItems: "flex-start" }}>
                      <span>📄</span>
                      <div className="file-name" style={{ flex: 1, minWidth: 0 }}>
                        {file.name}
                        <small style={{ display: "block", color: statusColor(file.status) }}>
                          {file.status} · {formatSize(file.size)}
                        </small>
                        {renderFileActions(file)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="activity-card">
              <div className="activity-heading">
                <div><h2>{active === "Conversion History" || showHistory ? "Uploaded File History" : "Recent activity"}</h2><p>Convert, preview and download your Excel files.</p></div>
                <button onClick={() => { setShowHistory(!showHistory); setActive("Conversion History"); }}>View all →</button>
              </div>
              {uploadedFiles.length === 0 ? (
                <div className="empty-state"><div className="empty-icon">◷</div><strong>No activity yet</strong><p>Your uploaded documents will appear here.</p></div>
              ) : (
                <div className="selected-files">
                  {uploadedFiles.slice(0, showHistory ? undefined : 5).map((file) => (
                    <div className="file-row" key={file.id} style={{ alignItems: "flex-start" }}>
                      <span>📄</span>
                      <div className="file-name" style={{ flex: 1, minWidth: 0 }}>
                        {file.name}
                        <small style={{ display: "block", color: statusColor(file.status) }}>
                          {file.date} · {file.status}
                        </small>
                        {renderFileActions(file)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <footer><span>© 2026 SmartDocs. All rights reserved.</span><span>SMART DOCUMENTS. SMARTER WORK.</span></footer>
        </section>
      </main>

      {preview && (
        <div onClick={() => setPreview(null)} style={{
          position: "fixed", inset: 0, background: "rgba(10,18,35,.62)", zIndex: 1000,
          display: "flex", alignItems: "center", justifyContent: "center", padding: 20
        }}>
          <div onClick={(e) => e.stopPropagation()} style={{
            background: "#fff", borderRadius: 14, width: "min(1000px, 96vw)",
            maxHeight: "85vh", overflow: "auto", padding: 22, color: "#202938"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
              <div><h2 style={{ margin: 0 }}>Excel Preview</h2><p style={{ margin: "6px 0 14px" }}>{preview.excel_filename} · {preview.preview_limit}</p></div>
              <button className="browse-btn" onClick={() => setPreview(null)}>Close ✕</button>
            </div>
            {preview.sheets.map((sheet) => (
              <div key={sheet.name} style={{ marginBottom: 22 }}>
                <h3>{sheet.name}</h3>
                <div style={{ overflowX: "auto" }}>
                  <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13 }}>
                    <tbody>
                      {sheet.rows.map((row, rowIndex) => (
                        <tr key={rowIndex}>
                          {row.map((cell, cellIndex) => (
                            <td key={cellIndex} style={{ border: "1px solid #dce2eb", padding: "7px 9px", minWidth: 90 }}>
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
