import { useState } from "react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
export function MilestoneFields() {
  const [rows, setRows] = useState([crypto.randomUUID()]);
  return (
    <div className="milestone-editor">
      <h3>Billing milestones</h3>
      <p>Amounts must total the agreed project price before tax.</p>
      {rows.map((id, i) => (
        <fieldset className="milestone-row form-grid" key={id}>
          <legend>Milestone {i + 1}</legend>
          <label className="form-field">
            Name
            <Input name="milestoneName" required maxLength={120} />
          </label>
          <div className="form-two-columns">
            <label className="form-field">
              Amount
              <Input
                name="milestoneAmount"
                type="number"
                min="0"
                step="0.01"
                required
              />
            </label>
            <label className="form-field">
              Due date
              <Input name="milestoneDate" type="date" required />
            </label>
          </div>
          <label className="form-field">
            Create invoice draft when
            <select name="milestoneTrigger">
              <option value="acceptance">Agreement is accepted</option>
              <option value="delivery">Project is delivered</option>
              <option value="manual">Admin marks milestone ready</option>
            </select>
          </label>
          <label className="form-field">
            Require payment before starting work?
            <select name="milestoneRequired">
              <option value="no">No</option>
              <option value="yes">Yes</option>
            </select>
          </label>
          {rows.length > 1 && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setRows(rows.filter((r) => r !== id))}
            >
              Remove milestone
            </Button>
          )}
        </fieldset>
      ))}
      <Button
        type="button"
        variant="outline"
        disabled={rows.length >= 30}
        onClick={() => setRows([...rows, crypto.randomUUID()])}
      >
        Add milestone
      </Button>
    </div>
  );
}
