type WorkflowNotificationType =
  | "request_submitted"
  | "client_info_requested"
  | "brief_ready"
  | "deliverable_shared"
  | "client_decision"
  | "task_assigned"
  | "task_returned"
  | "task_blocked"
  | "request_delivered"
  | "invoice_issued"
  | "payment_recorded"
  | "permission_changed";

export type WorkflowNotificationEvent = {
  type: WorkflowNotificationType;
  organizationId: string;
  requestId?: string;
  invoiceId?: string;
  paymentId?: string;
  memberUserId?: string;
  eventId: string;
  expectedStatus?: string;
  expectedVersion?: number;
  taskId?: string;
  taskAssignmentId?: string;
  decision?: "approved" | "revision_requested";
};

export function queueWorkflowNotification(
  db: D1Database,
  event: WorkflowNotificationEvent,
): D1PreparedStatement[] {
  let recipients: string;
  let recipientBindings: unknown[];
  let title: string;
  let body: string;
  const isBillingEvent = event.type === "invoice_issued" || event.type === "payment_recorded";

  switch (event.type) {
    case "request_submitted":
      recipients = `SELECT pm_user_id AS user_id, 'pm' AS audience
        FROM pm_assignments WHERE organization_id=? AND assignment_role='primary' AND ends_at IS NULL`;
      recipientBindings = [event.organizationId];
      title = "New client request";
      body = "A client request is ready for review.";
      break;
    case "client_info_requested":
      recipients = `SELECT user_id, 'client' AS audience FROM memberships
        WHERE organization_id=? AND (client_role='owner' OR can_submit=1)`;
      recipientBindings = [event.organizationId];
      title = "Information needed";
      body = "Your project manager needs more information on a request.";
      break;
    case "brief_ready":
      recipients = `SELECT user_id, 'client' AS audience FROM memberships
        WHERE organization_id=? AND (client_role='owner' OR can_approve=1)
          AND EXISTS (SELECT 1 FROM approvals a WHERE a.id=? AND a.organization_id=memberships.organization_id
            AND a.request_id=? AND a.approval_kind='first_brief' AND a.state='pending')`;
      recipientBindings = [event.organizationId];
      recipientBindings.push(event.eventId, event.requestId);
      title = "Brief ready for approval";
      body = "A project brief is ready for your review.";
      break;
    case "deliverable_shared":
      recipients = `SELECT user_id, 'client' AS audience FROM memberships
        WHERE organization_id=? AND (client_role='owner' OR can_approve=1)
          AND EXISTS (SELECT 1 FROM approvals a WHERE a.id=? AND a.organization_id=memberships.organization_id
            AND a.request_id=? AND a.approval_kind='deliverable' AND a.state='pending')`;
      recipientBindings = [event.organizationId, event.eventId, event.requestId];
      title = "Work ready for review";
      body = "Your project manager shared work for your review.";
      break;
    case "client_decision":
      recipients = `SELECT pm_user_id AS user_id, 'pm' AS audience
          FROM pm_assignments WHERE organization_id=? AND ends_at IS NULL
            AND EXISTS (SELECT 1 FROM approvals approval WHERE approval.id=?
              AND approval.organization_id=pm_assignments.organization_id AND approval.request_id=?
              AND approval.state=?)
        UNION
        SELECT DISTINCT a.specialist_user_id AS user_id, 'specialist' AS audience
          FROM task_assignments a JOIN specialist_tasks t
            ON t.organization_id=a.organization_id AND t.id=a.task_id
          WHERE a.organization_id=? AND t.request_id=? AND a.ended_at IS NULL
            AND EXISTS (SELECT 1 FROM approvals approval WHERE approval.id=?
              AND approval.organization_id=a.organization_id AND approval.request_id=t.request_id
              AND approval.state=?)`;
      recipientBindings = [event.organizationId, event.eventId, event.requestId, event.decision ?? "approved",
        event.organizationId, event.requestId, event.eventId, event.decision ?? "approved"];
      title = "Client decision recorded";
      body = "A client decision is ready in your workspace.";
      break;
    case "task_assigned":
      recipients = `SELECT specialist_user_id AS user_id, 'specialist' AS audience
        FROM task_assignments WHERE organization_id=? AND id=? AND ended_at IS NULL`;
      recipientBindings = [event.organizationId, event.taskAssignmentId ?? ""];
      title = "Task assigned";
      body = "A task is ready in your workspace.";
      break;
    case "task_returned":
      recipients = `SELECT DISTINCT a.specialist_user_id AS user_id, 'specialist' AS audience
        FROM task_assignments a JOIN specialist_tasks t
          ON t.organization_id=a.organization_id AND t.id=a.task_id
        WHERE a.organization_id=? AND t.request_id=? AND t.status='in_progress' AND a.ended_at IS NULL`;
      recipientBindings = [event.organizationId, event.requestId];
      title = "Revision work returned";
      body = "A request was returned to production. Review the task in your workspace.";
      break;
    case "task_blocked":
      recipients = `SELECT pm_user_id AS user_id, 'pm' AS audience
        FROM pm_assignments WHERE organization_id=? AND assignment_role='primary' AND ends_at IS NULL
          AND EXISTS (SELECT 1 FROM specialist_tasks t WHERE t.organization_id=? AND t.id=?
            AND t.request_id=? AND t.status='blocked' AND t.mutation_id=?)`;
      recipientBindings = [event.organizationId, event.organizationId, event.taskId ?? "", event.requestId, event.eventId];
      title = "Task blocked";
      body = "A specialist marked a task as blocked.";
      break;
    case "request_delivered":
      recipients = `SELECT user_id, 'client' AS audience FROM memberships WHERE organization_id=?`;
      recipientBindings = [event.organizationId];
      title = "Request delivered";
      body = "Your project manager marked a request as delivered.";
      break;
    case "invoice_issued":
    case "payment_recorded":
      recipients = `SELECT m.user_id, 'billing' AS audience,
          json_extract(s.details_json,'$.billingEmail') AS email
        FROM memberships m JOIN company_settings s ON s.scope_id=m.organization_id
        WHERE m.organization_id=? AND (m.client_role='owner' OR m.can_manage_billing=1)
          AND trim(COALESCE(json_extract(s.details_json,'$.billingEmail'),''))<>''`;
      recipientBindings = [event.organizationId];
      title = event.type === "invoice_issued" ? "Invoice issued" : "Payment recorded";
      body = event.type === "invoice_issued"
        ? "A new invoice is available in your billing workspace."
        : "A payment was recorded for an invoice in your billing workspace.";
      break;
    case "permission_changed":
      recipients = `SELECT user_id, 'client_owner' AS audience FROM memberships
          WHERE organization_id=? AND client_role='owner'
        UNION
        SELECT id AS user_id, 'studio_admin' AS audience FROM app_users
          WHERE global_role IN ('admin','super_admin') AND disabled_at IS NULL`;
      recipientBindings = [event.organizationId];
      title = "Workspace member permissions changed";
      body = "A client workspace member's permissions were updated.";
      break;
  }

  const currentRecord = `current_record AS (${isBillingEvent
    ? `SELECT id FROM invoices WHERE organization_id=? AND id=? AND state='issued'
        ${event.type === "payment_recorded" ? "AND EXISTS (SELECT 1 FROM invoice_payments p WHERE p.id=? AND p.invoice_id=invoices.id)" : ""}`
    : event.type === "permission_changed"
      ? `SELECT organization_id AS id FROM memberships
          WHERE organization_id=? AND user_id=? AND changes()>0`
      : `SELECT id FROM requests WHERE organization_id=? AND id=? AND deleted_at IS NULL
        AND (? IS NULL OR status=?) AND (? IS NULL OR version=?)`})`;
  const commonBindings = [
    ...(isBillingEvent
      ? [event.organizationId, event.invoiceId ?? "", ...(event.type === "payment_recorded" ? [event.paymentId ?? ""] : [])]
      : event.type === "permission_changed"
        ? [event.organizationId, event.memberUserId ?? ""]
        : [event.organizationId, event.requestId ?? "", event.expectedStatus ?? null, event.expectedStatus ?? null,
          event.expectedVersion ?? null, event.expectedVersion ?? null]),
    ...recipientBindings,
  ];
  const audience = `${currentRecord}, recipients AS (${recipients}), eligible AS (
    SELECT recipients.user_id, recipients.audience, ${isBillingEvent ? "recipients.email" : "users.email"} AS email
    FROM recipients JOIN app_users users ON users.id=recipients.user_id
    JOIN current_record ON 1=1 WHERE users.disabled_at IS NULL
  )`;

  let cleanup: D1PreparedStatement | undefined;
  if (event.expectedVersion !== undefined && event.type === "request_submitted") {
    cleanup = db.prepare(`DELETE FROM notifications
      WHERE organization_id=? AND request_id=?
        AND event_key=('pm-review:'||?||':'||?||':'||notifications.user_id)
        AND NOT EXISTS (SELECT 1 FROM pm_assignments p
          WHERE p.organization_id=? AND p.pm_user_id=notifications.user_id
            AND p.assignment_role='primary' AND p.ends_at IS NULL)`)
      .bind(event.organizationId, event.requestId, event.requestId, String(event.expectedVersion), event.organizationId);
  } else if (event.expectedVersion !== undefined && event.type === "client_decision") {
    cleanup = db.prepare(`DELETE FROM notifications
      WHERE organization_id=? AND request_id=? AND (
        event_key=('request:'||?||':version:'||?||':'||notifications.user_id)
        OR (event_key=('pm-review:'||?||':'||?||':'||notifications.user_id) AND NOT EXISTS (
          SELECT 1 FROM pm_assignments p WHERE p.organization_id=?
            AND p.pm_user_id=notifications.user_id AND p.ends_at IS NULL
        ))
      )`)
      .bind(event.organizationId, event.requestId, event.requestId, String(event.expectedVersion),
        event.requestId, String(event.expectedVersion), event.organizationId);
  } else if (event.expectedVersion !== undefined && ["client_info_requested", "brief_ready", "deliverable_shared", "request_delivered"].includes(event.type)) {
    cleanup = db.prepare(`DELETE FROM notifications
      WHERE organization_id=? AND request_id=?
        AND event_key=('request:'||?||':version:'||?||':'||notifications.user_id)
        AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.organization_id=?
          AND m.user_id=notifications.user_id
          AND CASE WHEN ?='client_info_requested' THEN (client_role='owner' OR can_submit=1)
            WHEN ? IN ('brief_ready','deliverable_shared') THEN (client_role='owner' OR can_approve=1)
            ELSE 1 END)`)
      .bind(event.organizationId, event.requestId, event.requestId, String(event.expectedVersion),
        event.organizationId, event.type, event.type);
  }

  const notificationKey = isBillingEvent
    ? "'billing:'||?||':'||?||':'||?||':'||eligible.user_id"
    : event.type === "task_assigned"
    ? "?"
    : event.type === "request_submitted"
      ? "'pm-review:'||?||':'||?||':'||eligible.user_id"
      : ["client_info_requested", "brief_ready", "deliverable_shared", "request_delivered"].includes(event.type)
        ? "'request:'||?||':version:'||?||':'||eligible.user_id"
        : event.type === "client_decision"
          ? "CASE WHEN eligible.audience='pm' THEN 'pm-review:'||?||':'||?||':'||eligible.user_id ELSE 'workflow:'||?||':'||?||':'||eligible.user_id END"
          : event.type === "permission_changed"
            ? "'permission:'||?||':'||eligible.user_id"
            : "'workflow:'||?||':'||?||':'||eligible.user_id";
  const notificationKeyBindings = isBillingEvent
    ? [event.invoiceId ?? "", event.type, event.eventId]
    : event.type === "task_assigned"
    ? [`assignment:${event.taskAssignmentId ?? event.eventId}`]
    : event.type === "request_submitted" || ["client_info_requested", "brief_ready", "deliverable_shared", "request_delivered"].includes(event.type)
      ? [event.requestId, String(event.expectedVersion ?? 0)]
      : event.type === "client_decision"
        ? [event.requestId, String(event.expectedVersion ?? 0), event.type, event.eventId]
        : event.type === "permission_changed"
          ? [event.eventId]
          : [event.type, event.eventId];

  const notification = db.prepare(`WITH ${audience}
    INSERT OR IGNORE INTO notifications (id,user_id,organization_id,request_id,event_key,title,body)
    SELECT lower(hex(randomblob(16))), eligible.user_id, ?, ?, ${notificationKey}, ?, ? FROM eligible`)
    .bind(...commonBindings, event.organizationId, event.requestId ?? null, ...notificationKeyBindings, title, body);

  const outboxEventKey = isBillingEvent
    ? "'workflow:'||?||':'||?"
    : "'workflow:'||?||':'||?||':'||eligible.user_id";
  const outboxRecipientFilter = isBillingEvent
    ? "WHERE eligible.user_id=(SELECT MIN(chosen.user_id) FROM eligible chosen)"
    : "";
  const path = isBillingEvent
    ? `/app/clients/${event.organizationId}/invoices/${event.invoiceId ?? ""}`
    : event.type === "permission_changed"
      ? `/app/clients/${event.organizationId}/overview`
      : `/app/clients/${event.organizationId}/requests/${event.requestId ?? ""}`;
  const outbox = db.prepare(`WITH ${audience}
    INSERT OR IGNORE INTO notification_outbox (id,organization_id,event_key,delivery_kind,payload_json)
    SELECT lower(hex(randomblob(16))), ?, ${outboxEventKey}, 'email',
      json_object('to',eligible.email,'subject',?,'text',?,'organizationId',?,'requestId',?,
        'userId',eligible.user_id,'workflowEvent',?,'eventId',?,'invoiceId',?,'paymentId',?,
        'taskId',?,'taskAssignmentId',?,'expectedStatus',?,'expectedVersion',?,'decision',?,'path',?)
    FROM eligible ${outboxRecipientFilter}`)
    .bind(...commonBindings, event.organizationId, event.type, event.eventId, title, body,
      event.organizationId, event.requestId ?? null, event.type, event.eventId,
      event.invoiceId ?? null, event.paymentId ?? null,
      event.taskId ?? null, event.taskAssignmentId ?? null,
      event.expectedStatus ?? null, event.expectedVersion ?? null, event.decision ?? null,
      path);

  return [...(cleanup ? [cleanup] : []), notification, outbox];
}
