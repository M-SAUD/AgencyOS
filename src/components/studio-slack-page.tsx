import { ExternalLink } from "lucide-react";
import { Button } from "./ui/button";
import { useResource } from "./studio-pages-shared";

export function SlackLink({ org }: { org: string }) {
  const r = useResource<{ channels: { slack_url?: string } }>(
    `/api/orgs/${org}/channels`,
    { channels: {} },
  );
  return r.data.channels?.slack_url ? (
    <Button asChild variant="outline">
      <a href={r.data.channels.slack_url} target="_blank" rel="noreferrer">
        Open Slack <ExternalLink size={14} />
      </a>
    </Button>
  ) : null;
}
