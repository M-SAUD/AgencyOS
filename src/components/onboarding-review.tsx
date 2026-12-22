import { useEffect, useState } from "react";
import { ArrowDownUp, Check, Paperclip, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PrivateFileUpload } from "./private-file-upload";
import { answerValue } from "./app-shared";
import { CompactEmpty, formatBytes, formatDate } from "./app-utils";
import type { Onboarding, OnboardingFile } from "../app-types";

const ONBOARDING_CHECKLIST = [
  ["company_contact", "Company and main contact details are clear"],
  ["website_links", "Website and useful links have been reviewed"],
  ["business_goals", "Business goals and current priorities are understood"],
  ["brand_assets", "Brand assets, guidelines and references are ready"],
  ["communication_preferences", "Communication preferences are recorded"],
  ["existing_tools", "Existing tools and workspaces are noted"],
] as const;

export function OnboardingReviewForm({
  onboarding,
  saving,
  onSave,
  onComplete,
  onDownloadFile,
  onUploadFile,
}: {
  onboarding: Onboarding;
  saving: boolean;
  onSave: (checklist: Record<string, boolean>) => Promise<void>;
  onComplete: () => Promise<void>;
  onDownloadFile: (fileId: string, name: string) => void;
  onUploadFile: (file: File) => Promise<void>;
}) {
  const initialChecklist = Object.fromEntries(
    ONBOARDING_CHECKLIST.map(([key]) => [
      key,
      onboarding.checklist[key] ?? false,
    ]),
  );
  const [checklist, setChecklist] =
    useState<Record<string, boolean>>(initialChecklist);
  useEffect(() => {
    setChecklist(
      Object.fromEntries(
        ONBOARDING_CHECKLIST.map(([key]) => [
          key,
          onboarding.checklist[key] ?? false,
        ]),
      ),
    );
  }, [onboarding.id, JSON.stringify(onboarding.checklist)]);
  const matchesSaved = ONBOARDING_CHECKLIST.every(
    ([key]) => checklist[key] === onboarding.checklist[key],
  );
  const allComplete = ONBOARDING_CHECKLIST.every(([key]) => checklist[key]);
  const answerLabels: Record<string, string> = {
    companyName: "Company name",
    mainContact: "Main contact",
    website: "Website and links",
    businessGoals: "Business goals",
    priorities: "Current priorities",
    brandAssets: "Brand assets and guidelines",
    communicationPreferences: "Communication preferences",
    existingTools: "Existing tools and workspaces",
  };
  const answers = Object.entries(onboarding.answers)
    .filter(([key]) => key !== "setupStep")
    .map(([key, value]) => ({
      key,
      label: answerLabels[key] ?? key,
      value: answerValue(value),
    }))
    .filter((answer) => answer.value.trim());
  return (
    <div className="onboarding-review-form">
      <div className="review-client-context">
        <span className="eyebrow">CLIENT CONTEXT</span>
        <p>
          Review the client’s information with them, fill gaps together, then
          confirm each checklist item.
        </p>
      </div>
      <section
        className="review-answers"
        aria-label="Client onboarding answers"
      >
        {answers.length ? (
          answers.map((answer) => (
            <div className="review-answer" key={answer.key}>
              <strong>{answer.label}</strong>
              <p>{answer.value}</p>
            </div>
          ))
        ) : (
          <CompactEmpty
            title="No answers added yet"
            copy="Ask the client to save their company details before completing onboarding."
          />
        )}
      </section>
      <OnboardingFiles
        files={onboarding.files}
        onDownloadFile={onDownloadFile}
        onUploadFile={onUploadFile}
        canUpload
      />
      <div className="review-checklist">
        <span className="eyebrow">ONBOARDING CHECKLIST</span>
        {ONBOARDING_CHECKLIST.map(([key, label]) => (
          <label className="check-field review-check" key={key}>
            <input
              type="checkbox"
              disabled={saving}
              checked={Boolean(checklist[key])}
              onChange={(event) =>
                setChecklist((current) => ({
                  ...current,
                  [key]: event.target.checked,
                }))
              }
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
      <div className="review-actions">
        <Button variant="outline" disabled={saving} onClick={() => void onSave(checklist)}>
          Save checklist
        </Button>
        <Button
          onClick={() => void onComplete()}
          disabled={
            saving || !allComplete || !matchesSaved || onboarding.status !== "pm_review"
          }
        >
          Complete onboarding <Check size={14} />
        </Button>
      </div>
      <p className="form-footnote">
        <ShieldCheck size={14} />
        Complete only after you have reviewed the information with the client.
      </p>
    </div>
  );
}

export function OnboardingFiles({
  files = [],
  onDownloadFile,
  onUploadFile,
  canUpload = false,
}: {
  files?: OnboardingFile[];
  onDownloadFile: (fileId: string, name: string) => void;
  onUploadFile?: (file: File) => Promise<void>;
  canUpload?: boolean;
}) {
  if (!files.length && !canUpload) return null;
  return (
    <section
      className="onboarding-files"
      aria-labelledby="onboarding-files-title"
    >
      <div className="detail-section-heading">
        <div>
          <span className="eyebrow">BRAND & REFERENCE FILES</span>
          <h3 id="onboarding-files-title">Onboarding files</h3>
        </div>
        <span className="muted-label">{files.length} of 10 items</span>
      </div>
      {canUpload && onUploadFile && <PrivateFileUpload onUpload={onUploadFile} />}
      {files.length ? (
        <div className="file-list">
          {files.map((file) => (
            <div className="file-row" key={file.id}>
              <span className="file-icon">
                <Paperclip size={15} />
              </span>
              <span className="file-copy">
                <strong>{file.original_name}</strong>
                <small>
                  {formatBytes(file.byte_size)} · Added by {file.uploader_name}{" "}
                  · {formatDate(file.created_at)}
                </small>
              </span>
              <Badge variant="outline">File type checked</Badge>
              {file.scan_state === "clean" && (
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => onDownloadFile(file.id, file.original_name)}
                  aria-label={`Download ${file.original_name}`}
                >
                  <ArrowDownUp size={15} />
                </button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <CompactEmpty
          title="No archived onboarding files"
          copy="Share current references using links."
        />
      )}

    </section>
  );
}

