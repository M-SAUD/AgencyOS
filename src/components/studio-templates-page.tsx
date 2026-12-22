import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Card } from "./ui/card";
import { studioApi } from "@/lib/studio-api";
import { Field, Notice, Heading, useResource, useAction } from "./studio-pages-shared";

export function TemplatePage() {
  const r = useResource<{
      templates: {
        id: string;
        name: string;
        service: string;
        tasks_json: string;
      }[];
    }>("/api/templates", { templates: [] }),
    a = useAction(r.reload);
  return (
    <>
      <Heading
        title="Service templates"
        copy="Create reusable brief questions and task suggestions for PM review."
      />
      <Card className="settings-panel">
        <form
          className="form-grid"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void a.run(() =>
              studioApi("/api/templates", "POST", {
                name: f.get("name"),
                service: f.get("service"),
                questions: String(f.get("questions"))
                  .split("\n")
                  .filter(Boolean),
                tasks: String(f.get("tasks")).split("\n").filter(Boolean),
              }),
            );
          }}
        >
          <Field label="Template name">
            <Input name="name" required minLength={2} />
          </Field>
          <Field label="Service">
            <Input name="service" required />
          </Field>
          <Field label="Brief questions (one per line)">
            <Textarea name="questions" />
          </Field>
          <Field label="Suggested tasks (one per line)">
            <Textarea name="tasks" />
          </Field>
          <Button disabled={a.busy}>Save template</Button>
          {a.message && <Notice>{a.message}</Notice>}
        </form>
      </Card>
      {r.data.templates.map((t) => (
        <div className="record-card" key={t.id}>
          <h2>{t.name}</h2>
          <p>
            {t.service} · {JSON.parse(t.tasks_json).length} task drafts
          </p>
        </div>
      ))}
    </>
  );
}
