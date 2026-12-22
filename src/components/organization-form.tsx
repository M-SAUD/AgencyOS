import { useRef, useState, type FormEvent } from "react";
import { FormField } from "./app-shared";
import { WizardForm } from "./wizard-form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export function OrganizationForm({
  users,
  onSubmit,
}: {
  users: { id: string; display_name: string; email: string }[];
  onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  return (
    <WizardForm
      busy={saving}
      onSubmit={(event) => {
        event.preventDefault();
        if (submitting.current) return;
        submitting.current = true;
        setSaving(true);
        void onSubmit(event).finally(() => {
          submitting.current = false;
          setSaving(false);
        });
      }}
      submitLabel="Create client & send invitation"
      steps={[
        {
          title: "Client & owner",
          content: (
            <>
              <FormField label="Company name">
                <Input name="name" required minLength={2} />
              </FormField>
              <FormField label="Owner name">
                <Input name="ownerDisplayName" required />
              </FormField>
              <FormField label="Owner email">
                <Input name="ownerEmail" type="email" required />
              </FormField>
            </>
          ),
        },
        {
          title: "Studio contact",
          content: (
            <>
              <FormField label="Primary project manager">
                <select name="primaryPmUserId" required defaultValue="">
                  <option value="" disabled>
                    Select a PM
                  </option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.display_name}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Industry">
                <Input name="industry" />
              </FormField>
              <FormField label="Website">
                <Input name="websiteUrl" type="url" />
              </FormField>
            </>
          ),
        },
        {
          title: "Review & invite",
          content: (
            <>
              <FormField label="Setup reason">
                <Textarea name="reason" required minLength={3} />
              </FormField>
              <p className="studio-notice">
                After creating this client, open Agreements to assign a
                published product. One-off clients can create a project and
                receive a standalone agreement without a subscription.
              </p>
              <input type="hidden" name="subscriptionState" value="pending" />
            </>
          ),
        },
      ]}
    />
  );
}
