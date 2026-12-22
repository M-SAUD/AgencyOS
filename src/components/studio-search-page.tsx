import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { Input } from "./ui/input";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "./ui/dialog";
import { studioApi } from "@/lib/studio-api";

export function SearchDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [q, setQ] = useState(""),
    [results, setResults] = useState<
      { id: string; organization_id: string; title: string }[]
    >([]);
  useEffect(() => {
    const timer = setTimeout(() => {
      void studioApi<{ results: typeof results }>(
        `/api/search?q=${encodeURIComponent(q)}`,
      )
        .then((r) => setResults(r.results))
        .catch(() => setResults([]));
    }, 200);
    return () => clearTimeout(timer);
  }, [q]);
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <DialogContent className="studio-dialog">
        <DialogTitle>Search workspace</DialogTitle>
        <DialogDescription>Find requests you have access to.</DialogDescription>
        <Input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Type at least two letters…"
        />
        {results.map((r) => (
          <Link
            className="search-result"
            key={r.id}
            to={`/app/clients/${r.organization_id}/requests/${r.id}`}
            onClick={onClose}
          >
            {r.title}
            <ArrowRight size={15} />
          </Link>
        ))}
        {q.length > 1 && !results.length && <p>No matching requests.</p>}
      </DialogContent>
    </Dialog>
  );
}
