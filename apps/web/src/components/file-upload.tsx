"use client";

import { useRef, useState } from "react";
import { Upload } from "lucide-react";

export function FileUpload() {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  function validate(file: File | undefined) {
    const issue = file && (!/\.(pdf|docx|txt)$/i.test(file.name) || !file.size)
      ? "Choose a non-empty PDF, DOCX or TXT file." : "";
    setError(issue);
    if (input.current) {
      if (issue) input.current.value = "";
      input.current.setCustomValidity(issue);
    }
    return !issue;
  }
  return <div className="upload-field" onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
    event.preventDefault();
    const files = event.dataTransfer.files;
    if (input.current && !input.current.closest("fieldset:disabled") && files.length === 1 && validate(files[0])) input.current.files = files;
  }}>
    <label><span className="flex items-center gap-2"><Upload size={17} aria-hidden="true" />Upload PDF, DOCX or TXT</span>
      <input type="file" name="file" accept=".pdf,.docx,.txt" ref={input} aria-describedby="file-help"
        onChange={(event) => validate(event.currentTarget.files?.[0])} />
    </label>
    <small id="file-help">Drop a file here or browse your device.</small>
    {error && <p role="alert">{error} <button className="text-link" type="button" onClick={() => validate(undefined)}>Clear file error</button></p>}
  </div>;
}
