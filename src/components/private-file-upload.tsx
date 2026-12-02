import { useState, type ChangeEvent } from "react";
import { Paperclip } from "lucide-react";

const maxBytes = 20 * 1024 * 1024;
const acceptedExtensions = new Set([
  ".jpg", ".jpeg", ".png", ".webp", ".gif", ".pdf", ".txt", ".csv", ".zip", ".docx", ".pptx",
]);
const accept = [...acceptedExtensions].join(",");

export function PrivateFileUpload({
  onUpload,
  disabled = false,
  label = "Add file",
}: {
  onUpload: (file: File) => Promise<void>;
  disabled?: boolean;
  label?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setError("");
    setMessage("");
    if (file.size < 1 || file.size > maxBytes) {
      setError("Files must be smaller than 20 MB.");
      return;
    }
    const extension = file.name.toLowerCase().slice(file.name.lastIndexOf("."));
    if (!acceptedExtensions.has(extension)) {
      setError("Choose a JPG, PNG, WebP, GIF, PDF, TXT, CSV, ZIP, DOCX or PPTX file.");
      return;
    }
    setBusy(true);
    try {
      await onUpload(file);
      setMessage("File added. It was not malware-scanned.");
    } catch (cause) {
      setError(uploadError(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="private-file-upload">
      <label className="client-logo-upload-button">
        <Paperclip size={14} aria-hidden="true" />
        {busy ? "Adding file…" : label}
        <input
          aria-label={label}
          type="file"
          accept={accept}
          disabled={disabled || busy}
          onChange={(event) => void upload(event)}
        />
      </label>
      <small>One file at a time · up to 20 MB · 10 files per record · not malware-scanned</small>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
    </div>
  );
}

function uploadError(cause: unknown): string {
  const code = cause instanceof Error ? cause.message : "";
  if (code === "file_uploads_disabled") return "Uploads are temporarily paused by the studio.";
  if (code === "file_count_limit_reached") return "This record already has the maximum of 10 files.";
  if (code === "upload_size_not_allowed") return "This file is larger than the allowed 20 MB.";
  if (code === "file_extension_not_allowed") return "The file extension does not match an allowed file type.";
  if (code === "file_type_not_allowed") return "That file type is not supported.";
  if (code === "file_signature_mismatch") return "The file contents do not match the selected type.";
  if (code === "upload_storage_unavailable") return "Private file storage is temporarily unavailable.";
  return "The file could not be added. Try again or contact your project manager.";
}
